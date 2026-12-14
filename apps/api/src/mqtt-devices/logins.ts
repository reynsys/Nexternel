/**
 * Each MQTT device added by hand gets its own login to Nexternel's message service (Mosquitto), so
 * removing the device shuts it out, and Nexternel's own login never has to be typed into a device.
 *
 * The password is shown once, in the add window; Nexternel keeps only Mosquitto's hashed form
 * (the same PBKDF2-SHA512 "$7$" line mosquitto_passwd writes). The logins live in the database
 * (table mqtt_device_logins, in backups) and are written to the end of Mosquitto's password file
 * below a marker line. Everything above the marker (Nexternel's own login and any login made by
 * hand) is left exactly as it is. Mosquitto reads the file again on a reload signal: no device is
 * disconnected.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getPool } from "../db.js";
import { config } from "../config.js";
import { readCarriedMqttLogin } from "../mqtt-login.js";
import { reloadMessageService } from "../telemetry/broker-log.js";

export const LOGINS_MARKER = "# Nexternel device logins (made by Nexternel; do not edit below)";
/** A login made in the add window but never used for a device is removed after this long. */
const UNUSED_LOGIN_MS = 24 * 60 * 60 * 1000;
const ITERATIONS = 1000;

export async function ensureMqttDeviceLoginsSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS mqtt_device_logins (
      username      VARCHAR(64) PRIMARY KEY,
      device_id     UUID REFERENCES devices(id) ON DELETE CASCADE,
      password_line TEXT NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_mqtt_device_logins_device ON mqtt_device_logins(device_id);
  `);
}

/** Mosquitto's own password line for this login ("name:$7$1000$salt$hash"). */
export function mosquittoPasswordLine(username: string, password: string): string {
  const salt = crypto.randomBytes(64);
  const hash = crypto.pbkdf2Sync(password, salt, ITERATIONS, 64, "sha512");
  return `${username}:$7$${ITERATIONS}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

/** A login name from the device's name: lower case letters, digits and dashes. */
export function loginNameFrom(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "device";
}

/** The password file with Nexternel's device logins in place of the ones it had (pure). */
export function withDeviceLogins(current: string, lines: string[]): string {
  const at = current.split("\n").findIndex((l) => l.trim() === LOGINS_MARKER);
  const kept = (at === -1 ? current : current.split("\n").slice(0, at).join("\n")).replace(/\s*$/, "");
  const head = kept ? `${kept}\n` : "";
  return lines.length ? `${head}${LOGINS_MARKER}\n${lines.join("\n")}\n` : head;
}

function passwdPath(): string {
  return path.join(process.env.MOSQUITTO_CONFIG_DIR || "/mosquitto-config", "passwd");
}

/** Names in use: Nexternel's own login, every line above the marker, every device login. */
async function namesInUse(): Promise<Set<string>> {
  const used = new Set<string>();
  const own = config.mqttUsername().trim();
  if (own) used.add(own);
  const carried = readCarriedMqttLogin();
  if (carried) used.add(carried.username);
  try {
    for (const line of fs.readFileSync(passwdPath(), "utf8").split("\n")) {
      const name = line.split(":")[0]?.trim();
      if (name && !name.startsWith("#")) used.add(name);
    }
  } catch {
    /* no file yet */
  }
  const r = await getPool().query<{ username: string }>(`SELECT username FROM mqtt_device_logins`);
  for (const row of r.rows) used.add(row.username);
  return used;
}

/**
 * Write the device logins into Mosquitto's password file and reload it. Only when the file does not
 * already say the same (so starting Nexternel does not reload the message service for nothing).
 * Returns false when the file could not be written.
 */
export async function writeDeviceLogins(): Promise<boolean> {
  const r = await getPool().query<{ password_line: string }>(
    `SELECT password_line FROM mqtt_device_logins ORDER BY created_at, username`
  );
  const file = passwdPath();
  let current = "";
  try {
    current = fs.readFileSync(file, "utf8");
  } catch {
    // No password file: Nexternel's own login is written first (backup/collect.ts); nothing to add to.
    return false;
  }
  const next = withDeviceLogins(current, r.rows.map((x) => x.password_line));
  if (next === current) return true;
  const tmp = `${file}.new-${process.pid}`;
  try {
    fs.writeFileSync(tmp, next, { mode: 0o644 });
    fs.renameSync(tmp, file);
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* ignore */
    }
    return false;
  }
  await reloadMessageService();
  return true;
}

/** Logins made in the add window and never used for a device. */
async function removeUnusedLogins(): Promise<void> {
  await getPool().query(
    `DELETE FROM mqtt_device_logins WHERE device_id IS NULL AND created_at < NOW() - make_interval(secs => $1)`,
    [UNUSED_LOGIN_MS / 1000]
  );
}

/** A new login for a device about to be added: its name and password (shown once). */
export async function makeDeviceLogin(deviceName: string): Promise<{ username: string; password: string }> {
  await removeUnusedLogins();
  const used = await namesInUse();
  const base = loginNameFrom(deviceName);
  let username = base;
  for (let n = 2; used.has(username); n++) username = `${base}-${n}`;
  const password = crypto.randomBytes(12).toString("base64url");
  await getPool().query(`INSERT INTO mqtt_device_logins (username, password_line) VALUES ($1, $2)`, [
    username,
    mosquittoPasswordLine(username, password),
  ]);
  if (!(await writeDeviceLogins())) {
    await getPool().query(`DELETE FROM mqtt_device_logins WHERE username = $1`, [username]);
    throw new Error("Could not save the login for the message service");
  }
  return { username, password };
}

/** A login made in the add window that was closed without adding the device: it stops working now. */
export async function forgetUnusedLogin(username: string): Promise<void> {
  const r = await getPool().query(`DELETE FROM mqtt_device_logins WHERE username = $1 AND device_id IS NULL`, [username]);
  if ((r.rowCount ?? 0) > 0) await writeDeviceLogins();
}

/** The login now belongs to this device (removed with it). */
export async function giveLoginToDevice(username: string, deviceId: string): Promise<void> {
  await getPool().query(`UPDATE mqtt_device_logins SET device_id = $2 WHERE username = $1 AND device_id IS NULL`, [
    username,
    deviceId,
  ]);
}

/** The login name a device uses, if it has one of its own. */
export async function loginOfDevice(deviceId: string): Promise<string | null> {
  const r = await getPool().query<{ username: string }>(
    `SELECT username FROM mqtt_device_logins WHERE device_id = $1 ORDER BY created_at LIMIT 1`,
    [deviceId]
  );
  return r.rows[0]?.username ?? null;
}

/** A new password for a device's own login (the old one stops working). */
export async function newPasswordForDevice(deviceId: string): Promise<{ username: string; password: string } | null> {
  const username = await loginOfDevice(deviceId);
  if (!username) return null;
  const password = crypto.randomBytes(12).toString("base64url");
  await getPool().query(`UPDATE mqtt_device_logins SET password_line = $2 WHERE username = $1`, [
    username,
    mosquittoPasswordLine(username, password),
  ]);
  if (!(await writeDeviceLogins())) throw new Error("Could not save the login for the message service");
  return { username, password };
}

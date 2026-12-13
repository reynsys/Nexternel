import { existsSync } from "fs";
import { statfs } from "fs/promises";
import os from "os";
import { getPool } from "../db.js";
import { readServerTemperatureC } from "../lib/server-temperature.js";
import { readMemoryStats } from "../lib/host-metrics.js";

/**
 * Settings → System → Overview "Readings, last 24 hours": the server computer's processor, temperature,
 * memory and storage, recorded once a minute and kept for 24 hours (saved, so they survive restarts and updates).
 */

const EVERY_MS = 60_000;
const KEEP_HOURS = 24;

/** The disk Nexternel's files are on: the backups folder is the installation folder's disk on the server. */
const STORAGE_PATHS = ["/backups", "/"];

export type StorageStats = { totalGb: number; usedGb: number; percent: number };

export async function readStorageStats(): Promise<StorageStats | null> {
  const path = STORAGE_PATHS.find((p) => existsSync(p));
  if (!path) return null;
  try {
    const s = await statfs(path);
    const total = s.blocks * s.bsize;
    // Space a normal program can still use; the rest counts as in use (as the computer's own disk tools show it).
    const used = total - s.bavail * s.bsize;
    if (total <= 0) return null;
    const gb = (b: number) => Math.round((b / 1024 ** 3) * 10) / 10;
    return { totalGb: gb(total), usedGb: gb(used), percent: Math.min(100, Math.round((used / total) * 100)) };
  } catch {
    return null;
  }
}

export type SystemReading = {
  at: string;
  cpuPercent: number;
  temperatureC: number | null;
  memoryUsedMb: number;
  memoryTotalMb: number;
  storageUsedGb: number | null;
  storageTotalGb: number | null;
};

export async function ensureSystemReadingsSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS system_readings (
      at                TIMESTAMPTZ PRIMARY KEY,
      cpu_percent       REAL NOT NULL,
      temperature_c     REAL,
      memory_used_mb    INTEGER NOT NULL,
      memory_total_mb   INTEGER NOT NULL,
      storage_used_gb   REAL,
      storage_total_gb  REAL
    );
  `);
}

type CpuTimes = { idle: number; total: number };

function cpuTimes(): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

/** The processor's own counters since the last reading: how busy it was over that whole minute, not one moment. */
let lastCpu: CpuTimes | null = null;

function cpuBusySinceLast(): number | null {
  const now = cpuTimes();
  const prev = lastCpu;
  lastCpu = now;
  if (!prev || now.total <= prev.total) return null;
  const busy = 1 - (now.idle - prev.idle) / (now.total - prev.total);
  return Math.min(100, Math.max(0, Math.round(busy * 1000) / 10));
}

async function recordOne(): Promise<void> {
  const cpu = cpuBusySinceLast();
  if (cpu == null) return;
  const [temperatureC, memory, storage] = await Promise.all([readServerTemperatureC(), readMemoryStats(), readStorageStats()]);
  const pool = getPool();
  await pool.query(
    `INSERT INTO system_readings (at, cpu_percent, temperature_c, memory_used_mb, memory_total_mb, storage_used_gb, storage_total_gb)
     VALUES (date_trunc('minute', NOW()), $1, $2, $3, $4, $5, $6)
     ON CONFLICT (at) DO NOTHING`,
    [cpu, temperatureC, memory.usedMb, memory.totalMb, storage?.usedGb ?? null, storage?.totalGb ?? null]
  );
  await pool.query(`DELETE FROM system_readings WHERE at < NOW() - INTERVAL '${KEEP_HOURS} hours'`);
}

let timer: NodeJS.Timeout | null = null;

export function startSystemReadings(log: { warn: (obj: unknown, msg: string) => void }): void {
  if (timer) return;
  cpuBusySinceLast();
  timer = setInterval(() => {
    void recordOne().catch((err) => log.warn({ err }, "system reading not saved"));
  }, EVERY_MS);
  timer.unref();
}

export async function listSystemReadings(): Promise<SystemReading[]> {
  const result = await getPool().query<{
    at: Date;
    cpu_percent: number;
    temperature_c: number | null;
    memory_used_mb: number;
    memory_total_mb: number;
    storage_used_gb: number | null;
    storage_total_gb: number | null;
  }>(`SELECT * FROM system_readings WHERE at >= NOW() - INTERVAL '${KEEP_HOURS} hours' ORDER BY at`);
  return result.rows.map((r) => ({
    at: r.at.toISOString(),
    cpuPercent: Number(r.cpu_percent),
    temperatureC: r.temperature_c == null ? null : Number(r.temperature_c),
    memoryUsedMb: r.memory_used_mb,
    memoryTotalMb: r.memory_total_mb,
    storageUsedGb: r.storage_used_gb == null ? null : Number(r.storage_used_gb),
    storageTotalGb: r.storage_total_gb == null ? null : Number(r.storage_total_gb),
  }));
}

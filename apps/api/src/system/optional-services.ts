/**
 * Optional parts of Nexternel: services that run only in homes that use them, started and stopped by Nexternel
 * itself so nobody needs a terminal. GPS tracking comes with its extension, Matter with the first Matter device,
 * Zigbee with the first Zigbee device.
 * Only the parts listed here can be started.
 */
import { execFile } from "child_process";
import { promisify } from "util";
import { hostFolder, UPDATER_IMAGE } from "./updates.js";

const execFileAsync = promisify(execFile);

/** By profile in docker-compose.yml: its services, and the container that shows it is there. */
export const OPTIONAL_SERVICES: Record<string, { compose: string[]; marker: string }> = {
  gps: { compose: ["traccar-db", "traccar", "traccar-cleanup"], marker: "nexternel-traccar" },
  matter: { compose: ["matter"], marker: "nexternel-matter" },
  zigbee: { compose: ["zigbee"], marker: "nexternel-zigbee" },
};

/**
 * Runs beside Nexternel, because changing containers from inside one would cut itself off.
 * `wait`: answers when the work is done, and throws with the reason when it failed.
 */
async function runOnHost(name: string, script: string, wait: boolean): Promise<void> {
  if (process.env.ALLOW_DOCKER_RESTART !== "true") {
    if (wait) throw new Error("This Nexternel may not start its own services");
    return;
  }
  const host = await hostFolder();
  await execFileAsync(
    "docker",
    [
      "run", ...(wait ? [] : ["-d"]), "--rm", "--name", `nexternel-service-${name}`, "--network", "host",
      "-v", "/var/run/docker.sock:/var/run/docker.sock",
      "-v", `${host}:${host}`, "-w", host,
      UPDATER_IMAGE, "sh", "-c", `set -e\n${script}`,
    ],
    { timeout: wait ? 15 * 60_000 : 60_000, maxBuffer: 8 * 1024 * 1024 }
  );
}

/** .env remembers which parts run (COMPOSE_PROFILES, a list with commas), so updates keep them. */
export const rememberProfile = (profile: string) =>
  [
    "OWNER=$(stat -c %u:%g .env)",
    "NOW=$(sed -n 's/^COMPOSE_PROFILES=//p' .env | tail -n 1)",
    `case ",$NOW," in *,${profile},*) ;; *)`,
    "  sed -i '/^COMPOSE_PROFILES=/d' .env",
    `  echo "COMPOSE_PROFILES=\${NOW:+$NOW,}${profile}" >> .env ;;`,
    "esac",
    'chown "$OWNER" .env',
  ].join("\n");

export const forgetProfile = (profile: string) =>
  [
    "OWNER=$(stat -c %u:%g .env)",
    `LEFT=$(sed -n 's/^COMPOSE_PROFILES=//p' .env | tail -n 1 | tr ',' '\\n' | grep -vx '${profile}' | paste -sd, - || true)`,
    "sed -i '/^COMPOSE_PROFILES=/d' .env",
    'if [ -n "$LEFT" ]; then echo "COMPOSE_PROFILES=$LEFT" >> .env; fi',
    'chown "$OWNER" .env',
  ].join("\n");

export async function startService(profile: string, opts: { wait?: boolean } = {}): Promise<void> {
  const service = OPTIONAL_SERVICES[profile];
  if (!service) return;
  await runOnHost(
    `start-${profile}`,
    [rememberProfile(profile), `docker compose --profile ${profile} up -d --no-recreate ${service.compose.join(" ")}`].join("\n"),
    opts.wait === true
  );
}

/** Stops the service; what it stored stays on the server, in case it is needed again. */
export async function stopService(profile: string): Promise<void> {
  const service = OPTIONAL_SERVICES[profile];
  if (!service) return;
  await runOnHost(`stop-${profile}`, [forgetProfile(profile), `docker compose --profile ${profile} rm -sf ${service.compose.join(" ")}`].join("\n"), false);
}

/** Stops the service for a moment, to change its files; startService brings it back (also when it was not there). */
export async function removeServiceContainer(profile: string): Promise<void> {
  const service = OPTIONAL_SERVICES[profile];
  if (service && (await serviceExists(profile))) await execFileAsync("docker", ["rm", "-f", service.marker], { timeout: 60_000 });
}

/** Whether the service's container exists (running or not). */
export async function serviceExists(profile: string): Promise<boolean> {
  const service = OPTIONAL_SERVICES[profile];
  if (!service) return false;
  const { stdout } = await execFileAsync("docker", ["ps", "-a", "--filter", `name=^${service.marker}$`, "--format", "{{.Names}}"], { timeout: 20_000 });
  return stdout.trim() !== "";
}

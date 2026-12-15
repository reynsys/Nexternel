import type { PluginManifest } from "@nexternel/plugin-sdk";
import { getPool } from "../db.js";
import { OPTIONAL_SERVICES, serviceExists, startService, stopService } from "../system/optional-services.js";

/** The optional parts of Nexternel a plugin may bring to life when it is installed; it cannot name anything else. */
const FOR_PLUGINS = new Set(["gps"]);
const servicesOf = (manifest: PluginManifest) => (manifest.services ?? []).filter((p) => FOR_PLUGINS.has(p) && OPTIONAL_SERVICES[p]);

export async function startPluginServices(manifest: PluginManifest): Promise<void> {
  for (const profile of servicesOf(manifest)) await startService(profile);
}

/** Stops the service; what it stored stays on the server, in case the plugin comes back. */
export async function stopPluginServices(manifest: PluginManifest): Promise<void> {
  for (const profile of servicesOf(manifest)) await stopService(profile);
}

/** After a restore on a new server the plugin is back but its service is not. */
export async function ensurePluginServicesAtStart(): Promise<void> {
  const res = await getPool().query<{ manifest: PluginManifest }>(`SELECT manifest FROM installed_plugins WHERE enabled`);
  for (const { manifest } of res.rows) {
    for (const profile of servicesOf(manifest)) if (!(await serviceExists(profile))) await startService(profile);
  }
}

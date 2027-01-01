import Fastify from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import { config } from "./config.js";
import { attachUser } from "./auth/plugin.js";
import { ensureCapabilitySchema } from "./capabilities/ensure-schema.js";
import { ensureMqttDevicesSchema } from "./mqtt-devices/schema.js";
import { writeDeviceLogins } from "./mqtt-devices/logins.js";
import { mqttDeviceRoutes } from "./mqtt-devices/routes.js";
import { ensureHistoryKeySchema, fillHistoryKeys } from "./history/keys.js";
import { ensureStatusLightSchema, statusEngine } from "./capabilities/status-lights.js";
import { ensureV4DomainSchema } from "./systems/ensure-schema.js";
import { ensureDashboardSchema } from "./dashboards/ensure-schema.js";
import { ensureCameraSchema } from "./cameras/ensure-schema.js";
import { ensureOctopusSchema } from "./octopus/ensure-schema.js";
import { ensureBackupScheduleSchema, startBackupScheduler } from "./backup/scheduled.js";
import { clearNonMqttAddresses, ensureDevicesSchema, repairAutoSensorNames } from "./devices/ensure-schema.js";
import { ensureEsphomeBuilderSchema } from "./devices/ensure-esphome-builder-schema.js";
import { keepCamerasConnected, syncAllCamerasToGo2rtc } from "./cameras/service.js";
import { ensureUsersRoleSchema } from "./auth/ensure-users-role.js";
import { ensureUsersThemeSchema } from "./auth/ensure-users-theme.js";
import { ensureUsersAvatarSchema } from "./auth/ensure-users-avatar.js";
import { ensureUsersTokenVersionSchema } from "./auth/token-version.js";
import { ensureOutsideLockSchema } from "./auth/outside-lock.js";
import { ensureSecondCheckSchema } from "./auth/second-check.js";
import { secondCheckRoutes } from "./routes/second-check.js";
import { ensureRolesSchema } from "./auth/ensure-roles-schema.js";
import { ensureAdminFromEnv } from "./auth/ensure-admin.js";
import { bootstrapInstallationState, ensureInstallationSchema, getUserCount } from "./installation-meta.js";
import { syncCapabilitiesFromLegacy } from "./capabilities/sync.js";
import { startTelemetry } from "./telemetry/mqtt.js";
import { devicePath } from "./devices/device-path-store.js";
import { zherodiusRoutes } from "./routes/zherodius.js";
import { matterRoutes } from "./routes/matter.js";
import { zigbeeRoutes } from "./routes/zigbee.js";
import { ensureZigbeeSchema } from "./zigbee/store.js";
import { ensureMatterSchema } from "./matter/store.js";
import { calculatedRoutes } from "./routes/calculated.js";
import { generalRoutes } from "./routes/general.js";
import { loadGeneral } from "./system/general.js";
import { energyRoutes } from "./routes/energy.js";
import { ensureEnergySchema } from "./energy/store.js";
import { energy } from "./energy/service.js";
import { ensureCalculatedSchema } from "./calculated/store.js";
import { calculatedReadings } from "./calculated/service.js";
import { ensureTimerSchema } from "./timers/store.js";
import { switchTimers } from "./timers/service.js";
import { nexternelSwitchRoutes } from "./routes/nexternel-switches.js";
import { startNexternelSwitches } from "./nexternel-switch/service.js";
import { ensureZherodiusSchema } from "./zherodius/store.js";
import { ensureLiveStateSchema, restoreKeptStates, startKeepingStates } from "./telemetry/state-keep.js";
import { ensureBrokerLogTopic } from "./telemetry/broker-log.js";
import { healthRoutes } from "./routes/health.js";
import { diagnosticsRoutes } from "./routes/diagnostics.js";
import { authRoutes } from "./routes/auth.js";
import { roomsRoutes } from "./routes/rooms.js";
import { devicesRoutes } from "./routes/devices.js";
import { camerasRoutes } from "./routes/cameras.js";
import { capabilitiesRoutes } from "./routes/capabilities.js";
import { dashboardsRoutes } from "./dashboards/routes.js";
import { historyRoutes } from "./routes/history.js";
import { usersRoutes } from "./routes/users.js";
import { rolesRoutes } from "./routes/roles.js";
import { systemRoutes } from "./routes/system.js";
import { migrateRoutes } from "./migrate/routes.js";
import { backupRoutes } from "./backup/routes.js";
import { setupRoutes } from "./routes/setup.js";
import { weatherRoutes } from "./routes/weather.js";
import { homeRoutes } from "./routes/home.js";
import { homeNetworkRoutes } from "./routes/home-network.js";
import { devicesWifiRoutes } from "./routes/devices-wifi.js";
import { octopusRoutes } from "./routes/octopus.js";
import { pluginsRoutes } from "./routes/plugins.js";
import { addonsRoutes } from "./routes/addons.js";
import { ensureAddonSchema, retireBuiltInPacks, startAddonChecks } from "./addons/service.js";
import { ensurePluginSchema } from "./plugins/ensure-schema.js";
import { pluginDoorwayRoutes } from "./plugins/doorway.js";
import { pluginHostRoutes } from "./plugins/host-routes.js";
import { pluginPageRoutes } from "./plugins/pages.js";
import { calendarRoutes } from "./calendar/routes.js";
import { ensurePluginServicesAtStart } from "./plugins/services.js";
import { pluginPanelRoutes } from "./plugins/panels.js";
import { ensureHostKey } from "./plugins/packages.js";
import { notificationsRoutes } from "./notifications/routes.js";
import { phonesRoutes } from "./phones/routes.js";
import { ensurePhoneSchema } from "./phones/service.js";
import { updateRoutes } from "./system/update-routes.js";
import { httpsRoutes } from "./system/https-routes.js";
import { anywhereRoutes } from "./system/anywhere-routes.js";
import { startAnywhereRenewal } from "./system/anywhere.js";
import { applyHttps } from "./system/https.js";
import { ENTRANCE_HEADER, secureCookieHeader } from "./auth/login-guard.js";
import { recordSignInStep } from "./auth/sign-in-record.js";
import { ensureUpdateSchema, startUpdateChecks } from "./system/updates.js";
import { startSelfCheck } from "./system/self-check.js";
import { startSharedSettingsWatch } from "./esphome/shared-settings.js";
import { esphomeGateRoutes } from "./esphome/gate.js";
import { boardUpdateRoutes } from "./devices/board-update-routes.js";
import { activityRoutes } from "./activity/routes.js";
import { automationRoutes } from "./automations/routes.js";
import { securityRoutes } from "./security/routes.js";
import { security } from "./security/service.js";
import { ensureSecuritySchema } from "./security/store.js";
import { ensureAutomationSchema } from "./automations/store.js";
import { listRoutes } from "./lists/routes.js";
import { ensureListSchema } from "./lists/store.js";
import { ensureFloorPlanSchema } from "./floor-plan/store.js";
import { floorPlanRoutes } from "./floor-plan/routes.js";
import { radioRoutes } from "./radio/routes.js";
import { ensureRadioSchema } from "./radio/store.js";
import { ensureRadioStateSchema } from "./radio/shared.js";
import { ensureSystemReadingsSchema, startSystemReadings } from "./system/readings.js";
import { automations } from "./automations/service.js";
import { logRoutes } from "./system/log-routes.js";
import { ensureLogSchema, startLogKeeper } from "./system/log-keeper.js";
import { ensureActivitySchema, logActivity } from "./activity/activity.js";
import { ensureBoardHealthSchema } from "./devices/board-health-history.js";
import { maintenanceGuard } from "./system/maintenance.js";
import { v4Routes } from "./v4/routes.js";
import { panelApiRoutes } from "./panels/api-routes.js";
import { wsRoutes } from "./telemetry/ws.js";
import { changeTopicFor, publishChange } from "./live/changes.js";
import { APP_VERSION } from "./version.js";
import { serializeRequestForLog } from "./system/log-redact.js";

// Visitors come through Caddy and the page server; trust only those home/Docker hops so
// request.ip is the visitor's own address (the login guess limits count per visitor).
const app = Fastify({
  trustProxy: "loopback, linklocal, uniquelocal",
  logger: { serializers: { req: serializeRequestForLog } },
});
// An id in the address that is not even a valid id (the database refuses it: "invalid input syntax")
// means there is no such thing: "not found", never a server error. Everything else as before.
app.setErrorHandler((err, _request, reply) => {
  if ((err as { code?: string }).code === "22P02") {
    return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
  }
  return reply.send(err);
});

await app.register(cors, {
  origin: true,
  credentials: true,
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Nexternel-Token",
    "X-Nexternel-Client",
    "X-Nexternel-Setup-Code",
  ],
});

await app.register(cookie);

await app.register(rateLimit, {
  global: false,
});

/**
 * Register routes in one context with the auth hook.
 * (Sibling `register(authPlugin)` hooks do NOT apply to sibling route plugins
 * because of Fastify encapsulation — that caused empty verifyFailures.)
 */
await app.register(async (api) => {
  api.addHook("onRequest", async (request) => {
    await attachUser(request);
  });
  // While Nexternel is updating or restoring, changes are refused (reading and switching still work).
  api.addHook("preHandler", maintenanceGuard);
  // From outside (Nexternel Anywhere), every cookie is sent over the padlock only.
  api.addHook("onSend", async (request, reply, payload) => {
    // Sign-in record (Settings → System diagnostics): why a screen is asked to sign in again.
    recordSignInStep(request, reply, payload);
    if (request.headers[ENTRANCE_HEADER] === undefined) return payload;
    const secured = secureCookieHeader(reply.getHeader("set-cookie") as string | string[] | undefined);
    if (secured !== undefined) {
      // Replace, not add: Fastify adds to set-cookie, which would send each cookie twice.
      reply.removeHeader("set-cookie");
      reply.header("set-cookie", secured);
    }
    return payload;
  });
  // Every successful change is announced to all open screens, which then show it straight away.
  api.addHook("onResponse", async (request, reply) => {
    if (reply.statusCode >= 400) return;
    const topic = changeTopicFor(request.method, request.url);
    if (!topic) return;
    const client = request.headers["x-nexternel-client"];
    publishChange(topic, { userId: request.user?.id ?? null, client: typeof client === "string" ? client.slice(0, 64) : null });
  });
  await api.register(multipart, {
    limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 1 },
  });
  await api.register(healthRoutes);
  await api.register(diagnosticsRoutes);
  await api.register(authRoutes);
  await api.register(secondCheckRoutes);
  await api.register(roomsRoutes);
  await api.register(floorPlanRoutes);
  await api.register(devicesRoutes);
  await api.register(mqttDeviceRoutes);
  await api.register(camerasRoutes);
  await api.register(capabilitiesRoutes);
  await api.register(dashboardsRoutes);
  await api.register(historyRoutes);
  await api.register(usersRoutes);
  await api.register(rolesRoutes);
  await api.register(systemRoutes);
  await api.register(pluginsRoutes);
  await api.register(addonsRoutes);
  await api.register(pluginDoorwayRoutes);
  await api.register(pluginHostRoutes);
  await api.register(pluginPanelRoutes);
  await api.register(pluginPageRoutes);
  await api.register(calendarRoutes);
  await api.register(notificationsRoutes);
  await api.register(phonesRoutes);
  await api.register(esphomeGateRoutes);
  await api.register(boardUpdateRoutes);
  await api.register(activityRoutes);
  await api.register(automationRoutes);
  await api.register(securityRoutes);
  await api.register(listRoutes);
  await api.register(radioRoutes);
  await api.register(updateRoutes);
  await api.register(httpsRoutes);
  await api.register(anywhereRoutes);
  await api.register(migrateRoutes);
  await api.register(backupRoutes);
  await api.register(setupRoutes);
  await api.register(logRoutes);
  await api.register(weatherRoutes);
  await api.register(homeRoutes);
  await api.register(homeNetworkRoutes);
  await api.register(devicesWifiRoutes);
  await api.register(octopusRoutes);
  await api.register(zherodiusRoutes);
  await api.register(matterRoutes);
  await api.register(zigbeeRoutes);
  await api.register(calculatedRoutes);
  await api.register(energyRoutes);
  await api.register(generalRoutes);
  await api.register(nexternelSwitchRoutes);
  await api.register(panelApiRoutes, { apiVersion: "v5" });
  await api.register(v4Routes);
  await api.register(wsRoutes);
});

app.get("/", async (_request, reply) => {
  return reply.redirect("/api/v1/health");
});

try {
  // The home's time zone first: everything after it looks at the clock.
  await ensureInstallationSchema();
  await loadGeneral();
  await ensureUsersRoleSchema();
  await ensureUsersThemeSchema();
  await ensureUsersAvatarSchema();
  await ensureUsersTokenVersionSchema();
  await ensureOutsideLockSchema();
  await ensureSecondCheckSchema();
  await ensureRolesSchema();
  await ensureDevicesSchema();
  await ensureZherodiusSchema();
  await ensureMatterSchema();
  await ensureZigbeeSchema();
  await ensureCalculatedSchema();
  await ensureEnergySchema();
  await ensureActivitySchema();
  await ensureAutomationSchema();
  await ensureSecuritySchema();
  await ensureListSchema();
  await ensureFloorPlanSchema();
  await ensureRadioSchema();
  await ensureRadioStateSchema();
  await ensurePhoneSchema();
  await ensureBoardHealthSchema();
  // Readable names for readings named automatically before (e.g. "Pm 2 5" → "PM2.5").
  await repairAutoSensorNames();
  await ensureEsphomeBuilderSchema();
  await ensureCapabilitySchema();
  await ensureTimerSchema();
  // MQTT devices added by hand: value maps, online message, their own logins.
  await ensureMqttDevicesSchema();
  await clearNonMqttAddresses();
  // Each item keeps one place in history; items from before get the place their charts read.
  await ensureHistoryKeySchema();
  await fillHistoryKeys();
  await ensureStatusLightSchema();
  await ensureLiveStateSchema();
  const v4Domain = await ensureV4DomainSchema();
  app.log.info(v4Domain, "V4 domain schema ensured");
  await ensureDashboardSchema();
  await ensurePluginSchema();
  await ensureAddonSchema();
  // 3D and HUD are built in now: installed paid copies are retired (Anywhere licences kept).
  await retireBuiltInPacks().catch((err) => app.log.warn({ err }, "addons: built-in packs not retired"));
  try {
    await ensureHostKey();
  } catch (err) {
    app.log.warn({ err }, "plugin folder not writable — plugins cannot run");
  }
  await ensureUpdateSchema();
  await ensureLogSchema();
  await ensureCameraSchema();
  await ensureOctopusSchema();
  await ensureBackupScheduleSchema();
  await ensureSystemReadingsSchema();
  const { refreshHostIpAtStartup, keepHostIpCurrent } = await import("./system/host-ip.js");
  const hostIp = await refreshHostIpAtStartup();
  keepHostIpCurrent();
  app.log.info({ hostIp, envServerIp: process.env.SERVER_IP || null }, "server address on the home network");
  // The secure front door (Caddy) needs the server's address for its certificate.
  void applyHttps(true)
    .then((problem) => (problem ? app.log.warn({ problem }, "secure connection") : app.log.info("secure connection configured")))
    .catch((err) => app.log.warn({ err }, "secure connection not configured"));
  const installState = await bootstrapInstallationState();
  app.log.info(installState, "installation bootstrap");
  let adminSeed: Awaited<ReturnType<typeof ensureAdminFromEnv>> = { result: "skipped" };
  // ADMIN_USERNAME / ADMIN_PASSWORD only rescue an installation that has no users at all.
  // Once the setup wizard has created the administrator, never add a second (hidden) admin.
  if (!installState.needsSetup && (await getUserCount()) === 0) {
    adminSeed = await ensureAdminFromEnv();
  }
  if (adminSeed.result === "too_simple") {
    app.log.warn({ problem: adminSeed.problem }, "admin bootstrap: ADMIN_PASSWORD too simple, no administrator made");
  } else {
    app.log.info({ adminSeed: adminSeed.result, needsSetup: installState.needsSetup }, "admin bootstrap");
  }
  try {
    const { ensureEsphomeSecretsFile } = await import("./esphome/board-wifi.js");
    if (ensureEsphomeSecretsFile()) app.log.info("esphome/secrets.yaml created for a new home (Wi-Fi is set on screen)");
    const { ensureEsphomeSecretsForServer } = await import(
      "./migrate/ensure-esphome-secrets.js"
    );
    const secrets = ensureEsphomeSecretsForServer();
    if (secrets.updated) {
      app.log.warn(
        secrets,
        "esphome/secrets.yaml mqtt_broker updated to SERVER_IP after stale backup restore"
      );
    }
  } catch (err) {
    app.log.warn({ err }, "ESPHome secrets alignment skipped");
  }
  try {
    const { ensureHotspotPassword } = await import("./esphome/hotspot.js");
    if (ensureHotspotPassword()) app.log.info("esphome/secrets.yaml: emergency hotspot password added");
  } catch (err) {
    app.log.warn({ err }, "Emergency hotspot password skipped");
  }
  try {
    const { syncMosquittoPasswdForInstallation, mosquittoPasswdNeedsSync } =
      await import("./migrate/ensure-mosquitto-credentials.js");
    const { restartNexternelServices } = await import("./backup/post-restore.js");
    if (mosquittoPasswdNeedsSync()) {
      const mqttCreds = await syncMosquittoPasswdForInstallation();
      if (mqttCreds.ok) {
        app.log.warn(
          { users: mqttCreds.users },
          "Mosquitto passwd created/updated from .env"
        );
        const restart = await restartNexternelServices("mqtt");
        if (!restart.ok) {
          app.log.error({ restart }, "Mosquitto restart after passwd sync failed");
        }
      } else {
        app.log.error({ error: mqttCreds.error }, "Mosquitto passwd sync FAILED");
      }
    }
  } catch (err) {
    app.log.warn({ err }, "Mosquitto credential sync skipped");
  }
  try {
    const { reconcileAllEsphomeDevicesFromYaml } = await import(
      "./devices/service.js"
    );
    const { pruneInternalRelayRows } = await import(
      "./capabilities/cleanup.js"
    );
    const reconciled = await reconcileAllEsphomeDevicesFromYaml();
    const prunedInternal = await pruneInternalRelayRows();
    if (
      reconciled.reconciled > 0 ||
      reconciled.errors > 0 ||
      prunedInternal > 0
    ) {
      app.log.info(
        { reconciled, prunedInternal },
        "ESPHome YAML reconcile / internal relay prune"
      );
    }
  } catch (err) {
    app.log.warn({ err }, "ESPHome YAML reconcile skipped");
  }
  try {
    const { startEsphomeOrphanPruneLoop } = await import("./esphome/orphan-prune.js");
    startEsphomeOrphanPruneLoop(app.log);
  } catch (err) {
    app.log.warn({ err }, "ESPHome orphan prune scheduler skipped");
  }
  const synced = await syncCapabilitiesFromLegacy();
  if (
    synced.topicAlignment.devicesUpdated > 0 ||
    synced.topicAlignment.sensorsUpdated > 0 ||
    synced.topicAlignment.relaysUpdated > 0
  ) {
    app.log.info(synced.topicAlignment, "MQTT topics aligned to installation prefix");
  }
  if (
    synced.topicNormalization.sensorsUpdated > 0 ||
    synced.topicNormalization.relaysUpdated > 0
  ) {
    app.log.info(synced.topicNormalization, "ESPHome MQTT topics normalized from entity ids");
  }
  if (
    synced.shellyPrefixMigration.devicesUpdated > 0 ||
    synced.shellyPrefixMigration.relaysUpdated > 0
  ) {
    app.log.info(synced.shellyPrefixMigration, "Shelly device MQTT prefixes migrated");
  }
  if (synced.bindingRepair.sensors > 0 || synced.bindingRepair.relays > 0) {
    app.log.info(synced.bindingRepair, "capability bindings repaired from sensor/relay topics");
  }
  app.log.info(synced, "capabilities synced from sensors/relays");
  try {
    const { getOctopusSettings, ensureOctopusDeviceAndSensors } = await import(
      "./octopus/service.js"
    );
    const { triggerOctopusPoll } = await import("./octopus/poll.js");
    const oct = await getOctopusSettings();
    if (oct?.enabled && oct.api_key.trim() && oct.account_number.trim()) {
      await ensureOctopusDeviceAndSensors();
      await syncCapabilitiesFromLegacy();
      await triggerOctopusPoll(true);
      app.log.info("octopus integration startup poll completed");
    }
  } catch (err) {
    app.log.warn({ err }, "octopus startup poll skipped");
  }
  try {
    const { repairDashboardCapabilityBindings } = await import(
      "./migrate/repair-dashboard-bindings.js"
    );
    const repaired = await repairDashboardCapabilityBindings();
    if (repaired.bindingsRemapped > 0 || repaired.dashboardsUpdated > 0) {
      app.log.info(repaired, "dashboard capability bindings repaired");
    }
  } catch (err) {
    app.log.warn({ err }, "dashboard binding repair skipped");
  }
  try {
    const camSync = await syncAllCamerasToGo2rtc();
    app.log.info(camSync, "cameras synced to go2rtc");
  } catch (err) {
    app.log.warn({ err }, "go2rtc camera sync skipped (is go2rtc up?)");
  }
  // Cameras stay connected all the time (Rey 09/12/2026), so a camera panel shows at once.
  setInterval(() => void keepCamerasConnected().catch(() => undefined), 60_000).unref();
  // The message service's notices of dropped connections (once: a line in mosquitto.conf).
  await ensureBrokerLogTopic().catch((err) => app.log.warn({ err }, "Could not turn on the message service notices"));
  // The latest readings from before the restart, put back before the message service replays.
  try {
    const kept = await restoreKeptStates();
    app.log.info({ kept }, "latest readings put back");
  } catch (err) {
    app.log.warn({ err }, "latest readings not put back");
  }
  startKeepingStates(app.log);
  devicePath.startFreshnessSweep();
  await startTelemetry();
  app.log.info(getMqttLogSafe(), "telemetry started");
  // The message service's password file carries each hand-added MQTT device's own login.
  await writeDeviceLogins().catch((err) => app.log.warn({ err }, "MQTT device logins not written"));
  // Zherodius devices: one direct line to each paired device.
  void import("./zherodius/service.js")
    .then((m) => m.zherodius.start())
    .catch((err) => app.log.warn({ err }, "Zherodius lines not started"));
  // Matter devices: the line to the Matter Server, which runs only in homes that have one.
  void import("./matter/service.js")
    .then((m) => m.startMatter())
    .catch((err) => app.log.warn({ err }, "Matter devices not started"));
  // Zigbee devices: the line to Zigbee2MQTT, which runs only in homes that have one.
  void import("./zigbee/service.js")
    .then((m) => m.startZigbee())
    .catch((err) => app.log.warn({ err }, "Zigbee devices not started"));
  try {
    await statusEngine.start();
  } catch (err) {
    app.log.warn({ err }, "status lights skipped");
  }
  const { startOctopusPoller } = await import("./octopus/poll.js");
  startOctopusPoller();
  try {
    await calculatedReadings.start(app.log);
  } catch (err) {
    app.log.warn({ err }, "calculated readings skipped");
  }
  // Reading a new meter's past can take a while: the rest does not wait for it.
  void energy.start(app.log).catch((err) => app.log.warn({ err }, "energy skipped"));
  await startNexternelSwitches();
  // Before the automations: an item with a timer is not turned off by Reset.
  await switchTimers.start(app.log);
  await security.start(app.log);
  await automations.start(app.log);
  startUpdateChecks();
  startLogKeeper(app.log);
  void ensurePluginServicesAtStart().catch((err) => app.log.error(err, "plugin services did not start"));
  startAddonChecks();
  startAnywhereRenewal();
  startBackupScheduler(app.log);
  startSharedSettingsWatch();
  startSelfCheck(app.log);
  startSystemReadings(app.log);
  app.log.info("octopus poller started");

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`Nexternel API ${APP_VERSION} listening on ${config.host}:${config.port}`);
  void logActivity({ kind: "system", text: `Nexternel ${APP_VERSION} started` });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

function getMqttLogSafe() {
  return { broker: config.mqttBroker() };
}

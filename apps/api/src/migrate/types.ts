import type { Connection } from "../devices/device-path.js";
export const CONFIG_FORMAT = "nexternel-config";
export const CONFIG_FORMAT_VERSION = 1;

export type ConfigManifest = {
  format: typeof CONFIG_FORMAT;
  formatVersion: typeof CONFIG_FORMAT_VERSION;
  appVersion: string;
  createdAt: string;
  /** Old server LAN IP (MQTT broker devices were using). */
  serverIp: string;
};

export type ExportedRoom = {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  /** Absent in backups made before areas had icons. */
  icon?: string | null;
};

export type ExportedSensor = {
  id: string;
  name: string;
  slug: string;
  sensorType: string;
  unit: string | null;
  mqttStateTopic: string | null;
  esphomeEntityId: string | null;
  gpioPin: number | null;
  isEnabled: boolean;
  /** How a hand-added MQTT device's message is read (mqtt-devices/values.ts); missing before V5.13.1. */
  valueMap?: Record<string, unknown>;
};

/** Heating, lights, air conditioning: missing in backups from before V5.2.181. */
export type ExportedControl = {
  id: string;
  name: string;
  slug: string;
  controlType: string;
  features: Record<string, unknown>;
  commandTopic: string;
  stateTopic: string;
  isEnabled: boolean;
};

export type ExportedRelay = {
  id: string;
  name: string;
  slug: string;
  mqttCommandTopic: string | null;
  mqttStateTopic: string | null;
  esphomeEntityId: string | null;
  gpioPin: number | null;
  isEnabled: boolean;
  lastState: string | null;
  /** A hand-added MQTT switch's message path and on / off words; missing before V5.13.1. */
  valueMap?: Record<string, unknown>;
};

export type ExportedDevice = {
  id: string;
  roomId: string | null;
  name: string;
  slug: string;
  esphomeName: string | null;
  /** Only MQTT devices have one. */
  mqttTopicPrefix: string | null;
  ipAddress: string | null;
  macAddress: string | null;
  firmwareType: string;
  /** How Nexternel reaches it; missing in backups from before 18/11/2026 (worked out from firmwareType). */
  connection?: Connection;
  isEnabled: boolean;
  sensors: ExportedSensor[];
  relays: ExportedRelay[];
  controls?: ExportedControl[];
  /** A hand-added MQTT device's online / offline message (mqtt-devices/presence.ts); missing before V5.13.1. */
  mqttPresence?: Record<string, unknown> | null;
  /** Its own logins to the message service (hashed, as Mosquitto keeps them); missing before V5.13.1. */
  mqttLogins?: { username: string; passwordLine: string }[];
};

export type ExportedDashboard = {
  id: string;
  name: string;
  document: unknown;
  isDefault: boolean;
};

export type ExportedCamera = {
  id: string;
  name: string;
  streamId: string;
  /** Composed RTSP (always encoded) — kept for older adopt clients. */
  rtspUrl: string;
  host?: string;
  port?: number;
  path?: string;
  username?: string;
  password?: string;
  areaId: string | null;
  enabled: boolean;
  sortOrder: number;
};

export type ConfigPayload = {
  rooms: ExportedRoom[];
  devices: ExportedDevice[];
  dashboards: ExportedDashboard[];
  cameras: ExportedCamera[];
};

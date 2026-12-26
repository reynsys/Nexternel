export const BACKUP_FORMAT = "nexternel-backup" as const;
export const BACKUP_FORMAT_VERSION = 1;
export const DOMAIN_EXPORT_VERSION = 1;
export const SCHEMA_GENERATION = 4;

export const BACKUP_MAGIC = "NEXBACKUP\0";

import type { NetworkAdaptationPreview } from "./inspect-adaptation.js";

export type BackupComponents = {
  home: boolean;
  esphome: boolean;
  automations: boolean;
  history: boolean;
  operational: boolean;
};

export type BackupCounts = {
  areas: number;
  devices: number;
  capabilities: number;
  dashboards: number;
  panels: number;
  plugins: number;
  cameras: number;
  users: number;
  roles: number;
  automationsIncluded: boolean;
  historyIncluded: boolean;
  historyApproxBytes?: number;
};

export type BackupManifest = {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  domainExportVersion: number;
  schemaGeneration: number;
  appVersion: string;
  createdAt: string;
  installationId: string;
  components: BackupComponents;
  counts: BackupCounts;
  /** Parts of this home that could not be read and are not in the backup, in words ("Zigbee network"). */
  missing?: string[];
  compatibility: {
    minRestoreAppVersion: string;
    notes: string[];
  };
  integrity: {
    payloadSha256: string;
    algorithm: "sha256";
  };
};

export type BackupJobPhase =
  | "queued"
  | "collecting_home"
  | "collecting_esphome"
  | "collecting_automations"
  | "collecting_history"
  | "packaging"
  | "encrypting"
  | "verifying"
  | "ready"
  | "restoring_home"
  | "restoring_esphome"
  | "restoring_automations"
  | "restoring_history"
  | "adapting_network"
  | "syncing"
  | "verifying"
  | "completed"
  | "failed"
  | "expired";

export type BackupJobType = "create" | "restore";

export type BackupJob = {
  id: string;
  type: BackupJobType;
  status: BackupJobPhase;
  percent: number;
  message: string;
  createdAt: string;
  updatedAt: string;
  filename?: string;
  manifest?: BackupManifest;
  error?: { code: string; message: string };
  downloadExpiresAt?: string;
  restoreResult?: RestoreResult;
};

export type RestoreResult = {
  ok: boolean;
  counts?: BackupCounts;
  warnings: string[];
  errors: string[];
  phases: { name: string; ok: boolean; message?: string }[];
};

export type OperationalBackup = {
  mqttUsername: string;
  mqttPassword: string;
  mqttTopicPrefix: string | null;
  serverIp: string;
  /** Zherodius direct lines: this home's line key and each paired device's key (backups from 18/11/2026). */
  zherodius?: ZherodiusBackup;
  /** Matter devices: which is which, and the Matter Server's files with their keys (backups from 15/12/2026). */
  matter?: MatterBackup;
  /** Zigbee devices: which is which, the stick, and the Zigbee network's files with its keys (backups from 26/12/2026). */
  zigbee?: ZigbeeBackup;
};

export type ZherodiusBackup = {
  hubKey: string;
  pairings: { deviceId: string; serial: string; address: string; deviceKey: string; version: string | null }[];
};

export type MatterBackup = {
  devices: {
    deviceId: string; nodeId: number; maker: string | null; model: string | null; serial: string | null;
    version: string | null; network: string | null; leftOut: string[];
  }[];
  /** name = path inside the Matter Server's folder; data = base64. None: they could not be read (see BackupManifest.missing). */
  files: { name: string; data: string }[];
};

export type ZigbeeBackup = {
  stick: { id: string; name: string; adapter: "zstack" | "ember" | "deconz" | "zboss"; baud: number; flow: boolean } | null;
  devices: {
    deviceId: string; ieee: string; maker: string | null; model: string | null; description: string | null;
    version: string | null; battery: boolean; leftOut: string[];
  }[];
  /** name = file in Zigbee2MQTT's folder; data = base64. None: they could not be read (see BackupManifest.missing). */
  files: { name: string; data: string }[];
};

export type InspectResult = {
  valid: boolean;
  manifest?: BackupManifest;
  compatible: boolean;
  warnings: string[];
  blockingErrors: string[];
  networkAdaptation?: NetworkAdaptationPreview;
};

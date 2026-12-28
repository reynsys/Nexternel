/**
 * Every item as it is now, and whether its value can be relied on (known.ts): whose device is online, how
 * old the value is, and the words for why not. Automations and calculated readings judge by this one list.
 */
import type { AutomationItem } from "@nexternel/domain";
import type { FastifyBaseLogger } from "fastify";
import { listCapabilities, type CapabilityRow } from "../capabilities/store.js";
import { getPool } from "../db.js";
import { deriveDeviceConnectivityState, type Availability } from "../devices/connectivity.js";
import { getLiveState, subscribeLive } from "../telemetry/state-cache.js";
import { subscribeChanges } from "./changes.js";
import { knownValue, type KnownItem } from "./known.js";

const DEVICES_MS = 10_000;
const ITEMS_MS = 5 * 60_000;

let items = new Map<string, CapabilityRow>();
let words: AutomationItem[] = [];
let online = new Set<string>();
let started: Promise<void> | null = null;

async function loadItems(): Promise<void> {
  const rows = await listCapabilities();
  items = new Map(rows.map((c) => [c.id, c]));
  words = rows.map((c) => ({ id: c.id, name: c.name, deviceName: c.device_name, customName: c.custom_name, kind: c.kind, unit: c.unit, difference: c.difference }));
}

/** Which devices are online: the same rule as the Devices page. */
async function loadDevices(): Promise<void> {
  const r = await getPool().query<{ id: string; firmware_type: string | null; availability: string | null; is_enabled: boolean | null; last_seen_at: Date | null }>(
    `SELECT id, firmware_type, availability, is_enabled, last_seen_at FROM devices`
  );
  const of = new Map<string, CapabilityRow[]>();
  for (const c of items.values()) of.set(c.device_id, [...(of.get(c.device_id) ?? []), c]);
  online = new Set(
    r.rows
      .filter((d) => {
        const own = of.get(d.id) ?? [];
        const relays = own.filter((c) => c.source_type === "relay").length;
        const availability: Availability = d.availability === "online" || d.availability === "offline" ? d.availability : "unknown";
        return (
          deriveDeviceConnectivityState({
            firmwareType: d.firmware_type || "esphome",
            isEnabled: d.is_enabled !== false,
            availability,
            lastSeenAt: d.last_seen_at?.toISOString() ?? null,
            sensorCount: own.length - relays,
            relayCount: relays,
            capabilityLive: own.flatMap((c) => {
              const s = getLiveState(c.id);
              return s ? [{ kind: c.kind, quality: s.quality, updatedAt: s.updatedAt }] : [];
            }),
          }) === "online"
        );
      })
      .map((d) => d.id)
  );
}

function known(id: string): KnownItem {
  const c = items.get(id) ?? null;
  return knownValue(
    c && { name: c.name, kind: c.kind, deviceName: c.device_name, connection: c.connection },
    getLiveState(id),
    // The smart meter has no connection of its own to judge: its reading's age decides.
    Boolean(c && (c.connection === "octopus" || online.has(c.device_id))),
    Date.now()
  );
}

async function load(): Promise<void> {
  await loadItems();
  await loadDevices();
}

async function start(log: Pick<FastifyBaseLogger, "warn">): Promise<void> {
  const warn = (what: string) => (err: unknown) => log.warn({ err }, what);
  await load();
  // New, renamed or removed items and devices; also an item that reports before anyone said it is new.
  let due: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    due ??= setTimeout(() => {
      due = null;
      void load().catch(warn("items not loaded"));
    }, 2_000);
  };
  subscribeLive(({ state }) => {
    const c = items.get(state.capabilityId);
    if (c && state.quality === "good" && !state.retained) online.add(c.device_id);
    if (!c) soon();
  });
  subscribeChanges((e) => {
    if (["devices", "capabilities", "plugins", "zherodius"].includes(e.topic)) soon();
  });
  setInterval(() => void loadDevices().catch(warn("devices not loaded")), DEVICES_MS).unref?.();
  setInterval(() => void loadItems().catch(warn("items not loaded")), ITEMS_MS).unref?.();
}

export const knownItems = {
  /** Once, before anything that judges by it (later calls wait for the first). */
  start: (log: Pick<FastifyBaseLogger, "warn">): Promise<void> => (started ??= start(log)),
  /** Read the items and devices again now. */
  load,
  item: (id: string): CapabilityRow | null => items.get(id) ?? null,
  all: (): CapabilityRow[] => [...items.values()],
  words: (): AutomationItem[] => words,
  known,
};

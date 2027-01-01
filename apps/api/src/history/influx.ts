import { InfluxDB } from "@influxdata/influxdb-client";
import { unitDigits } from "@nexternel/domain";
import { config } from "../config.js";

export type HistoryPoint = { t: string; v: number };

export type HistoryRange = "1h" | "6h" | "24h" | "7d";

const RANGE_CONFIG: Record<
  HistoryRange,
  { fluxStart: string; aggregateEvery: string }
> = {
  "1h": { fluxStart: "-1h", aggregateEvery: "1m" },
  "6h": { fluxStart: "-6h", aggregateEvery: "1m" },
  "24h": { fluxStart: "-24h", aggregateEvery: "1m" },
  "7d": { fluxStart: "-7d", aggregateEvery: "5m" },
};

/** Allow only safe tag characters in Flux string literals. */
export function sanitizeInfluxTag(value: string): string {
  if (!/^[a-zA-Z0-9_.:\-]+$/.test(value)) {
    throw new Error(`Invalid Influx tag value: ${value}`);
  }
  return value;
}

export function isHistoryRange(value: string): value is HistoryRange {
  return value === "1h" || value === "6h" || value === "24h" || value === "7d";
}

export function rangeMeta(range: HistoryRange) {
  return RANGE_CONFIG[range];
}

function getQueryApi() {
  const { url, token, org } = config.influx();
  return new InfluxDB({ url, token }).getQueryApi(org);
}

/**
 * Sensor history written by the API
 * (measurement sensor_reading, tags device + entity_id, field value).
 */
export async function querySensorHistory(
  deviceSlug: string,
  entityId: string,
  range: HistoryRange,
  /** `exact`: not rounded for a chart. `unit`: how many digits the chart keeps. */
  opts: { exact?: boolean; unit?: string | null } = {}
): Promise<{ points: HistoryPoint[]; aggregateEvery: string }> {
  const device = sanitizeInfluxTag(deviceSlug);
  const entity = sanitizeInfluxTag(entityId);
  const { fluxStart, aggregateEvery } = RANGE_CONFIG[range];
  const points = await readSeries({ device, entity, start: fluxStart, every: aggregateEvery, fn: "mean", at: "_stop" });
  if (!opts.exact) {
    const f = 10 ** unitDigits(opts.unit);
    for (const p of points) p.v = Math.round(p.v * f) / f;
  }
  return { points, aggregateEvery };
}

/** An item's readings since a moment, one per 10 minutes: the last of each, or its average (at its start). */
export async function querySince(deviceSlug: string, entityId: string, sinceMs: number, take: "last" | "mean"): Promise<{ at: number; value: number }[]> {
  const points = await readSeries({
    device: sanitizeInfluxTag(deviceSlug),
    entity: sanitizeInfluxTag(entityId),
    start: new Date(sinceMs).toISOString(),
    every: "10m",
    fn: take,
    at: take === "mean" ? "_start" : "_stop",
  });
  return points.map((p) => ({ at: Date.parse(p.t), value: p.v }));
}

async function readSeries(o: { device: string; entity: string; start: string; every: string; fn: "mean" | "last"; at: "_start" | "_stop" }): Promise<HistoryPoint[]> {
  const { bucket } = config.influx();

  const flux = `
    from(bucket: "${bucket}")
      |> range(start: ${o.start})
      |> filter(fn: (r) => r._measurement == "sensor_reading")
      |> filter(fn: (r) => r.device == "${o.device}")
      |> filter(fn: (r) => r.entity_id == "${o.entity}")
      |> filter(fn: (r) => r._field == "value")
      |> aggregateWindow(every: ${o.every}, fn: ${o.fn}, createEmpty: false, timeSrc: "${o.at}")
  `;

  const points: HistoryPoint[] = [];
  const queryApi = getQueryApi();

  await new Promise<void>((resolve, reject) => {
    queryApi.queryRows(flux, {
      next(row, tableMeta) {
        const record = tableMeta.toObject(row);
        const raw = record._value;
        const v = typeof raw === "number" ? raw : Number(raw);
        if (!Number.isFinite(v)) return;
        points.push({ t: String(record._time), v });
      },
      error(err) {
        reject(err);
      },
      complete() {
        resolve();
      },
    });
  });

  return points;
}

/** Write one reading — `sensor_reading` measurement. */
export async function writeSensorReading(input: {
  deviceSlug: string;
  entityId: string;
  entityType?: string;
  value: number;
  timestampMs?: number;
}): Promise<void> {
  const { value, timestampMs, ...place } = input;
  await writeSensorReadings({ ...place, readings: [{ value, timestampMs }] });
}

/** Write readings of one item, all at once. */
export async function writeSensorReadings(input: {
  deviceSlug: string;
  entityId: string;
  entityType?: string;
  readings: { value: number; timestampMs?: number }[];
}): Promise<void> {
  const { url, token, org, bucket } = config.influx();
  if (!token.trim()) return;

  const device = sanitizeInfluxTag(input.deviceSlug);
  const entity = sanitizeInfluxTag(input.entityId);
  const entityType = sanitizeInfluxTag(input.entityType ?? "sensor");
  const lines = input.readings
    .filter((r) => Number.isFinite(r.value))
    .map((r) => `sensor_reading,device=${device},entity_type=${entityType},entity_id=${entity} value=${r.value} ${r.timestampMs ?? Date.now()}`);
  if (!lines.length) return;

  const res = await fetch(
    `${url.replace(/\/$/, "")}/api/v2/write?org=${encodeURIComponent(org)}&bucket=${encodeURIComponent(bucket)}&precision=ms`,
    {
      method: "POST",
      headers: {
        Authorization: `Token ${token}`,
        "Content-Type": "text/plain; charset=utf-8",
      },
      body: lines.join("\n"),
    }
  );

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      body.trim()
        ? `Influx write failed: ${body.trim().slice(0, 200)}`
        : `Influx write HTTP ${res.status}`
    );
  }
}

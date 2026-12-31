/** What a plugin's map panel shows. Plugins send it as JSON, so nothing here is trusted. */
export type MapMarker = {
  id: string;
  label: string;
  lat: number;
  lon: number;
  /** When this position was reported (ISO time), if known. */
  at: string | null;
  /** A short line under the name, such as "Parked". */
  detail: string;
  /** Direction of travel in degrees, if known. */
  heading: number | null;
  /** Moving now: the sign is a green arrow while moving, a blue P while parked. */
  moving: boolean;
  /** When the tracker came to rest, if known. */
  parkedSince: string | null;
  /** More to tell about it, such as "Last journey", "5.2 miles, 18 min". */
  facts: MapFact[];
  /** Whether the extension watches it and tells when it moves; null when the extension has no such switch. */
  guard: boolean | null;
};

export type MapFact = { label: string; value: string };

const MAX_FACTS = 8;

/** Map colours: follow Nexternel's look, or always dark or light. */
export type MapLook = "auto" | "dark" | "light";

export type MapContent = {
  markers: MapMarker[];
  trail: [number, number][];
  /** A problem to show on the map, such as "Cannot reach the GPS server". */
  note: string;
  look: MapLook;
};

const EMPTY: MapContent = { markers: [], trail: [], note: "", look: "auto" };

export function parseMapLook(value: unknown): MapLook {
  return value === "dark" || value === "light" ? value : "auto";
}

/** Whether the map is drawn dark, given its setting and whether Nexternel's look is dark. */
export function mapIsDark(look: MapLook, lookIsDark: boolean): boolean {
  return look === "auto" ? lookIsDark : look === "dark";
}

function isPlace(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

function shortText(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function shortTime(value: unknown): string | null {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function parseFacts(value: unknown): MapFact[] {
  return (Array.isArray(value) ? value : [])
    .map((f) => ({ label: shortText(f?.label, 40), value: shortText(f?.value, 80) }))
    .filter((f) => f.label && f.value)
    .slice(0, MAX_FACTS);
}

export function parseMapContent(body: string): MapContent {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return EMPTY;
  }
  if (typeof raw !== "object" || raw === null) return EMPTY;
  const { markers, trail, note, look } = raw as { markers?: unknown; trail?: unknown; note?: unknown; look?: unknown };
  const parsed: MapMarker[] = [];
  for (const m of Array.isArray(markers) ? markers : []) {
    if (typeof m !== "object" || m === null) continue;
    const { id, label, lat, lon, at, detail, heading, moving, parkedSince, facts, guard } = m as Record<string, unknown>;
    if (!isPlace(lat, lon)) continue;
    parsed.push({
      id: shortText(id, 100) || String(parsed.length),
      label: shortText(label, 80),
      lat: lat as number,
      lon: lon as number,
      at: shortTime(at),
      detail: shortText(detail, 120),
      heading: typeof heading === "number" && Number.isFinite(heading) ? heading : null,
      moving: moving === true,
      parkedSince: shortTime(parkedSince),
      facts: parseFacts(facts),
      guard: typeof guard === "boolean" ? guard : null,
    });
  }
  const line = (Array.isArray(trail) ? trail : []).filter(
    (p): p is [number, number] => Array.isArray(p) && isPlace(p[0], p[1])
  );
  return { markers: parsed, trail: line, note: shortText(note, 200), look: parseMapLook(look) };
}


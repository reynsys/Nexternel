/**
 * How this home writes times, dates, wind and temperatures, and the day its weeks start on (Settings → General). One choice
 * for the whole home, used by the screens and by what the server writes (bell, activity, phone messages).
 */
export const CLOCKS = ["24", "12"] as const;
export const DATE_ORDERS = ["dmy", "mdy", "ymd"] as const;
/** 0 = Sunday, as in Date. */
export const WEEK_STARTS = [1, 0, 6] as const;
export const WIND_UNITS = ["mph", "km/h", "m/s", "knots"] as const;
/** What turns into them: degrees.ts. */
export const TEMPERATURE_UNITS = ["°C", "°F"] as const;

export type HomeFormat = {
  clock: (typeof CLOCKS)[number];
  date: (typeof DATE_ORDERS)[number];
  weekStart: (typeof WEEK_STARTS)[number];
  wind: (typeof WIND_UNITS)[number];
  temperature: (typeof TEMPERATURE_UNITS)[number];
};

const TWELVE_HOURS = /^(America|US|Canada|Australia)\/|^Pacific\/(Auckland|Honolulu)$|^Asia\/(Kolkata|Calcutta|Manila|Karachi|Dhaka)$/;
const CANADA = /^Canada\/|^America\/(Toronto|Vancouver|Halifax|Winnipeg|Edmonton|Montreal|Regina|St_Johns)$/;
const LATIN = /^America\/(Sao_Paulo|Argentina|Buenos_Aires|Bogota|Lima|Santiago|Mexico_City|Caracas|Montevideo|La_Paz|Asuncion|Guayaquil)/;

/** What is usual where the home is, until its owner chooses. */
export function homeFormatOfZone(zone: string): HomeFormat {
  const america = /^(America|US)\//.test(zone) && !LATIN.test(zone) && !CANADA.test(zone);
  const sunday = /^(America|US|Canada)\//.test(zone) || /^Asia\/(Tokyo|Jerusalem|Manila|Kolkata|Calcutta)$/.test(zone);
  return {
    clock: TWELVE_HOURS.test(zone) && !LATIN.test(zone) ? "12" : "24",
    date: america ? "mdy" : "dmy",
    weekStart: sunday ? 0 : 1,
    wind: america || zone === "Europe/London" ? "mph" : "km/h",
    temperature: america ? "°F" : "°C",
  };
}

let format: HomeFormat = homeFormatOfZone("Europe/London");
export const homeFormat = (): HomeFormat => format;
export function setHomeFormat(next: HomeFormat): void {
  format = next;
}

/** Only what is a real choice, over `base`. */
export function readHomeFormat(raw: unknown, base: HomeFormat): HomeFormat {
  const o = (raw ?? {}) as Record<string, unknown>;
  const pick = <K extends keyof HomeFormat>(key: K, from: readonly HomeFormat[K][]): HomeFormat[K] => (from.includes(o[key] as HomeFormat[K]) ? (o[key] as HomeFormat[K]) : base[key]);
  return { clock: pick("clock", CLOCKS), date: pick("date", DATE_ORDERS), weekStart: pick("weekStart", WEEK_STARTS), wind: pick("wind", WIND_UNITS), temperature: pick("temperature", TEMPERATURE_UNITS) };
}

const two = (n: number) => String(n).padStart(2, "0");

/** "17:30", or "5:30 pm". */
export function hourMinute(hour: number, minute: number, second?: number): string {
  const rest = `${two(minute)}${second === undefined ? "" : `:${two(second)}`}`;
  return format.clock === "24" ? `${two(hour)}:${rest}` : `${hour % 12 || 12}:${rest} ${hour < 12 ? "am" : "pm"}`;
}
/** A kept time of day ("17:30"). */
export function clockText(at: string): string {
  const [h, m] = at.split(":").map(Number);
  return hourMinute(h!, m!);
}
/** A moment's time. */
export function timeText(when: string | number | Date, seconds = false): string {
  const d = new Date(when);
  return hourMinute(d.getHours(), d.getMinutes(), seconds ? d.getSeconds() : undefined);
}

/** A kept day ("2026-12-16") in numbers: "16/12/2026", "12/16/2026" or "2026-12-16". */
export function numberDate(day: string): string {
  const [y, m, d] = day.split("-");
  return format.date === "ymd" ? day : format.date === "mdy" ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
}
/** Words in the home's order: "16 December 2026", or "December 16, 2026". */
export function dateWords(p: { weekday?: string; day: string; month: string; year?: string }): string {
  const day = format.date === "mdy" ? `${p.month} ${p.day}${p.year ? "," : ""}` : `${p.day} ${p.month}`;
  return [p.weekday, day, p.year].filter(Boolean).join(" ");
}

/** How many days before this one the week started. `day`: 0 = Sunday. */
export const daysIntoWeek = (day: number): number => (day - format.weekStart + 7) % 7;

const PER_MPH = { mph: 1, "km/h": 1.609344, "m/s": 0.44704, knots: 0.868976 } as const;
export const windText = (mph: number): string => `${Math.round(mph * PER_MPH[format.wind])} ${format.wind}`;

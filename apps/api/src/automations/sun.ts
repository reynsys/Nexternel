/**
 * Sunrise and sunset worked out from the date and the place, so they need no internet
 * (the usual "sunrise equation"; right to about a minute or two away from the poles).
 */
const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J2000_MS = Date.UTC(2000, 0, 1, 12);

/** The sun at a place on the calendar day of `day` (this server's time zone). Null: it does not rise or set. */
export function sunTimes(day: Date, latitude: number, longitude: number): { sunrise: number; sunset: number } | null {
  const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12).getTime();
  // The solar noon nearest to midday on this server's clock.
  const n = Math.round((noon - J2000_MS) / DAY_MS + longitude / 360);
  const j = n - longitude / 360;
  const m = (357.5291 + 0.98560028 * j) % 360;
  const centre = 1.9148 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 0.0003 * Math.sin(3 * m * RAD);
  const ecliptic = (m + centre + 180 + 102.9372) % 360;
  const transit = j + 0.0053 * Math.sin(m * RAD) - 0.0069 * Math.sin(2 * ecliptic * RAD);
  const sinDec = Math.sin(ecliptic * RAD) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosHour = (Math.sin(-0.833 * RAD) - Math.sin(latitude * RAD) * sinDec) / (Math.cos(latitude * RAD) * cosDec);
  if (!(cosHour >= -1 && cosHour <= 1)) return null;
  const half = Math.acos(cosHour) / RAD / 360;
  const at = (d: number) => Math.round(J2000_MS + d * DAY_MS);
  return { sunrise: at(transit - half), sunset: at(transit + half) };
}

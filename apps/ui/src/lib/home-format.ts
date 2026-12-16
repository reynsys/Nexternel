/**
 * The home's clock, date order, first day of the week and wind (Settings → General) on this screen. The words
 * are written by packages/domain/src/home-format.ts; here they are fetched and kept, so a page opens right.
 */
import { homeFormat, readHomeFormat, setHomeFormat, type HomeFormat } from "@nexternel/domain";

const KEY = "nexternel.homeFormat";

/** As it was last time, before the server answers. */
export function homeFormatFromLastTime(): void {
  try {
    setHomeFormat(readHomeFormat(JSON.parse(localStorage.getItem(KEY) ?? "null"), homeFormat()));
  } catch {
    /* the usual ones stay */
  }
}

/** True when something changed: what is on the screen is then drawn again. */
export function takeHomeFormat(next: HomeFormat): boolean {
  const now = homeFormat();
  const clean = readHomeFormat(next, now);
  const changed = (Object.keys(clean) as (keyof HomeFormat)[]).some((k) => clean[k] !== now[k]);
  setHomeFormat(clean);
  try {
    localStorage.setItem(KEY, JSON.stringify(clean));
  } catch {
    /* a browser that keeps nothing asks again next time */
  }
  return changed;
}

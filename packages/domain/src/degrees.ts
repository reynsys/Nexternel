/**
 * °C or °F, as the home chose (Settings → General). Readings, limits, automations and history are always
 * kept in the sensor's own unit; only what is shown is turned into the home's unit, and what is typed is
 * turned back. So changing the choice changes no kept number.
 */
import { convertUnit, plainUnit } from "./calculated.js";
import { homeFormat } from "./home-format.js";

/** How a number is measured. `difference`: how far apart two temperatures are (2 °C apart = 3.6 °F apart, not 35.6). */
export type Measure = { unit?: string | null; difference?: boolean | null };

/** What heating, air conditioning, the weather and the computer's own temperature are in. */
export const CELSIUS: Measure = { unit: "°C" };

const round = (n: number, digits: number) => Number(n.toFixed(digits)) + 0;

export function isDegrees(unit: string | null | undefined): boolean {
  const u = plainUnit(unit);
  return u === "°C" || u === "°F";
}

/** The unit to write: the home's for a temperature, any other as it is ("" = none). */
export function shownUnit(m: Measure): string {
  return isDegrees(m.unit) ? homeFormat().temperature : (m.unit ?? "").trim();
}

function convert(value: number, from: string, to: string, difference: boolean): number {
  if (from === to) return value;
  if (difference) return to === "°F" ? value * 1.8 : value / 1.8;
  return convertUnit(value, from, to) ?? value;
}

/** A kept number as it is shown. Only temperatures change. */
export function toShown(value: number, m: Measure): number {
  return isDegrees(m.unit) ? round(convert(value, plainUnit(m.unit), homeFormat().temperature, Boolean(m.difference)), 2) : value;
}

/** A typed number as it is kept. Shown again it is the same number. */
export function fromShown(value: number, m: Measure): number {
  return isDegrees(m.unit) ? round(convert(value, homeFormat().temperature, plainUnit(m.unit), Boolean(m.difference)), 4) : value;
}

/** Digits after the point that matter for a unit: a dose rate at home is 0.1 to 0.3 µSv/h, so one digit hides every change. */
export function unitDigits(unit: string | null | undefined): number {
  return plainUnit(unit) === "µSv/h" ? 2 : 1;
}

/** A reading as large text: whole numbers without a point, others with one digit; a dose rate always with two. */
export function readingNumber(value: number, unit: string | null | undefined): string {
  const digits = unitDigits(unit);
  return digits === 1 && Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

/** "21.5 °C", "70.7 °F", "640 ppm". */
export function shownText(value: number, m: Measure): string {
  const unit = shownUnit(m);
  return `${toShown(value, m)}${unit ? ` ${unit}` : ""}`;
}

/** The temperature of heating and air conditioning: in °F whole degrees, as thermostats there show it. */
export function roomDegrees(celsius: number): number {
  const v = toShown(celsius, CELSIUS);
  return homeFormat().temperature === "°F" ? Math.round(v) : v;
}

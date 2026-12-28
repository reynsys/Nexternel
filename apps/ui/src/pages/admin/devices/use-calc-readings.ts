import { useEffect, useState } from "react";
import { api, type CalcReading } from "../../../api";
import { deviceItemName } from "@nexternel/domain";
import { readingValue } from "./device-summary";

/** Every reading that can be calculated with, as it counts now; read again every 5 seconds. `again`: read now when it changes. */
export function useCalcReadings(again = ""): CalcReading[] | null {
  const [readings, setReadings] = useState<CalcReading[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .calculatedReadings()
        .then((r) => live && setReadings(r.readings))
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(() => void load(), 5_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [again]);
  return readings;
}

export function calcValueText({ value, unit, kind, difference }: Pick<CalcReading, "value" | "unit" | "kind" | "difference">): string {
  return readingValue({ state: value === null ? null : { value, quality: "good", updatedAt: "" }, unit, kind, difference });
}

/** Its device, and its own name too when the device has more than one in this list. */
export function calcReadingName(r: CalcReading, list: readonly CalcReading[]): string {
  const alone = list.filter((x) => x.deviceId === r.deviceId).length < 2;
  return alone ? r.deviceName : deviceItemName(r.deviceName, r.name, " · ");
}

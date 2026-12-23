/**
 * A Floor plan panel's own choices (its Edit window, Look tab) and when its picture is drawn as evening.
 */
export type FloorPlanPanelView = "auto" | "3d" | "above";
export type FloorPlanPanelLight = "time" | "day" | "evening";
export type FloorPlanPanelChoice = { view: FloorPlanPanelView; light: FloorPlanPanelLight; furniture: boolean };

export const FLOOR_PLAN_VIEW_LABELS: Record<FloorPlanPanelView, string> = { auto: "Automatic", "3d": "3D", above: "From above" };
export const FLOOR_PLAN_LIGHT_LABELS: Record<FloorPlanPanelLight, string> = { time: "Follow the time", day: "Day", evening: "Evening" };

export function readFloorPlanPanel(config: Record<string, unknown> | undefined): FloorPlanPanelChoice {
  const v = config?.floorPlanView, l = config?.floorPlanLight;
  return {
    view: v === "3d" || v === "above" ? v : "auto",
    light: l === "day" || l === "evening" ? l : "time",
    // furniture is shown unless the owner turned it off
    furniture: config?.floorPlanFurniture !== false,
  };
}

/** Today's sunrise and sunset where the home is (ms), when the home's place is known. */
export type SunTimes = { sunrise: number; sunset: number } | null;

/**
 * Whether the picture is drawn as evening now. Following the time: between sunset and sunrise where
 * the home is; without a place, from 19:00 to 7:00 on this screen's clock.
 */
export function eveningNow(light: FloorPlanPanelLight, sun: SunTimes, now: Date): boolean {
  if (light !== "time") return light === "evening";
  if (sun) {
    const t = now.getTime();
    return t < sun.sunrise || t >= sun.sunset;
  }
  const h = now.getHours();
  return h < 7 || h >= 19;
}

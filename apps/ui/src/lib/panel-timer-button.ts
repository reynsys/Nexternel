import { canHaveTimer } from "@nexternel/domain";

/** This panel shows a Timer button on its switches, lights and fans (Edit → Look; off until ticked). */
export function readPanelTimerButton(config: Record<string, unknown> | undefined): boolean {
  const appearance = config?.appearance;
  return Boolean(appearance && typeof appearance === "object" && !Array.isArray(appearance) && (appearance as Record<string, unknown>).timerButton === true);
}

/** A Press to Start automation is drawn as a switch too, but turns off by its own Reset. */
export function itemCanHaveTimer(item: { kind: string; hasCommand: boolean; sourceType?: string } | null | undefined): boolean {
  return Boolean(item && item.sourceType !== "automation" && canHaveTimer(item.kind, item.hasCommand));
}

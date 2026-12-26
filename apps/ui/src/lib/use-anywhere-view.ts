import { useState } from "react";
import { api, type AnywhereView } from "../api";
import { usePoll } from "./usePanelPoll";

/**
 * Nexternel Anywhere's state for the menu, read again every minute while the page is in view.
 * Only asked when `allowed` (people who may see system settings); otherwise null.
 */
export function useAnywhereView(allowed: boolean): AnywhereView | null {
  const [view, setView] = useState<AnywhereView | null>(null);
  usePoll(async () => setView(await api.anywhere()), 60_000, { enabled: allowed });
  return allowed ? view : null;
}

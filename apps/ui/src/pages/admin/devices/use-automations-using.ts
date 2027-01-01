import { useCallback, useEffect, useState } from "react";
import { automationItemIds, securityItemIds } from "@nexternel/domain";
import { api } from "../../../api";
import { useLiveChanges } from "../../../lib/live-changes";

type ItemIds = readonly (string | null | undefined)[];
/** The names of the automations that use any of these items, and whether Security does. */
export type UsedBy = { automations: string[]; security: boolean };

export async function usedBy(itemIds: ItemIds): Promise<UsedBy> {
  const [{ automations }, { config }] = await Promise.all([api.automations(), api.securitySettings()]);
  const uses = (ids: readonly string[]) => ids.some((id) => itemIds.includes(id));
  return { automations: automations.filter((a) => uses(automationItemIds(a.definition))).map((a) => a.name), security: uses(securityItemIds(config)) };
}

/** The same, kept up to date (null: not known yet, or no items). */
export function useUsedBy(itemIds: ItemIds): UsedBy | null {
  const key = itemIds.filter(Boolean).join(" ");
  const [used, setUsed] = useState<UsedBy | null>(null);
  const load = useCallback(() => {
    if (!key) return;
    void usedBy(key.split(" "))
      .then(setUsed)
      .catch(() => undefined);
  }, [key]);
  useEffect(() => {
    setUsed(null);
    load();
  }, [load]);
  useLiveChanges(["automations", "security"], load, Boolean(key));
  return used;
}

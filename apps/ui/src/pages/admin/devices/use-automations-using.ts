import { useCallback, useEffect, useState } from "react";
import { automationItemIds } from "@nexternel/domain";
import { api } from "../../../api";
import { useLiveChanges } from "../../../lib/live-changes";

type ItemIds = readonly (string | null | undefined)[];

/** The names of the automations that use any of these items. */
export async function automationsUsing(itemIds: ItemIds): Promise<string[]> {
  const { automations } = await api.automations();
  return automations.filter((a) => automationItemIds(a.definition).some((id) => itemIds.includes(id))).map((a) => a.name);
}

/** The same, kept up to date (null: not known yet, or no items). */
export function useAutomationsUsing(itemIds: ItemIds): string[] | null {
  const key = itemIds.filter(Boolean).join(" ");
  const [names, setNames] = useState<string[] | null>(null);
  const load = useCallback(() => {
    if (!key) return;
    void automationsUsing(key.split(" "))
      .then(setNames)
      .catch(() => undefined);
  }, [key]);
  useEffect(() => {
    setNames(null);
    load();
  }, [load]);
  useLiveChanges(["automations"], load, Boolean(key));
  return names;
}

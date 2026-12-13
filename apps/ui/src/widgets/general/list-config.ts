/** Which list a List panel shows (its id; "" = none chosen yet). */
export function readListId(config: Record<string, unknown> | undefined): string {
  const id = config?.listId;
  return typeof id === "string" ? id.trim() : "";
}

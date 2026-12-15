/** The time an item is on for, as the server keeps it (apps/api/src/timers). */
export type ItemTimer = {
  itemId: string;
  endAt: string;
  /** Why it could not be turned off yet (tried again every minute). */
  problem: string | null;
};

type Listener = () => void;

/** Every item's timer. The server sends the whole list whenever one changes, with its own clock. */
export class TimerStore {
  private timers = new Map<string, ItemTimer>();
  private readonly listeners = new Set<Listener>();
  /** Server's clock minus this screen's, which may be wrong. */
  private clockOffset = 0;

  setAll(timers: readonly ItemTimer[], serverNow: string | undefined, screenNow = Date.now()): void {
    const at = serverNow ? Date.parse(serverNow) : Number.NaN;
    if (Number.isFinite(at)) this.clockOffset = at - screenNow;
    this.timers = new Map(
      timers.map((t) => {
        const had = this.timers.get(t.itemId);
        // The same timer stays the same object, so only the items whose timer changed draw again.
        return [t.itemId, had && had.endAt === t.endAt && had.problem === t.problem ? had : t];
      })
    );
    for (const listener of this.listeners) listener();
  }

  get(itemId: string): ItemTimer | null {
    return this.timers.get(itemId) ?? null;
  }

  msLeft(timer: ItemTimer, screenNow = Date.now()): number {
    return Math.max(0, Date.parse(timer.endAt) - screenNow - this.clockOffset);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

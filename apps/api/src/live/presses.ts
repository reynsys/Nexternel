/**
 * Presses on remote buttons. A press is a moment, not a value that stays so: the same button pressed twice is two
 * presses, and one that was kept from before (a message replayed on connecting) is none.
 */
type Listener = (itemId: string, press: string) => void;
const listeners = new Set<Listener>();

export function publishPress(itemId: string, press: string): void {
  for (const l of listeners) l(itemId, press);
}
export function subscribePresses(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** For a list that is asked for again and again: the one already shown when nothing in it changed, so the page is not drawn again. */
export const keepSame =
  <T>(next: T) =>
  (shown: T | null): T =>
    shown !== null && JSON.stringify(shown) === JSON.stringify(next) ? shown : next;

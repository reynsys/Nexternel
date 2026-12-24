import { useLayoutEffect, useRef, useState } from "react";

/** The smallest a name may become before it is cut with "…" (Rey's pick 21/11: about three quarters). */
export const FIT_TEXT_MIN_SCALE = 0.72;

/**
 * One line of text that does not fit is written smaller, down to `minScale` of its normal size;
 * past that it is cut with "…" as before. Text that fits keeps its normal size. Measured again when
 * the box changes width (phone turned, panel resized) and once the fonts have loaded.
 */
export function useFitText<T extends HTMLElement>(text: string, minScale = FIT_TEXT_MIN_SCALE) {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let lastWidth = -1;
    const fit = () => {
      const room = el.clientWidth;
      if (room === lastWidth) return;
      lastWidth = room;
      el.style.fontSize = "";
      if (room <= 0 || el.scrollWidth <= room) return;
      const base = parseFloat(getComputedStyle(el).fontSize);
      let scale = Math.max(minScale, Math.floor((room / el.scrollWidth) * 100) / 100);
      el.style.fontSize = `${base * scale}px`;
      // Letter spacing does not shrink with the letters: step down until it fits or reaches the floor.
      while (el.scrollWidth > room && scale > minScale) {
        scale = Math.max(minScale, scale - 0.02);
        el.style.fontSize = `${base * scale}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    let alive = true;
    document.fonts?.ready.then(() => {
      if (!alive) return;
      lastWidth = -1;
      fit();
    });
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [text, minScale]);

  return ref;
}

/**
 * useFitText with a shorter form of the same words ("Dec 2026" for "December 2026"): the short form
 * shows only while the whole text would still be cut at the smallest size, and the whole text comes
 * back as soon as there is room for it. Returns the ref and the words to show.
 */
export function useFitTextOrShort<T extends HTMLElement>(text: string, short: string | null, minScale = FIT_TEXT_MIN_SCALE) {
  const [useShort, setUseShort] = useState(false);
  const shown = useShort && short ? short : text;
  const ref = useFitText<T>(shown, minScale);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !short) {
      setUseShort(false);
      return;
    }
    const canvas = document.createElement("canvas").getContext("2d");
    const check = () => {
      const room = el.clientWidth;
      if (room <= 0) return;
      // The whole text is shown: useFitText has already made it as small as it may be (it measures first).
      if (!useShort) {
        if (el.scrollWidth > room) setUseShort(true);
        return;
      }
      // The short form is shown: back to the whole text once it would fit at the smallest size, with a
      // little to spare so it does not swap to and fro at the edge.
      if (!canvas) return;
      const scaled = el.style.fontSize;
      el.style.fontSize = "";
      const style = getComputedStyle(el);
      canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const spacing = parseFloat(style.letterSpacing) || 0;
      el.style.fontSize = scaled;
      const need = (canvas.measureText(text).width + spacing * text.length) * minScale;
      if (need * 1.08 <= room) setUseShort(false);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    let alive = true;
    document.fonts?.ready.then(() => alive && check());
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [text, short, minScale, ref, useShort]);

  return { ref, shown };
}

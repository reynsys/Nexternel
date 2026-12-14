/**
 * Background effects drawn on one full-screen canvas behind the app.
 *
 * Loaded only when an effect is switched on (see BackgroundEffects.tsx). Kept light for wall
 * tablets: the particle count follows the screen area, the pixel ratio is capped at 1.5, glows are
 * pre-drawn sprites, and drawing stops while the page is hidden.
 */
import type { BackgroundEffectId } from "./catalog";

export type Rgb = [number, number, number];

export type EffectOptions = {
  id: BackgroundEffectId;
  amount: number;
  speed: number;
  colours: Rgb[];
  light: boolean;
  /** Drawn in a small tile: a miniature of the whole screen, not a piece of it. */
  miniature?: boolean;
};

type Particle = {
  x: number;
  y: number;
  col: Rgb;
  ph: number;
  r: number;
  vx: number;
  vy: number;
  a: number;
  tw: number;
  len: number;
  amp: number;
  k: number;
  w: number;
};

/** Particles for a 1100×650 screen at "Normal" amount. */
const BASE_COUNT: Record<Exclude<BackgroundEffectId, "off">, number> = {
  snow: 90,
  rain: 110,
  stars: 120,
  fireflies: 34,
  bubbles: 26,
  bokeh: 18,
  network: 60,
  "network-follow": 60,
  aurora: 3,
  waves: 5,
  leaves: 22,
};

/** A miniature draws a screen this many times larger than its tile, scaled down to fit. */
const MINI_ZOOM = 3;
/** Dots and lines this much thicker in a miniature, or they would disappear when scaled down. */
const MINI_THICK = 2;
/** A miniature's screen is far shorter than a real one: this keeps the speed looking the same. */
const MINI_SPEED = 0.4;
/** A miniature's dots and lines are this much stronger, or they are barely seen in a small tile. */
const MINI_BRIGHT = 2.2;
/** How much of a real screen's height a band of Aurora or Waves moves through, in a miniature. */
const MINI_BAND = 0.3;

const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function startEffect(canvas: HTMLCanvasElement, initial: EffectOptions): {
  update: (opts: EffectOptions) => void;
  stop: () => void;
} {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { update: () => {}, stop: () => {} };
  const g2d = ctx;
  let opts = initial;
  let W = 0;
  let H = 0;
  let parts: Particle[] = [];
  let t = 0;
  let last = 0;
  let raf = 0;
  let stopped = false;
  const pointer = { x: -9999, y: -9999 };
  const thick = () => (opts.miniature ? MINI_THICK : 1);
  const speed = () => opts.speed * (opts.miniature ? MINI_SPEED : 1);
  const sprites = new Map<string, HTMLCanvasElement>();
  /** A colour at this strength (stronger in a miniature). */
  const ink = (c: Rgb, a: number) => rgba(c, opts.miniature ? Math.min(1, a * MINI_BRIGHT) : a);
  const alpha = (a: number) => (opts.miniature ? Math.min(1, a * MINI_BRIGHT) : a);

  function sprite(col: Rgb): HTMLCanvasElement {
    const key = col.join(",");
    const cached = sprites.get(key);
    if (cached) return cached;
    const s = document.createElement("canvas");
    s.width = s.height = 64;
    const g = s.getContext("2d")!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgba(col, 1));
    gr.addColorStop(0.35, rgba(col, 0.45));
    gr.addColorStop(1, rgba(col, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    sprites.set(key, s);
    return s;
  }

  function spawn(initialPlacement: boolean): Particle {
    const col = opts.colours[(Math.random() * opts.colours.length) | 0] ?? [255, 255, 255];
    const p: Particle = {
      x: rnd(0, W),
      y: initialPlacement ? rnd(0, H) : -20,
      col,
      ph: rnd(0, Math.PI * 2),
      r: 2,
      vx: 0,
      vy: 0,
      a: 1,
      tw: 1,
      len: 0,
      amp: 0,
      k: 0,
      w: 0,
    };
    switch (opts.id) {
      case "snow":
        Object.assign(p, { r: rnd(1, 3.2) * thick(), vy: rnd(18, 42), vx: rnd(-8, 8), a: rnd(0.35, 0.85) });
        break;
      case "rain":
        Object.assign(p, { len: rnd(10, 22), vy: rnd(380, 560), vx: -60, a: rnd(0.18, 0.4) });
        break;
      case "stars":
        Object.assign(p, { y: rnd(0, H), r: rnd(0.5, 1.8) * thick(), a: rnd(0.3, 1), tw: rnd(0.6, 2.2), vx: rnd(-3, 3) });
        break;
      case "fireflies":
        Object.assign(p, { y: rnd(0, H), r: rnd(7, 15), vx: rnd(-14, 14), vy: rnd(-14, 14), tw: rnd(0.6, 1.6) });
        break;
      case "bubbles":
        Object.assign(p, { y: initialPlacement ? rnd(0, H) : H + 30, r: rnd(6, 22), vy: -rnd(16, 38), a: rnd(0.35, 0.7) });
        break;
      case "bokeh":
        Object.assign(p, { y: rnd(0, H), r: rnd(40, 110), vx: rnd(-6, 6), vy: rnd(-5, 5), a: rnd(0.1, 0.24), tw: rnd(0.2, 0.5) });
        break;
      case "network":
      case "network-follow":
        Object.assign(p, { y: rnd(0, H), vx: rnd(-22, 22), vy: rnd(-22, 22) });
        break;
      case "leaves":
        // Size, fall, sideways sway and spin (k: turns a second; w: sway strength).
        Object.assign(p, { y: initialPlacement ? rnd(0, H) : -30, r: rnd(7, 13) * thick(), vy: rnd(22, 40), vx: rnd(-10, 10), a: rnd(0.4, 0.8), k: rnd(-1.2, 1.2), w: rnd(18, 34), tw: rnd(0.5, 1.1) });
        break;
      case "aurora":
      case "waves":
        Object.assign(p, { y: rnd(H * 0.25, H * 0.8), amp: rnd(20, 55) * (opts.miniature ? MINI_BAND : 1), k: rnd(0.004, 0.009), w: rnd(0.25, 0.6) });
        break;
    }
    return p;
  }

  function reset() {
    cancelAnimationFrame(raf);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    // The layer is as tall as the screen can get (see .nx-page-layer), not just the window.
    const box = canvas.getBoundingClientRect();
    const zoom = opts.miniature ? MINI_ZOOM : 1;
    canvas.width = Math.round((box.width || window.innerWidth) * dpr);
    canvas.height = Math.round((box.height || window.innerHeight) * dpr);
    W = (box.width || window.innerWidth) * zoom;
    H = (box.height || window.innerHeight) * zoom;
    g2d.setTransform(dpr / zoom, 0, 0, dpr / zoom, 0, 0);
    g2d.clearRect(0, 0, W, H);
    parts = [];
    last = 0;
    if (opts.id === "off" || stopped) return;
    const fixed = opts.id === "aurora" || opts.id === "waves";
    const area = (W * H) / (1100 * 650);
    // A miniature keeps the same crowding as a real screen; its dots are drawn larger, so fewer are needed.
    const areaScale = opts.miniature ? area * 1.5 : Math.max(0.35, Math.min(2.2, area));
    const n = Math.ceil(BASE_COUNT[opts.id] * (fixed ? Math.min(opts.amount, 1.4) : areaScale * opts.amount));
    for (let i = 0; i < n; i++) parts.push(spawn(true));
    if (opts.id === "waves") parts.forEach((p, i) => (p.y = H * (0.45 + i * 0.1)));
    if (!document.hidden) raf = requestAnimationFrame(frame);
  }

  function drawNetwork(dt: number) {
    const maxD2 = 120 * 120;
    const reach2 = 170 * 170;
    for (const p of parts) {
      p.x += p.vx * dt * speed();
      p.y += p.vy * dt * speed();
      if (p.x < 0 || p.x > W) p.vx *= -1;
      if (p.y < 0 || p.y > H) p.vy *= -1;
    }
    g2d.lineWidth = thick();
    for (let i = 0; i < parts.length; i++) {
      const a = parts[i]!;
      for (let j = i + 1; j < parts.length; j++) {
        const b = parts[j]!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < maxD2) {
          g2d.strokeStyle = ink(a.col, (1 - d2 / maxD2) * (opts.light ? 0.35 : 0.28));
          g2d.beginPath();
          g2d.moveTo(a.x, a.y);
          g2d.lineTo(b.x, b.y);
          g2d.stroke();
        }
      }
      if (opts.id === "network-follow") {
        const dx = a.x - pointer.x;
        const dy = a.y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < reach2) {
          g2d.strokeStyle = ink(a.col, (1 - d2 / reach2) * 0.7);
          g2d.beginPath();
          g2d.moveTo(a.x, a.y);
          g2d.lineTo(pointer.x, pointer.y);
          g2d.stroke();
        }
      }
      g2d.fillStyle = ink(a.col, opts.light ? 0.6 : 0.55);
      g2d.beginPath();
      g2d.arc(a.x, a.y, 2 * thick(), 0, Math.PI * 2);
      g2d.fill();
    }
  }

  function bandY(p: Particle, x: number, i: number) {
    return (
      p.y +
      Math.sin(x * p.k + t * p.w * speed() + p.ph) * p.amp +
      Math.sin(x * p.k * 2.3 - t * 0.3 * speed() + i) * p.amp * 0.4
    );
  }

  function drawAurora() {
    g2d.globalCompositeOperation = opts.light ? "source-over" : "lighter";
    const half = 90 * (opts.miniature ? MINI_BAND : 1);
    parts.forEach((p, i) => {
      const g = g2d.createLinearGradient(0, p.y - half, 0, p.y + half);
      g.addColorStop(0, ink(p.col, 0));
      g.addColorStop(0.5, ink(p.col, opts.light ? 0.16 : 0.14));
      g.addColorStop(1, ink(p.col, 0));
      g2d.fillStyle = g;
      g2d.beginPath();
      for (let x = 0; x <= W + 20; x += 20) {
        const y = bandY(p, x, i) - half;
        if (x === 0) g2d.moveTo(x, y);
        else g2d.lineTo(x, y);
      }
      for (let x = W + 20; x >= 0; x -= 20) g2d.lineTo(x, bandY(p, x, i) + half);
      g2d.fill();
    });
    g2d.globalCompositeOperation = "source-over";
  }

  function drawWaves() {
    g2d.lineWidth = 1.5 * thick();
    parts.forEach((p, i) => {
      g2d.strokeStyle = ink(p.col, opts.light ? 0.28 : 0.22);
      g2d.beginPath();
      for (let x = 0; x <= W; x += 12) {
        const y = p.y + Math.sin(x * p.k * 0.8 + t * (0.5 + i * 0.12) * speed() + p.ph) * p.amp * 0.6;
        if (x === 0) g2d.moveTo(x, y);
        else g2d.lineTo(x, y);
      }
      g2d.stroke();
    });
  }

  function wrap(p: Particle, margin: number) {
    if (p.x < -margin) p.x = W + margin;
    if (p.x > W + margin) p.x = -margin;
    if (p.y < -margin) p.y = H + margin;
    if (p.y > H + margin) p.y = -margin;
  }

  function drawParticles(dt: number) {
    const sp = speed();
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      switch (opts.id) {
        case "snow":
          p.y += p.vy * dt * sp;
          p.x += (p.vx + Math.sin(t + p.ph) * 10) * dt * sp;
          if (p.y > H + 10) parts[i] = spawn(false);
          g2d.fillStyle = ink(p.col, p.a);
          g2d.beginPath();
          g2d.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          g2d.fill();
          break;
        case "rain":
          p.y += p.vy * dt * sp;
          p.x += p.vx * dt * sp;
          if (p.y > H + 20) {
            parts[i] = spawn(false);
            parts[i]!.x = rnd(0, W + 80);
          }
          g2d.strokeStyle = ink(p.col, p.a);
          g2d.lineWidth = thick();
          g2d.beginPath();
          g2d.moveTo(p.x, p.y);
          g2d.lineTo(p.x + p.vx * 0.03, p.y - p.len);
          g2d.stroke();
          break;
        case "stars":
          p.x += p.vx * dt * sp;
          wrap(p, 5);
          g2d.fillStyle = ink(p.col, p.a * (0.55 + 0.45 * Math.sin(t * p.tw * sp + p.ph)));
          g2d.beginPath();
          g2d.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          g2d.fill();
          break;
        case "fireflies": {
          p.vx = Math.max(-18, Math.min(18, p.vx + rnd(-20, 20) * dt));
          p.vy = Math.max(-18, Math.min(18, p.vy + rnd(-20, 20) * dt));
          p.x += p.vx * dt * sp;
          p.y += p.vy * dt * sp;
          wrap(p, 20);
          g2d.globalAlpha = alpha(0.25 + 0.75 * Math.max(0, Math.sin(t * p.tw * sp + p.ph)));
          const s = p.r * 2;
          g2d.drawImage(sprite(p.col), p.x - s, p.y - s, s * 2, s * 2);
          g2d.globalAlpha = 1;
          break;
        }
        case "bubbles":
          p.y += p.vy * dt * sp;
          p.x += Math.sin(t * 0.8 + p.ph) * 12 * dt * sp;
          if (p.y < -30) parts[i] = spawn(false);
          g2d.strokeStyle = ink(p.col, p.a);
          g2d.lineWidth = 1.2 * thick();
          g2d.fillStyle = ink(p.col, p.a * 0.12);
          g2d.beginPath();
          g2d.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          g2d.fill();
          g2d.stroke();
          g2d.fillStyle = ink([255, 255, 255], p.a * 0.6);
          g2d.beginPath();
          g2d.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.18, 0, Math.PI * 2);
          g2d.fill();
          break;
        case "bokeh":
          p.x += p.vx * dt * sp;
          p.y += p.vy * dt * sp;
          wrap(p, p.r);
          g2d.globalAlpha = alpha(p.a * (0.7 + 0.3 * Math.sin(t * p.tw * sp + p.ph)));
          g2d.drawImage(sprite(p.col), p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
          g2d.globalAlpha = 1;
          break;
        case "leaves": {
          p.y += p.vy * dt * sp;
          p.x += (p.vx + Math.sin(t * p.tw + p.ph) * p.w) * dt * sp;
          if (p.y > H + 30) parts[i] = spawn(false);
          // A leaf: two arcs meeting at the tips, with its middle vein; it turns and tips as it falls.
          const turn = p.ph + t * p.k * sp;
          const tip = 0.35 + 0.65 * Math.abs(Math.cos(t * p.tw * 0.8 * sp + p.ph));
          g2d.save();
          g2d.translate(p.x, p.y);
          g2d.rotate(turn);
          g2d.scale(1, tip);
          g2d.fillStyle = ink(p.col, p.a);
          g2d.beginPath();
          g2d.moveTo(-p.r, 0);
          g2d.quadraticCurveTo(0, -p.r * 0.75, p.r, 0);
          g2d.quadraticCurveTo(0, p.r * 0.75, -p.r, 0);
          g2d.fill();
          g2d.strokeStyle = ink(p.col, Math.min(1, p.a + 0.2));
          g2d.lineWidth = 0.8 * thick();
          g2d.beginPath();
          g2d.moveTo(-p.r * 1.25, 0);
          g2d.lineTo(p.r * 0.8, 0);
          g2d.stroke();
          g2d.restore();
          break;
        }
        default:
          break;
      }
    }
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    last = now;
    t += dt;
    g2d.clearRect(0, 0, W, H);
    if (opts.id === "network" || opts.id === "network-follow") drawNetwork(dt);
    else if (opts.id === "aurora") drawAurora();
    else if (opts.id === "waves") drawWaves();
    else drawParticles(dt);
  }

  let resizeTimer = 0;
  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(reset, 150);
  };
  const onVisibility = () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else reset();
  };
  const onPointer = (e: PointerEvent) => {
    if (!opts.miniature) {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      return;
    }
    // A miniature follows the pointer only while it is over the tile.
    const box = canvas.getBoundingClientRect();
    const over = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    pointer.x = over ? (e.clientX - box.left) * MINI_ZOOM : -9999;
    pointer.y = over ? (e.clientY - box.top) * MINI_ZOOM : -9999;
  };
  const onLeave = () => {
    pointer.x = pointer.y = -9999;
  };
  window.addEventListener("resize", onResize);
  // Its own box can change size without the window doing so (a tile that grows when the page around it
  // is laid out): drawn at the old size, the picture would be stretched.
  let lastBox = "";
  const boxWatch = new ResizeObserver(() => {
    const b = canvas.getBoundingClientRect();
    const key = `${Math.round(b.width)}x${Math.round(b.height)}`;
    if (key === lastBox) return;
    lastBox = key;
    onResize();
  });
  boxWatch.observe(canvas);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("pointerleave", onLeave);
  reset();

  return {
    update(next) {
      opts = next;
      reset();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      boxWatch.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("pointerleave", onLeave);
      g2d.clearRect(0, 0, W, H);
    },
  };
}

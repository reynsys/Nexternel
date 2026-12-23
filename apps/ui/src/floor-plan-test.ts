/**
 * Floor plan speed test (test page only, not part of Nexternel's pages; like echarts-lab).
 * The demo home drawn with the floor plan 3D piece; every style can be switched, lamps pressed,
 * and "Run speed test" measures each style on this screen.
 */
import { createFloorPlanView, type PlanFloor, type PlanFurniture, type PlanStyle } from "./components/floor-plan/floor-plan-scene";

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const piece = (w: number, d: number, h: number, x: number, y: number, colour: string, lift = 0, round = 0.06): PlanFurniture => ({ at: [x, y], size: [w, d, h], colour, lift, round });

const FLOORS: PlanFloor[] = [
  {
    id: "ground",
    name: "Ground floor",
    areas: [
      { id: "kit", name: "Kitchen", corners: rect(0, 0, 5, 3.6), floor: "tile" },
      { id: "hall", name: "Hallway", corners: rect(5, 0, 7.6, 3.6), floor: "tile" },
      { id: "gar", name: "Garage", corners: rect(7.6, 0, 11.6, 3.6), floor: "concrete" },
      { id: "liv", name: "Living Room", corners: rect(0, 3.6, 6.2, 8.4), floor: "wood" },
      { id: "off", name: "Office", corners: rect(6.2, 3.6, 9.4, 8.4), floor: "wood" },
      { id: "gdn", name: "Garden", corners: rect(-1, 8.4, 12.6, 12), floor: "grass", outside: true },
    ],
    openings: [
      { kind: "door", from: [5.8, 0], to: [6.8, 0] }, { kind: "door", from: [2.6, 3.6], to: [3.5, 3.6] }, { kind: "door", from: [6.2, 2.4], to: [6.2, 3.2] },
      { kind: "door", from: [5, 1.3], to: [5, 2.2] }, { kind: "door", from: [6.6, 3.6], to: [7.4, 3.6] }, { kind: "door", from: [7.6, 1.2], to: [7.6, 2] }, { kind: "door", from: [8.2, 0], to: [11, 0] },
      { kind: "window", from: [0.8, 0], to: [4.2, 0] }, { kind: "window", from: [0, 4.6], to: [0, 7.4] }, { kind: "window", from: [1.2, 8.4], to: [5, 8.4] },
      { kind: "window", from: [7, 8.4], to: [8.8, 8.4] }, { kind: "window", from: [9.4, 4.6], to: [9.4, 7.4] }, { kind: "window", from: [11.6, 1], to: [11.6, 2.6] },
    ],
    lamps: [
      { id: "l1", areaId: "liv", at: [3.1, 6.0], level: 0.7, colour: "#ffb45e" }, { id: "l2", areaId: "liv", at: [0.7, 7.7], level: 1, colour: "#ffc878" },
      { id: "l3", areaId: "kit", at: [2.5, 1.2], level: 1, colour: "#fff0d0" }, { id: "l4", areaId: "hall", at: [6.3, 0.9], level: 0, colour: "#ffd27a" },
      { id: "l5", areaId: "off", at: [8.4, 4.6], level: 0.55, colour: "#ffd9a0" }, { id: "l6", areaId: "gar", at: [10.8, 0.9], level: 0, colour: "#ffd27a" },
      { id: "l7", areaId: "gdn", at: [2.4, 10.2], level: 0, colour: "#ffd27a" },
    ],
    furniture: [
      piece(3.0, 0.9, 0.42, 2.4, 7.75, "#5d6f86"), piece(3.0, 0.22, 0.45, 2.4, 8.12, "#51627a", 0.38), piece(0.9, 1.6, 0.42, 0.55, 6.9, "#5d6f86"),
      piece(1.2, 0.7, 0.36, 2.6, 6.3, "#8a6a4a"), piece(2.4, 0.4, 0.5, 2.9, 3.85, "#3b3f45"), piece(1.4, 0.06, 0.75, 2.9, 3.86, "#111418", 0.5, 0.01),
      piece(3.2, 2.2, 0.01, 2.5, 6.4, "#d8cbb5", 0, 0.004),
      piece(4.4, 0.62, 0.9, 2.5, 0.38, "#f2f2f0"), piece(0.62, 1.6, 0.9, 0.38, 1.5, "#f2f2f0"), piece(1.6, 0.9, 0.76, 3.0, 2.3, "#9b7653"),
      ...[[2.5, 1.65], [3.5, 1.65], [2.5, 2.95], [3.5, 2.95]].map(([x, y]) => piece(0.4, 0.4, 0.45, x!, y!, "#6b5a4a")),
      ...Array.from({ length: 9 }, (_, i) => piece(0.9, 0.3, 0.18 * (i + 1), 7.05, 3.25 - i * 0.3, "#cbb79c", 0, 0.02)),
      piece(1.5, 0.7, 0.74, 8.0, 4.05, "#e9e5de"), piece(0.5, 0.5, 0.5, 8.0, 4.8, "#2f3338"), piece(0.35, 2.2, 1.3, 9.15, 6.6, "#9b7653"),
      piece(2.0, 2.6, 0.7, 9.6, 1.95, "#31577e", 0.1, 0.25), piece(1.7, 1.5, 0.5, 9.6, 2.05, "#2a4a6b", 0.75, 0.2),
    ],
  },
  {
    id: "first",
    name: "First floor",
    areas: [
      { id: "bed", name: "Bedroom", corners: rect(0, 0, 5, 4.6), floor: "carpet" },
      // an L-shaped Area, to show that any shape works
      { id: "kids", name: "Kids' Room", corners: [[5, 0], [9.4, 0], [9.4, 4.6], [7.4, 4.6], [7.4, 2.4], [5, 2.4]], floor: "wood" },
    ],
    openings: [
      { kind: "door", from: [3.6, 4.6], to: [4.4, 4.6] }, { kind: "door", from: [5.6, 2.4], to: [6.4, 2.4] },
      { kind: "window", from: [1, 0], to: [4, 0] }, { kind: "window", from: [6, 0], to: [8.6, 0] }, { kind: "window", from: [0, 1.2], to: [0, 3.4] },
    ],
    lamps: [{ id: "f1", areaId: "bed", at: [2.5, 2.3], level: 0, colour: "#ffd27a" }, { id: "f2", areaId: "kids", at: [8.4, 1.6], level: 0.5, colour: "#ffb0d8" }],
    furniture: [piece(1.8, 2.1, 0.5, 2.5, 2.6, "#f1ede6"), piece(1.8, 0.2, 0.9, 2.5, 1.55, "#7d6a58"), piece(1.0, 2.0, 0.45, 8.6, 2.4, "#f6d6e3"), piece(1.4, 0.5, 1.6, 1.2, 0.3, "#9b7653")],
  },
];
const READINGS: Record<string, string> = { kit: "20.8°", hall: "20.6°", liv: "21.4°", off: "20.2°", gdn: "6.1°", bed: "18.9°", kids: "19.6°", gar: "" };

const ACC = "#08b2c9";
document.head.insertAdjacentHTML(
  "beforeend",
  `<style>
  *{box-sizing:border-box}html,body{margin:0;height:100%;font-family:Inter,"Segoe UI",system-ui,sans-serif;background:#f5f6f7;color:#1d2328}
  #bar{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:10px 12px;border-bottom:1px solid #d7dcdf;background:#fafbfb}
  .grp{display:flex;gap:6px;align-items:center}.grp>span{font-size:13px;color:#5e6a72;margin-right:2px}
  button{font:inherit;font-size:14px;height:38px;padding:0 14px;border:1px solid ${ACC};border-radius:8px;background:#fff;color:#0b7f8f;cursor:pointer}
  button.on{background:${ACC};color:#062a30;font-weight:600}button:disabled{opacity:.5}
  #wrap{position:relative;flex:1;min-height:0}#c{position:absolute;inset:0;width:100%;height:100%;display:block}
  #marks{position:absolute;inset:0;pointer-events:none;overflow:hidden}
  .lbl{position:absolute;transform:translate(-50%,-50%);padding:3px 10px;border-radius:9px;text-align:center;font-size:15px;font-weight:600;line-height:1.2;white-space:nowrap}
  .lbl small{display:block;font-weight:400;font-size:13px}
  .bulb{position:absolute;transform:translate(-50%,-50%);width:34px;height:34px;padding:0;border-radius:50%;pointer-events:auto;display:grid;place-items:center}
  #page{display:flex;flex-direction:column;height:100%}
  #res{position:absolute;right:12px;top:12px;max-width:min(620px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;background:rgba(255,255,255,.96);border:1px solid #9aa6ad;border-radius:12px;padding:12px 14px;font-size:14px;display:none;box-shadow:0 6px 24px rgba(0,0,0,.2)}
  #res table{border-collapse:collapse;width:100%}#res td,#res th{padding:4px 8px;border-top:1px solid #e3e6e8;text-align:right;white-space:nowrap}#res td:first-child,#res th:first-child{text-align:left}
  #info{font-size:12px;color:#5e6a72}
  </style>`,
);
document.body.innerHTML = `<div id="page"><div id="bar"></div><div id="wrap"><canvas id="c"></canvas><div id="marks"></div><div id="res"></div></div></div>`;
const bar = document.getElementById("bar")!, wrap = document.getElementById("wrap")!;
let canvas = document.getElementById("c") as HTMLCanvasElement;
const marks = document.getElementById("marks")!, res = document.getElementById("res")!;

let floor = FLOORS[0]!;
let style: PlanStyle = { view: "3d", light: "day", glass: false, furniture: true, shadows: true };
let view = createFloorPlanView(canvas, floor, style);
let firstPicture = 0;

const BULB = `<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7"/></svg>`;
function drawMarks() {
  const dark = style.glass || style.light === "evening";
  const up = style.view === "above" ? 0 : view.wallHeight() + 0.2;
  let html = "";
  const bulbs: [number, number][] = [];
  for (const l of floor.lamps) {
    const out = floor.areas.find((a) => a.id === l.areaId)?.outside;
    const [x, y] = view.toScreen(l.at, out ? 0.3 : style.view === "above" ? 0 : view.wallHeight() + 0.15);
    bulbs.push([x, y]);
    const on = l.level > 0;
    html += `<button class="bulb" data-lamp="${l.id}" aria-label="Lamp" style="left:${x}px;top:${y}px;background:${on ? "#ffc23d" : dark ? "rgba(30,36,42,.9)" : "#fff"};border:1.5px solid ${on ? "#b9791f" : "#8d979d"};color:${on ? "#5a3a08" : dark ? "#aeb8be" : "#6b767d"};${on ? "box-shadow:0 0 16px 4px rgba(255,190,90,.85)" : ""}">${BULB}</button>`;
  }
  for (const a of floor.areas) {
    const xs = a.corners.map((c) => c[0]), ys = a.corners.map((c) => c[1]);
    let [x, y] = view.toScreen([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], a.outside ? 0 : up);
    // a name never sits under a bulb: move it just below (or above) the bulb it would cover
    const halfW = a.name.length * 4.6 + 12, halfH = 22;
    for (let tries = 0; tries < 4; tries++) {
      const hit = bulbs.find(([bx, by]) => Math.abs(bx - x) < halfW + 17 && Math.abs(by - y) < halfH + 17);
      if (!hit) break;
      y = hit[1] >= y ? hit[1] - halfH - 20 : hit[1] + halfH + 20;
    }
    const bg = style.glass ? "rgba(4,12,15,.8)" : dark ? "rgba(20,26,32,.75)" : "rgba(255,255,255,.9)";
    const fg = style.glass ? "#d9f8ff" : dark ? "#f2f4f5" : "#1d2328";
    html += `<div class="lbl" style="left:${x}px;top:${y}px;background:${bg};color:${fg}">${a.name}${READINGS[a.id] ? `<small style="color:${style.glass ? "#7fdcea" : dark ? "#c9d1d6" : "#5e6a72"}">${READINGS[a.id]}</small>` : ""}</div>`;
  }
  marks.innerHTML = html;
}
function draw() {
  const ms = view.render();
  drawMarks();
  return ms;
}
function fit() {
  view.resize(wrap.clientWidth, wrap.clientHeight);
  draw();
}

const lastLevel = new Map<string, number>();
marks.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("[data-lamp]") as HTMLElement | null;
  if (!b) return;
  const lamp = floor.lamps.find((l) => l.id === b.dataset.lamp)!;
  if (lamp.level > 0) lastLevel.set(lamp.id, lamp.level);
  view.setLamp(lamp.id, lamp.level > 0 ? 0 : (lastLevel.get(lamp.id) ?? 1));
  draw();
});

function buttons() {
  const g = (label: string, items: [string, boolean, () => void][]) =>
    `<div class="grp"><span>${label}</span>${items.map(([t, on], i) => `<button data-k="${label}:${i}" class="${on ? "on" : ""}">${t}</button>`).join("")}</div>`;
  const groups: [string, [string, boolean, () => void][]][] = [
    ["Floor", FLOORS.map((f) => [f.name, f === floor, () => { floor = f; rebuild(); }] as [string, boolean, () => void])],
    ["View", [["3D", style.view === "3d", () => set({ view: "3d" })], ["From above", style.view === "above", () => set({ view: "above" })]]],
    ["Light", [["Day", style.light === "day" && !style.glass, () => set({ light: "day", glass: false })], ["Evening", style.light === "evening" && !style.glass, () => set({ light: "evening", glass: false })], ["Glass (HUD)", style.glass, () => set({ glass: true })]]],
    ["Furniture", [["On", style.furniture, () => set({ furniture: true })], ["Off", !style.furniture, () => set({ furniture: false })]]],
    ["Shadows", [["On", style.shadows, () => set({ shadows: true })], ["Off", !style.shadows, () => set({ shadows: false })]]],
  ];
  bar.innerHTML = groups.map(([l, items]) => g(l, items)).join("") + `<button id="run" class="on">Run speed test</button><span id="info"></span>`;
  for (const [l, items] of groups) items.forEach(([, , fn], i) => (bar.querySelector(`[data-k="${l}:${i}"]`) as HTMLElement).onclick = fn);
  (document.getElementById("run") as HTMLButtonElement).onclick = () => void runTest();
  document.getElementById("info")!.textContent = `Screen ${screen.width}×${screen.height}, ${devicePixelRatio}× · first picture ${firstPicture} ms`;
}
function set(part: Partial<PlanStyle>) {
  style = { ...style, ...part };
  view.setStyle(style);
  buttons();
  fit();
}
function rebuild() {
  view.dispose();
  const fresh = canvas.cloneNode() as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  canvas = fresh;
  view = createFloorPlanView(canvas, floor, style);
  buttons();
  fit();
}

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function gpuName() {
  const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
  if (!gl) return "no 3D";
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
}

async function runTest() {
  const run = document.getElementById("run") as HTMLButtonElement;
  run.disabled = true;
  const keep = style;
  const combos: [string, PlanStyle][] = [];
  for (const [name, s] of [
    ["3D Day", { view: "3d", light: "day", glass: false }],
    ["3D Evening", { view: "3d", light: "evening", glass: false }],
    ["3D Glass (HUD)", { view: "3d", light: "evening", glass: true }],
    ["From above", { view: "above", light: "day", glass: false }],
  ] as const) {
    combos.push([`${name}, shadows on`, { ...s, furniture: true, shadows: true }]);
    combos.push([`${name}, shadows off`, { ...s, furniture: true, shadows: false }]);
  }
  const rows: { name: string; build: number; lamp: number; fps: number }[] = [];
  res.style.display = "block";
  const show = (note: string) => {
    res.innerHTML = `<b>${note}</b><table><tr><th>Style</th><th>Drawing it</th><th>Lamp switch</th><th>Turning</th></tr>${rows.map((r) => `<tr><td>${r.name}</td><td>${r.build} ms</td><td>${r.lamp} ms</td><td>${r.fps} pictures/s</td></tr>`).join("")}</table><div id="info" style="margin-top:8px">${navigator.userAgent}<br>${gpuName()} · screen ${screen.width}×${screen.height}, ${devicePixelRatio}× · drawing area ${wrap.clientWidth}×${wrap.clientHeight} · first picture ${firstPicture} ms</div>`;
  };
  for (const [name, s] of combos) {
    show(`Measuring: ${name}…`);
    await frame();
    style = s;
    const t0 = performance.now();
    view.setStyle(style);
    view.render();
    const build = Math.round(performance.now() - t0);
    drawMarks();
    await wait(100);
    // lamp switch: the living room ceiling light off and on, 10 times
    const id = floor.lamps.find((l) => l.level > 0)?.id ?? floor.lamps[0]!.id;
    const level = floor.lamps.find((l) => l.id === id)!.level;
    let total = 0;
    for (let i = 0; i < 10; i++) {
      await frame();
      const t = performance.now();
      view.setLamp(id, i % 2 ? level : 0);
      view.render();
      total += performance.now() - t;
    }
    view.setLamp(id, level);
    // turning the home for 3 seconds, drawing as often as the screen can
    let frames = 0;
    const end = performance.now() + 3000;
    while (performance.now() < end) {
      await frame();
      view.turn(((performance.now() - end + 3000) / 3000) * 0.8);
      view.render();
      frames++;
    }
    view.turn(0);
    rows.push({ name, build, lamp: Math.round((total / 10) * 10) / 10, fps: Math.round(frames / 3) });
  }
  show("Done. Thank you!");
  style = keep;
  view.setStyle(style);
  buttons();
  fit();
  run.disabled = false;
  // leave the results in the demo copy's page server record, so they can be read on the laptop
  const report = { device: navigator.userAgent, gpu: gpuName(), screen: `${screen.width}x${screen.height}@${devicePixelRatio}`, area: `${wrap.clientWidth}x${wrap.clientHeight}`, firstPicture, rows };
  void fetch(`./result.txt?r=${encodeURIComponent(JSON.stringify(report))}`, { cache: "no-store" }).catch(() => {});
}

buttons();
fit();
// from opening the page until the home is on screen (loading included)
firstPicture = Math.round(performance.now());
buttons();
window.addEventListener("resize", fit);

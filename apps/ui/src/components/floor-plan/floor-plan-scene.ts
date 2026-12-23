import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { wallsOf, type FloorPlanWall } from "@nexternel/domain";

/**
 * The floor plan drawn in 3D (three.js). One floor of the home: its Areas (any shape, given as corners
 * in metres), doors, windows, lamps and furniture. The same drawing is shown in every style:
 * 3D or from above, day or evening, glass (the HUD Look), with or without furniture and shadows.
 *
 * It draws only when asked (`render`), never in a loop, so a wall tablet does no work while nothing changes.
 * Lamps are lights from the start (off = no light), so switching one never rebuilds anything.
 */

export type PlanPoint = [number, number];
export type PlanFloorKind = "wood" | "tile" | "concrete" | "carpet" | "grass";
export type PlanArea = { id: string; name: string; corners: PlanPoint[]; floor: PlanFloorKind; outside?: boolean };
export type PlanOpening = { kind: "door" | "window"; from: PlanPoint; to: PlanPoint };
export type PlanLamp = { id: string; areaId: string; at: PlanPoint; level: number; colour: string };
export type PlanFurniture = { at: PlanPoint; size: [number, number, number]; colour: string; lift?: number; turn?: number; round?: number };
/** A reading on the plan: a small tile with its value, laid over the picture (not part of the 3D scene). */
export type PlanReading = { id: string; areaId: string; at: PlanPoint; text: string };
export type PlanFloor = { id: string; name: string; areas: PlanArea[]; openings: PlanOpening[]; lamps: PlanLamp[]; readings?: PlanReading[]; furniture: PlanFurniture[] };

export type PlanStyle = {
  view: "3d" | "above";
  light: "day" | "evening";
  glass: boolean;
  furniture: boolean;
  shadows: boolean;
};

const WALL_HEIGHT = 1.35;
const WALL_THICK = 0.16;
const LAMP_HEIGHT = 1.25;
/** Lamps that cast shadows at once: each one takes a picture slot on the screen's chip (others still give light). */
const MAX_LAMP_SHADOWS = 4;

type Palette = {
  background: number; sky: number; ground: number; ambient: number; sun: number;
  wall: number; wallTop: number; window: number; grass: number; lamp: number; exposure: number;
};
function palette(style: PlanStyle): Palette {
  if (style.glass) return { background: 0x05090b, sky: 0x335a66, ground: 0x05090b, ambient: 0.6, sun: 0, wall: 0x33e1f5, wallTop: 0x33e1f5, window: 0x7af0ff, grass: 0x0f2a1d, lamp: 22, exposure: 1.1 };
  if (style.light === "evening") return { background: 0x1a2027, sky: 0x8193b0, ground: 0x3a332c, ambient: 1.0, sun: 0, wall: 0xe9e2d6, wallTop: 0x30353b, window: 0x34506a, grass: 0x4f6a42, lamp: 26, exposure: 1.15 };
  return { background: 0xeef0f1, sky: 0xffffff, ground: 0xd8d2c8, ambient: style.view === "above" ? 1.35 : 2.2, sun: style.view === "above" ? 0 : 2.4, wall: 0xf4efe7, wallTop: 0x3e444a, window: 0x9fd3e6, grass: 0xa8c98a, lamp: style.view === "above" ? 20 : 9, exposure: 1 };
}

/** Floor coverings drawn in a small picture (no files to load); 2 m per repeat. */
function floorTexture(kind: PlanFloorKind, glass: boolean, grass: number): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  if (glass) {
    g.fillStyle = "#0b161b";
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "rgba(51,225,245,.10)";
    for (let i = 0; i <= 256; i += 32) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
    }
  } else if (kind === "wood") {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = ["#c49a6c", "#bb9062", "#c9a273", "#b88c5f"][i % 4]!;
      g.fillRect(0, i * 32, 256, 32);
      g.fillStyle = "rgba(0,0,0,.12)";
      g.fillRect(0, i * 32, 256, 1.5);
      g.fillRect((i * 97) % 256, i * 32, 1.5, 32);
    }
  } else if (kind === "tile") {
    g.fillStyle = "#e6e1d8";
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "rgba(0,0,0,.13)";
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
    }
  } else if (kind === "concrete") {
    g.fillStyle = "#b7b8b3";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(0,0,0,${((i * 37) % 7) / 100})`;
      g.fillRect((i * 71) % 256, (i * 113) % 256, 2, 2);
    }
  } else if (kind === "carpet") {
    g.fillStyle = "#b9b2c7";
    g.fillRect(0, 0, 256, 256);
  } else {
    g.fillStyle = `#${grass.toString(16).padStart(6, "0")}`;
    g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.5, 0.5);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Plan point (metres, y towards the front) to the 3D world (y is up). */
const world = (p: PlanPoint, up = 0) => new THREE.Vector3(p[0], up, p[1]);

type Wall = FloorPlanWall;

/** Where an opening lies along a wall, as [start, end] in metres from the wall's start; null when it is not on it. */
function openingOn(wall: Wall, o: PlanOpening): [number, number] | null {
  const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
  const d: PlanPoint = [(wall.to[0] - wall.from[0]) / len, (wall.to[1] - wall.from[1]) / len];
  const off = (p: PlanPoint) => Math.abs((p[0] - wall.from[0]) * -d[1] + (p[1] - wall.from[1]) * d[0]);
  if (off(o.from) > 0.05 || off(o.to) > 0.05) return null;
  const t = (p: PlanPoint) => (p[0] - wall.from[0]) * d[0] + (p[1] - wall.from[1]) * d[1];
  const a = Math.min(t(o.from), t(o.to)), b = Math.max(t(o.from), t(o.to));
  return a >= -0.05 && b <= len + 0.05 ? [Math.max(0, a), Math.min(len, b)] : null;
}

export type FloorPlanView = {
  /** Draws the picture now; returns how long the screen took, in milliseconds. */
  render(): number;
  setStyle(style: PlanStyle): void;
  /** 0 = off, up to 1 = full brightness. */
  setLamp(id: string, level: number): void;
  resize(width: number, height: number): void;
  /** Where a plan point (at a height in metres) is on the screen, in pixels from the top left. */
  toScreen(p: PlanPoint, up?: number): [number, number];
  /** The plan point on the floor under a spot on the screen (pixels from the top left). */
  fromScreen(x: number, y: number): PlanPoint | null;
  /** Turns the 3D view around the home (radians); used for the speed test. */
  turn(angle: number): void;
  wallHeight(): number;
  dispose(): void;
};

export function createFloorPlanView(canvas: HTMLCanvasElement, floor: PlanFloor, firstStyle: PlanStyle): FloorPlanView {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const gl = renderer.getContext();
  const probe = new Uint8Array(4);

  let style = firstStyle;
  let scene = new THREE.Scene();
  let camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const lampLights = new Map<string, { light: THREE.PointLight; lamp: PlanLamp }>();
  let width = canvas.clientWidth || 300, height = canvas.clientHeight || 200;
  let angle = 0;

  // the middle and size of the home, for the camera
  const xs = floor.areas.flatMap((a) => a.corners.map((c) => c[0]));
  const ys = floor.areas.flatMap((a) => a.corners.map((c) => c[1]));
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const middle = new THREE.Vector3((box.x0 + box.x1) / 2, 0, (box.y0 + box.y1) / 2);

  function freeScene() {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        const map = (mat as THREE.MeshStandardMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
      const light = o as THREE.PointLight;
      if (light.isLight && light.shadow?.map) light.shadow.map.dispose();
    });
  }

  function build() {
    freeScene();
    scene = new THREE.Scene();
    lampLights.clear();
    const pal = palette(style);
    scene.background = new THREE.Color(pal.background);
    renderer.shadowMap.enabled = style.shadows;
    renderer.toneMappingExposure = pal.exposure;
    const solid = (colour: number, rough = 0.85) => new THREE.MeshStandardMaterial({ color: colour, roughness: rough, metalness: 0 });

    // ground around the home
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(box.x1 - box.x0 + 6, 0.05, box.y1 - box.y0 + 6),
      solid(style.glass ? 0x071014 : style.light === "evening" ? 0x2a3038 : 0xdfe3e6),
    );
    ground.position.set(middle.x, -0.09, middle.z);
    ground.receiveShadow = true;
    scene.add(ground);

    // floors of the Areas (any shape)
    for (const area of floor.areas) {
      const shape = new THREE.Shape(area.corners.map(([x, y]) => new THREE.Vector2(x, y)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false });
      geo.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: floorTexture(area.floor, style.glass && !area.outside, pal.grass), roughness: 0.85 }));
      mesh.position.y = area.outside ? -0.02 : 0;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }

    // walls, with gaps for doors and glass for windows
    const wallMat = style.glass
      ? new THREE.MeshStandardMaterial({ color: pal.wall, transparent: true, opacity: 0.16, emissive: 0x0d4f58, emissiveIntensity: 0.6 })
      : solid(pal.wall, 0.95);
    const capMat = new THREE.MeshBasicMaterial({ color: pal.wallTop });
    const glassMat = new THREE.MeshStandardMaterial({ color: pal.window, transparent: true, opacity: 0.55, roughness: 0.1 });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x33e1f5 });
    for (const wall of wallsOf(floor)) {
      const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
      const d: PlanPoint = [(wall.to[0] - wall.from[0]) / len, (wall.to[1] - wall.from[1]) / len];
      const turnY = -Math.atan2(d[1], d[0]);
      const piece = (t0: number, t1: number, z0: number, z1: number, mat: THREE.Material, cap: boolean) => {
        const l = t1 - t0;
        if (l < 0.02) return;
        const extra = mat === glassMat ? 0 : WALL_THICK;
        const geo = new THREE.BoxGeometry(l + extra, z1 - z0, WALL_THICK);
        const mesh = new THREE.Mesh(geo, mat);
        const mid = (t0 + t1) / 2;
        mesh.position.set(wall.from[0] + d[0] * mid, (z0 + z1) / 2, wall.from[1] + d[1] * mid);
        mesh.rotation.y = turnY;
        mesh.castShadow = mat !== glassMat;
        mesh.receiveShadow = true;
        scene.add(mesh);
        if (cap) {
          const top = new THREE.Mesh(new THREE.BoxGeometry(l + extra, 0.012, WALL_THICK + 0.002), capMat);
          top.position.set(mesh.position.x, z1 + 0.006, mesh.position.z);
          top.rotation.y = turnY;
          scene.add(top);
          if (style.glass) {
            const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
            edges.position.copy(mesh.position);
            edges.rotation.y = turnY;
            scene.add(edges);
          }
        }
      };
      const cuts = floor.openings
        .map((o) => ({ o, at: openingOn(wall, o) }))
        .filter((c): c is { o: PlanOpening; at: [number, number] } => c.at !== null)
        .sort((p, q) => p.at[0] - q.at[0]);
      let at = 0;
      for (const { o, at: [s, e] } of cuts) {
        piece(at, s, 0, WALL_HEIGHT, wallMat, true);
        if (o.kind === "window") {
          piece(s, e, 0, 0.75, wallMat, true);
          piece(s, e, 0.75, WALL_HEIGHT, glassMat, false);
        }
        at = e;
      }
      piece(at, len, 0, WALL_HEIGHT, wallMat, true);
    }

    // furniture
    if (style.furniture) {
      for (const f of floor.furniture) {
        const [w, dd, h] = f.size;
        const geo = new RoundedBoxGeometry(w, h, dd, 2, Math.min(f.round ?? 0.06, w / 2, dd / 2, h / 2));
        const mat = style.glass ? new THREE.MeshStandardMaterial({ color: 0x14343c, emissive: 0x082026 }) : solid(new THREE.Color(f.colour).getHex());
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.copy(world(f.at, (f.lift ?? 0) + h / 2));
        mesh.rotation.y = -(f.turn ?? 0);
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
      }
    }

    // light: the sky, the sun by day, and every lamp (off = no light)
    scene.add(new THREE.HemisphereLight(pal.sky, pal.ground, pal.ambient));
    if (pal.sun) {
      const sun = new THREE.DirectionalLight(0xfff4e0, pal.sun);
      sun.position.set(middle.x - 8, 14, middle.z - 6);
      sun.target.position.copy(middle);
      sun.castShadow = style.shadows;
      sun.shadow.mapSize.set(2048, 2048);
      const r = Math.max(box.x1 - box.x0, box.y1 - box.y0);
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r });
      sun.shadow.bias = -0.0005;
      scene.add(sun, sun.target);
    }
    let shadowsLeft = style.shadows && !style.glass ? MAX_LAMP_SHADOWS : 0;
    for (const lamp of floor.lamps) {
      const light = new THREE.PointLight(new THREE.Color(lamp.colour), pal.lamp * lamp.level, 7.5, 1.6);
      light.position.copy(world(lamp.at, LAMP_HEIGHT));
      light.userData.full = pal.lamp;
      if (shadowsLeft > 0) {
        light.castShadow = true;
        light.shadow.mapSize.set(512, 512);
        light.shadow.bias = -0.002;
        shadowsLeft--;
      }
      scene.add(light);
      lampLights.set(lamp.id, { light, lamp });
    }
    placeCamera();
  }

  function placeCamera() {
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    if (style.view === "above") {
      camera.position.set(middle.x, 40, middle.z);
      camera.up.set(0, 0, -1);
    } else {
      const r = Math.hypot(9, 17);
      camera.position.set(middle.x + Math.sin(0.49 + angle) * r, 17, middle.z + Math.cos(0.49 + angle) * r);
    }
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    // fit the whole home (walls included) in the picture, keeping its shape
    const inv = camera.matrixWorldInverse;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [box.x0, box.x1]) for (const y of [box.y0, box.y1]) for (const h of [0, WALL_HEIGHT]) {
      const v = new THREE.Vector3(x, h, y).applyMatrix4(inv);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    const pad = 0.06, w = (x1 - x0) * (1 + pad), h = (y1 - y0) * (1 + pad), aspect = width / height;
    const cw = Math.max(w, h * aspect), ch = cw / aspect;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    Object.assign(camera, { left: mx - cw / 2, right: mx + cw / 2, top: my + ch / 2, bottom: my - ch / 2 });
    camera.updateProjectionMatrix();
  }

  renderer.setSize(width, height, false);
  build();

  return {
    render() {
      const t = performance.now();
      renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe); // waits until the screen has really drawn it
      return performance.now() - t;
    },
    setStyle(next) {
      style = next;
      angle = 0;
      build();
    },
    setLamp(id, level) {
      const l = lampLights.get(id);
      if (!l) return;
      l.lamp.level = level;
      l.light.intensity = (l.light.userData.full as number) * level;
    },
    resize(w, h) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      renderer.setSize(width, height, false);
      placeCamera();
    },
    toScreen(p, up = 0) {
      const v = world(p, up).project(camera);
      return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
    },
    fromScreen(x, y) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
      const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      return hit ? [hit.x, hit.z] : null;
    },
    turn(a) {
      if (style.view !== "3d") return;
      angle = a;
      placeCamera();
    },
    wallHeight: () => WALL_HEIGHT,
    dispose() {
      freeScene();
      renderer.dispose();
    },
  };
}

// An original stock car body (no wheels — the race rig adds them): lofted shell with open wheel
// arches, glass, a driver's window net, cabin with roll cage and driver, splitter, side skirts,
// spoiler, mirror, tow hooks and exhaust. Built in its own space: resting on y = 0, centered,
// nose toward +Z, driver on the +X side (the car's left).
import { box, element, sphere, torus, type Object3D } from "scenewright/std";
import {
  AXLE_Y, AXLE_Z, ARCH_R, CENTER, J_WIN_BOT, J_WIN_TOP, NA, NB, RW, SIDE, WS, Z_FRONT, Z_REAR,
  bKnots, halfSection, section, sideX, slide, stations, yBase, yBelt, yTop, xTop, T_BOT, T_TOP,
} from "./body.ts";
import { add, compact, cross, empty, fixWinding, flipped, grid, merge, mul, norm, prism, solid, strip, sub, tube, type MeshData, type V2, type V3 } from "./mesh.ts";
import * as M from "./materials.ts";
import { baseWgsl, glassDecals, paintDecals, seamsWgsl } from "./livery.ts";

export interface CarOptions { paint?: string; accent?: string; number?: number; sponsor?: string; dirt?: number }

const ARCH_EDGES = [-AXLE_Z - ARCH_R, -AXLE_Z + ARCH_R, AXLE_Z - ARCH_R, AXLE_Z + ARCH_R];

/** Bottom of the side in an arch run (the arch circle, reaching axle height at the run's ends). */
const archBottom = (z: number) => {
  const az = z > 0 ? AXLE_Z : -AXLE_Z, dz = z - az;
  return Math.max(yBase(z), AXLE_Y + Math.sqrt(Math.max(0, ARCH_R * ARCH_R - dz * dz)));
};

type Piece = { mesh: MeshData; look: keyof typeof LOOKS };
const LOOKS = { paint: 0, glass: 0, black: 0, liner: 0, cage: 0, seat: 0, suit: 0, helmet: 0, visor: 0, net: 0, metal: 0, hook: 0, exhaust: 0, carbon: 0, mirror: 0 };

/** The painted shell, its glass, and the edges where they meet. */
function shell(pieces: Piece[]) {
  const extra = [WS.top, WS.bottom, RW.top, RW.bottom, SIDE.rear, SIDE.front];
  const runs: [number, number, boolean][] = [
    [Z_REAR, ARCH_EDGES[0], false], [ARCH_EDGES[0], ARCH_EDGES[1], true], [ARCH_EDGES[1], ARCH_EDGES[2], false],
    [ARCH_EDGES[2], ARCH_EDGES[3], true], [ARCH_EDGES[3], Z_FRONT, false],
  ];
  const aLo = CENTER - (NA - 1), aHi = CENTER + (NA - 1);                 // windshield / rear glass columns
  const bR = (k: number) => CENTER + (NA - 1) + k, bL = (k: number) => CENTER - (NA - 1) - k;
  const paint = empty(), glass = empty();
  for (const [from, to, arch] of runs) {
    const zs = stations(from, to, 0.012, extra);
    const rows = zs.map((z) => section(z, arch ? archBottom(z) : yBase(z), arch ? 0.035 : undefined).pts);
    // Which quads are glass (or the open driver's window).
    const win = (i: number, j: number): "windshield" | "rear" | "left" | "right" | null => {
      const z0 = zs[i], z1 = zs[i + 1];
      const within = (lo: number, hi: number) => z0 >= lo - 1e-6 && z1 <= hi + 1e-6;
      if (j >= aLo && j < aHi) {
        if (within(WS.top, WS.bottom)) return "windshield";
        if (within(RW.bottom, RW.top)) return "rear";
      }
      if (within(SIDE.rear, SIDE.front)) {
        if (j >= bR(J_WIN_TOP) && j < bR(J_WIN_BOT)) return "left";     // +X: the driver's side
        if (j >= bL(J_WIN_BOT) && j < bL(J_WIN_TOP)) return "right";
      }
      return null;
    };
    merge(paint, grid(rows, (i, j) => win(i, j) === null));
    // Glass: the same surface, as a thin slab (outside a hair proud, inside 5 mm in).
    for (const which of ["windshield", "rear", "right"] as const) {
      const keep = (i: number, j: number) => win(i, j) === which;
      const sheet = grid(rows, keep, (i, j) => [zs[i], j]);
      if (sheet.indices.length === 0) continue;
      merge(glass, slab(sheet, 0.0008, 0.005));
    }
  }
  pieces.push({ mesh: paint, look: "paint" }, { mesh: glass, look: "glass" });
  // The driver's window opening: the shell's thickness around it.
  pieces.push({ mesh: windowReveal(), look: "liner" });
  pieces.push({ mesh: windowNet(), look: "net" });
  // Front and rear faces: flat, inside the end sections.
  for (const [z, out] of [[Z_FRONT, 1], [Z_REAR, -1]] as [number, number][]) {
    const pts = section(z).pts;
    const c: V3 = [0, (yTop(z) + yBase(z)) / 2, z];
    const m = empty();
    m.positions.push(c); m.normals.push([0, 0, out]); m.uvs.push([0, 0]);
    for (const p of pts) { m.positions.push(p); m.normals.push([0, 0, out]); m.uvs.push([0, 0]); }
    for (let k = 1; k < pts.length; k++) m.indices.push(0, k, k + 1);
    m.indices.push(0, pts.length, 1);
    pieces.push({ mesh: fixWinding(m), look: "paint" });
  }
  // Where a rocker or bumper ends at an arch: a flat face from the skin to the wheel tub.
  for (const ze of ARCH_EDGES) {
    const outer = (Math.abs(ze) > AXLE_Z) === (ze > 0);               // the bumper side of the arch
    const dir = (ze > 0 ? 1 : -1) * (outer ? -1 : 1) * (Math.abs(ze) > AXLE_Z ? 1 : 1);
    const facing = Math.abs(ze) > AXLE_Z ? (ze > 0 ? 1 : -1) * -1 : (ze > 0 ? 1 : -1);
    void dir;
    for (const s of [1, -1]) {
      const yb = yBase(ze);
      const poly: V3[] = [];
      for (let n = 0; n <= 10; n++) { const y = AXLE_Y + (yb - AXLE_Y) * (n / 10); poly.push([s * sideX(ze, y), y, ze]); }
      poly.push([s * 0.55, yb, ze], [s * (sideX(ze, AXLE_Y) - 0.035), AXLE_Y, ze]);
      const m = empty();
      const c = poly.reduce((a, p) => add(a, mul(p, 1 / poly.length)), [0, 0, 0] as V3);
      m.positions.push(c); m.normals.push([0, 0, facing]); m.uvs.push([0, 0]);
      for (const p of poly) { m.positions.push(p); m.normals.push([0, 0, facing]); m.uvs.push([0, 0]); }
      for (let k = 1; k <= poly.length; k++) m.indices.push(0, k, (k % poly.length) + 1);
      pieces.push({ mesh: fixWinding(m), look: "paint" });
    }
  }
}

/** A thin solid from a surface patch: outside pushed out by `outT`, inside pulled in by `inT`, edges closed. */
function slab(sheet: MeshData, outT: number, inT: number): MeshData {
  const outer: MeshData = { ...sheet, positions: sheet.positions.map((p, k) => add(p, mul(sheet.normals[k], outT))) };
  const inner = flipped({ ...sheet, positions: sheet.positions.map((p, k) => add(p, mul(sheet.normals[k], -inT))), normals: sheet.normals });
  const m = merge(merge(empty(), outer), inner);
  // Boundary edges (used by one triangle): close them with a side wall.
  const count = new Map<string, [number, number]>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let k = 0; k < sheet.indices.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = sheet.indices[k + e], b = sheet.indices[k + ((e + 1) % 3)];
      const kk = key(a, b);
      if (count.has(kk)) count.delete(kk); else count.set(kk, [a, b]);
    }
  }
  for (const [a, b] of count.values()) {
    const pa = outer.positions[a], pb = outer.positions[b], qa = sheet.positions[a], qb = sheet.positions[b];
    const ia = add(qa, mul(sheet.normals[a], -inT)), ib = add(qb, mul(sheet.normals[b], -inT));
    // Outward for an edge walked counter-clockwise: along × normal.
    const n = norm(cross(sub(pb, pa), sheet.normals[a]));
    const base = m.positions.length;
    m.positions.push(pa, pb, ib, ia);
    for (let q = 0; q < 4; q++) { m.normals.push(n); m.uvs.push([0, 0]); }
    m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return fixWinding(m);
}

/** Points on the driver's side greenhouse surface at (z, t along the side), pushed in by `inset`. */
function greenhouse(z: number, t: number, inset = 0): V3 {
  const h = halfSection(z);
  // Interpolate between B knots by parameter t.
  const ks = bKnots(z);
  let k = 0;
  while (k + 2 < ks.length && t > ks[k + 1]) k++;
  const f = (t - ks[k]) / Math.max(1e-9, ks[k + 1] - ks[k]);
  const a = h.B[k], b = h.B[k + 1];
  const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
  // Inward normal of the curve in the section plane.
  const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
  const nx = ty / l, ny = -tx / l;   // points outward (right of walking downward on +X)
  return [x - nx * inset, y - ny * inset, z];
}

/** The window opening's edges: a strip from the skin to 2.5 cm inside, all around the driver's window. */
function windowReveal(): MeshData {
  const zs: number[] = [];
  for (let k = 0; k <= 60; k++) zs.push(SIDE.rear + ((SIDE.front - SIDE.rear) * k) / 60);
  const top = zs.map((z) => ({ z, t: Math.max(slide(z), T_TOP) }));
  const loop: { z: number; t: number }[] = [];
  for (const p of top) loop.push(p);                                     // along the top edge, rear → front
  loop.push({ z: SIDE.front, t: T_BOT });
  for (let k = zs.length - 1; k >= 0; k--) loop.push({ z: zs[k], t: T_BOT });    // along the bottom, front → rear
  loop.push(loop[0]);
  const outer = loop.map((p) => greenhouse(p.z, p.t, 0)), inner = loop.map((p) => greenhouse(p.z, p.t, 0.025));
  return fixWindingTowardOpening(strip(outer, inner));
}
function fixWindingTowardOpening(m: MeshData): MeshData { return m; }

/** The driver's window net: woven ribbons across the opening, 2 cm inside the skin. */
function windowNet(): MeshData {
  const m = empty();
  const z0 = -0.62, z1 = 0.42, t0 = 0.16, t1 = T_BOT - 0.03;
  const ribbon = (pts: V3[], w: number, across: (k: number) => V3) => {
    const a = pts.map((p, k) => add(p, mul(across(k), w / 2))), b = pts.map((p, k) => add(p, mul(across(k), -w / 2)));
    const s = strip(a, b);
    merge(m, s);
    merge(m, flipped(s));
  };
  const nz = 14, nt = 7;
  for (let n = 0; n <= nz; n++) {
    const z = z0 + ((z1 - z0) * n) / nz;
    const pts: V3[] = [];
    for (let k = 0; k <= 10; k++) pts.push(greenhouse(z, t0 + ((t1 - t0) * k) / 10, 0.022));
    ribbon(pts, n === 0 || n === nz ? 0.04 : 0.016, () => [0, 0, 1]);
  }
  for (let n = 0; n <= nt; n++) {
    const t = t0 + ((t1 - t0) * n) / nt;
    const pts: V3[] = [];
    for (let k = 0; k <= 20; k++) pts.push(greenhouse(z0 + ((z1 - z0) * k) / 20, t, 0.020));
    ribbon(pts, n === 0 || n === nt ? 0.04 : 0.016, (k) => norm(sub(greenhouse(z0 + ((z1 - z0) * k) / 20, t + 0.02, 0.02), pts[k])));
  }
  return m;
}

/** Wheel tubs: a half drum around each wheel, closed on the inside. */
function tubs(pieces: Piece[]) {
  const R = 0.445, x0 = 0.53, x1 = 0.935;
  const a0 = -24, a1 = 204, n = 40;
  for (const az of [AXLE_Z, -AXLE_Z]) {
    for (const s of [1, -1]) {
      const rows: V3[][] = [];
      for (let k = 0; k <= n; k++) {
        const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
        const y = AXLE_Y + R * Math.sin(a), z = az + R * Math.cos(a);
        rows.push([[s * x0, y, z], [s * x1, y, z]]);
      }
      // Seen from the wheel, the drum's inside is its outside.
      let drum = grid(rows);
      if (drum.normals[0][1] * 0 + dot3(drum.normals[Math.floor(drum.normals.length / 2)], [0, -1, 0]) < 0) drum = flipped(drum);
      pieces.push({ mesh: drum, look: "black" });
      // The inner wall.
      const m = empty();
      m.positions.push([s * x0, AXLE_Y, az]); m.normals.push([-s, 0, 0].map((v) => -v) as V3); m.uvs.push([0, 0]);
      for (let k = 0; k <= n; k++) { const p = rows[k][0]; m.positions.push(p); m.normals.push([s, 0, 0]); m.uvs.push([0, 0]); }
      for (let k = 1; k <= n; k++) m.indices.push(0, k, k + 1);
      m.indices.push(0, n + 1, 1);
      m.normals[0] = [s, 0, 0];
      pieces.push({ mesh: fixWinding(m), look: "black" });
    }
  }
}
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A thin plate in the z–y plane at x (thickness t) between a bottom and a top polyline [z, y]; `flat` lays it across x instead. */
function fin(bot: V2[], top: V2[], x: number, t: number, flat = false): MeshData {
  if (flat) {
    // A plate spanning x ± t/2 along the polyline (bot), 8 mm thick.
    const a = bot.map(([z, y]) => [-t / 2, y, z] as V3), b = bot.map(([z, y]) => [t / 2, y, z] as V3);
    const up = strip(b, a), down = strip(a.map((p) => [p[0], p[1] - 0.008, p[2]] as V3), b.map((p) => [p[0], p[1] - 0.008, p[2]] as V3));
    return fixWinding(merge(merge(empty(), orientY(up, 1)), orientY(down, -1)));
  }
  const L = bot.map(([z, y]) => [x + t / 2, y, z] as V3), Lt = top.map(([z, y]) => [x + t / 2, y, z] as V3);
  const Rr = bot.map(([z, y]) => [x - t / 2, y, z] as V3), Rt = top.map(([z, y]) => [x - t / 2, y, z] as V3);
  const m = empty();
  for (const [a, b, dir] of [[L, Lt, 1], [Rr, Rt, -1]] as [V3[], V3[], number][]) {
    const sd = strip(a, b);
    sd.normals = sd.normals.map(() => [dir, 0, 0] as V3);
    merge(m, sd);
  }
  const lid = strip(Lt, Rt);
  lid.normals = lid.normals.map(() => [0, 1, 0] as V3);
  merge(m, lid);
  return fixWinding(m);
}
function orientY(m: MeshData, dir: number): MeshData { m.normals = m.normals.map((n) => (n[1] * dir < 0 ? mul(n, -1) : n)); return m; }

/** The cockpit: floor, firewalls, door bars and roll cage, seat, steering wheel, and the driver. */
function cabin(center: V3, o: Required<CarOptions>): Object3D[] {
  const grey = M.plain({ center, color: "#3b3d40", rough: 0.6 });
  const dark = M.plain({ center, color: "#16171a", rough: 0.7 });
  const out: Object3D[] = [
    box({ size: [1.62, 0.012, 2.2], position: [0, 0.226, -0.2], color: "#2a2b2d", material: "matte", shader: dark }),           // floor
    box({ size: [1.66, 0.62, 0.02], position: [0, 0.53, 0.9], color: "#3b3d40", material: "matte", shader: grey }),             // firewall
    box({ size: [1.50, 0.06, 0.30], position: [0, 0.80, 0.74], radius: 0.02, color: "#16171a", material: "matte", shader: dark }), // dash
    box({ size: [0.50, 0.16, 0.05], position: [0.33, 0.80, 0.58], radius: 0.015, color: "#101113", material: "matte", shader: dark }), // gauge panel
    box({ size: [1.66, 0.70, 0.02], position: [0, 0.57, -1.30], color: "#3b3d40", material: "matte", shader: grey }),            // rear firewall
    box({ size: [1.50, 0.02, 0.46], position: [0, 0.925, -1.53], color: "#16171a", material: "matte", shader: dark }),           // package shelf
  ];
  for (const s of [1, -1]) out.push(box({ size: [0.02, 0.6, 2.16], position: [s * 0.85, 0.53, -0.2], color: "#3b3d40", material: "matte", shader: grey }));
  // Roll cage: main hoop behind the seat, a hoop along the A-pillars, roof bars, door bars, braces.
  const cage = empty();
  const T = (pts: V3[], r = 0.021) => { for (let k = 0; k + 1 < pts.length; k++) merge(cage, tube(pts[k], pts[k + 1], r, 12)); };
  const hoop = (z: number, top: number): V3[] => [[0.80, 0.24, z], [0.76, 0.86, z], [0.66, top - 0.06, z], [0.5, top, z], [-0.5, top, z], [-0.66, top - 0.06, z], [-0.76, 0.86, z], [-0.80, 0.24, z]];
  T(hoop(-0.78, yTop(-0.78) - 0.045));
  for (const s of [1, -1]) {
    T([[s * 0.80, 0.30, 0.86], [s * 0.74, 0.86, 0.62], [s * 0.5, yTop(0.14) - 0.045, 0.14]]);   // A-pillar bar
    T([[s * 0.5, yTop(0.14) - 0.045, 0.14], [s * 0.5, yTop(-0.3) - 0.045, -0.3], [s * 0.5, yTop(-0.78) - 0.045, -0.78]]);  // roof bar
    T([[s * 0.5, yTop(-0.78) - 0.045, -0.78], [s * 0.62, 0.62, -1.62]]);                          // rear brace
  }
  T([[0.5, yTop(0.14) - 0.045, 0.14], [-0.5, yTop(0.14) - 0.045, 0.14]]);
  T([[0.5, yTop(-0.3) - 0.045, -0.3], [-0.5, yTop(-0.78) - 0.045, -0.78]]);                       // roof X
  T([[0.76, 0.86, -0.78], [-0.80, 0.30, -0.78]]);                                                   // hoop diagonal
  // Door bars: four on the driver's side (they show through the net), three on the other.
  for (const y of [0.34, 0.47, 0.60, 0.73]) T([[0.81, y, -0.78], [0.81, y + 0.03, 0.0], [0.80, y, 0.84]], 0.019);
  for (const y of [0.36, 0.52, 0.68]) T([[-0.81, y, -0.78], [-0.81, y + 0.03, 0.0], [-0.80, y, 0.84]], 0.019);
  T([[0.81, 0.34, -0.2], [0.81, 0.73, 0.4]], 0.017);
  out.push(solid(cage, { color: "#d7d6d0", material: "glossy", shader: M.plain({ center, color: "#d7d6d0", rough: 0.3, grain: 0.06 }) }));
  // Containment seat (aluminum shell with black pads) on the driver's side.
  const seatC: V3 = [0.33, 0.0, -0.42];
  const alu = M.plain({ center, color: "#9a9ea3", rough: 0.35, metallic: 1, grain: 0.1 });
  out.push(
    box({ size: [0.44, 0.07, 0.48], position: [seatC[0], 0.29, seatC[2]], radius: 0.02, color: "#9a9ea3", material: "metal", shader: alu }),
    box({ size: [0.46, 0.78, 0.05], position: [seatC[0], 0.68, seatC[2] - 0.27], radius: 0.02, color: "#9a9ea3", material: "metal", shader: alu, rotate: [-12, 0, 0] }),
  );
  for (const s of [1, -1]) {
    out.push(box({ size: [0.04, 0.52, 0.34], position: [seatC[0] + s * 0.22, 0.56, seatC[2] - 0.12], radius: 0.015, color: "#9a9ea3", material: "metal", shader: alu }));
    out.push(box({ size: [0.05, 0.22, 0.22], position: [seatC[0] + s * 0.16, 1.0, seatC[2] - 0.08], radius: 0.03, soft: 0.3, color: "#151517", material: "matte", shader: dark }));
  }
  // The driver: fire suit, gloves, a helmet with a dark visor (no face to see).
  const suit = o.accent, suitShader = M.plain({ center, color: suit, rough: 0.8, grain: 0.12 });
  out.push(
    box({ size: [0.40, 0.50, 0.24], position: [seatC[0], 0.60, seatC[2] - 0.08], radius: 0.09, soft: 0.4, color: suit, material: "matte", shader: suitShader, rotate: [-12, 0, 0] }),
    box({ size: [0.34, 0.16, 0.42], position: [seatC[0], 0.38, seatC[2] + 0.18], radius: 0.07, soft: 0.4, color: suit, material: "matte", shader: suitShader }),
  );
  const arms = empty();
  for (const s of [1, -1]) {
    const sh: V3 = [seatC[0] + s * 0.19, 0.80, seatC[2] - 0.04], el: V3 = [seatC[0] + s * 0.22, 0.66, seatC[2] + 0.22], gr: V3 = [seatC[0] + s * 0.15, 0.84, 0.08];
    merge(arms, tube(sh, el, 0.05, 12)); merge(arms, tube(el, gr, 0.043, 12));
    out.push(sphere({ radius: 0.042, position: gr, color: "#151517", material: "matte", shader: dark }));
  }
  out.push(solid(arms, { color: suit, material: "matte", shader: suitShader }));
  out.push(sphere({ radius: 0.14, position: [seatC[0], 1.0, seatC[2] + 0.02], color: o.paint, material: "glossy", shader: M.plain({ center, color: o.paint, rough: 0.12, grain: 0.03 }) }));
  out.push(box({ size: [0.21, 0.075, 0.05], position: [seatC[0], 1.0, seatC[2] + 0.145], radius: 0.03, color: "#08090b", material: "glossy" }));
  // Steering wheel and column.
  out.push(torus({ radius: 0.165, tube: 0.017, position: [seatC[0], 0.84, 0.1], rotate: [72, 0, 0], color: "#141416", material: "rubber" }));
  out.push(solid(tube([seatC[0], 0.84, 0.1], [seatC[0], 0.74, 0.6], 0.025, 12), { color: "#2d2e30", material: "metal", roughness: 0.4 }));
  return out;
}

/** Outside fittings: the driver's mirror, tow hooks, side exhaust. */
function fittings(center: V3, o: Required<CarOptions>): Object3D[] {
  const out: Object3D[] = [];
  // Mirror on the driver's A-pillar base: carbon housing on a short stalk, a glass face looking back.
  const mz = 0.70, my = yBelt(mz) + 0.07, mx = sideX(mz, yBelt(mz)) - 0.04;
  out.push(box({ size: [0.04, 0.065, 0.11], position: [mx + 0.01, my, mz], radius: 0.018, color: "#18191b", material: "glossy", shader: M.carbon({ center }) }));
  out.push(solid(tube([mx - 0.06, my - 0.04, mz + 0.02], [mx, my - 0.01, mz], 0.008, 8), { color: "#18191b", material: "plastic" }));
  out.push(box({ size: [0.03, 0.05, 0.004], position: [mx + 0.01, my, mz - 0.056], radius: 0.002, color: "#cfd3d6", material: "chrome" }));
  // Tow hooks: bright straps under the front and at the back.
  for (const [z, y, rot] of [[2.44, 0.11, 0], [-2.475, 0.24, 0]] as [number, number, number][]) {
    out.push(torus({ radius: 0.03, tube: 0.006, position: [0.42, y, z], rotate: [90, rot, 0], color: "#d4202a", material: "plastic", shader: M.plain({ center, color: "#d4202a", rough: 0.45 }) }));
  }
  // Side exhaust under the passenger door: two pipes ending at the skirt.
  for (const z of [-0.62, -0.74]) {
    out.push(solid(tube([-0.70, 0.11, z], [-0.958, 0.11, z], 0.032, 20), { color: "#6a5a48", material: "metal", shader: M.plain({ center, color: "#5c4c3e", rough: 0.4, metallic: 1, grain: 0.3 }) }));
  }
  void o;
  return out;
}

export default element({
  name: "stockcar",
  size: [1.95, 1.25, 5.0],
  about: "original stock-car body without wheels (nose +Z, driver at +X); `paint`, `accent` livery colors, `number`, `sponsor` (hood name), `dirt` 0–1 (rubber marks, brake dust, road grime)",
}, (o: CarOptions) => {
  const opts: Required<CarOptions> = { paint: o.paint ?? "#123f7a", accent: o.accent ?? "#f2c230", number: o.number ?? 27, sponsor: o.sponsor ?? "VOLTRA", dirt: o.dirt ?? 0 };
  const pieces: Piece[] = [];
  shell(pieces);
  tubs(pieces);
  // Measure everything first: pt.local in the shaders is measured from the middle of this box.
  const c = Math.cos((15 * Math.PI) / 180), sn = Math.sin((15 * Math.PI) / 180);
  pieces.push({ mesh: prism([[-0.82, 0], [0.82, 0], [0.82, 0.16], [-0.82, 0.16]], [0, 0.95, -2.455 - 0.004], [1, 0, 0], [0, c, -sn], [0, sn, c], 0.008), look: "paint" });
  // Spoiler end plates and the two roof rails (fins that keep the car down when it spins).
  for (const sx of [1, -1]) {
    pieces.push({ mesh: prism([[-2.47, 0.95], [-2.22, 0.968], [-2.494, 1.105]], [sx * 0.825 + 0.003, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0], 0.006), look: "paint" });
    const bot: V2[] = [], top: V2[] = [];
    for (let k = 0; k <= 16; k++) {
      const z = -0.15 - (0.8 * k) / 16, y = yTop(z) - 0.04 * (0.42 / xTop(z)) ** 2;
      bot.push([z, y - 0.006]); top.push([z, y + 0.015 * Math.min(1, k / 3, (16 - k) / 3)]);
    }
    pieces.push({ mesh: fin(bot, top, sx * 0.42, 0.007), look: "paint" });
  }
  // Rear diffuser: the floor rises to the bottom of the rear bumper.
  pieces.push({ mesh: fin([[-1.8, 0.035], [-2.46, 0.19]], [[-1.8, 0.035], [-2.46, 0.19]], 0, 1.6, true), look: "black" });
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pieces) for (const q of p.mesh.positions) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); }
  // The splitter reaches the front (z = 2.5) and the floor (y = 0).
  lo[1] = Math.min(lo[1], 0); hi[2] = Math.max(hi[2], 2.5);
  const center: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const shaders: Record<string, { shader: ReturnType<typeof M.plain>; material: string; color?: string }> = {
    paint: { shader: M.carPaint({ center, paint: opts.paint, dirt: opts.dirt, base: baseWgsl(opts), seams: seamsWgsl(), decals: paintDecals(opts) }), material: "glossy", color: opts.paint },
    glass: { shader: M.tintedGlass({ center, tint: "#aab4b8", strip: opts.accent, decals: glassDecals(), dirt: opts.dirt }), material: "glass", color: "#aab4b8" },
    black: { shader: M.satinBlack({ center, dust: opts.dirt }), material: "matte", color: "#141516" },
    liner: { shader: M.satinBlack({ center, color: "#2a2c2e", rough: 0.7 }), material: "matte", color: "#2a2c2e" },
    net: { shader: M.netRibbon({ center }), material: "matte", color: "#0b0b0c" },
  };
  const objs: Object3D[] = pieces.map((p) => {
    const look = shaders[p.look] ?? shaders.black;
    return solid(p.mesh, { color: look.color ?? "#888888", material: look.material, shader: look.shader });
  });
  objs.push(box({ size: [1.12, 0.008, 4.4], position: [0, 0.035, 0], color: "#151617", material: "matte", shader: shaders.black.shader }));
  objs.push(box({ size: [1.84, 0.03, 0.66], position: [0, 0.015, 2.17], radius: 0.008, color: "#18191b", material: "glossy", shader: M.carbon({ center }) }));
  for (const s of [1, -1]) objs.push(box({ size: [0.025, 0.085, 1.80], position: [s * 0.945, 0.055, 0], radius: 0.006, color: "#18191b", material: "glossy", shader: M.carbon({ center }) }));
  objs.push(...cabin(center, opts), ...fittings(center, opts));
  void compact; void yBelt; void xTop;
  return objs;
});

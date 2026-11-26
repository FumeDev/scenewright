// The stock car's shell as math: a loft of cross-sections along Z. Every section is one curve from
// the bottom of the left side, up over the roof (or hood, or deck), down to the bottom of the right
// side. Its shape is set by a handful of smooth profiles along the car (heights and widths), so
// the panels are curved like pressed sheet, and the wheel arches are cut by raising the bottom
// of the side where the wheels are.
import { curve, lerp, smooth, type V2, type V3 } from "./mesh.ts";

// ---------------------------------------------------------------- the car's measures (meters)
export const LEN = 5.0, HALF_W = 0.975, HEIGHT = 1.25;
export const AXLE_Z = 1.37, AXLE_Y = 0.22, ARCH_R = 0.42;        // axle height above the body's bottom (wheel 0.34 − ride 0.12)
export const Z_FRONT = 2.47, Z_REAR = -2.47;                      // where the shell ends (splitter and spoiler reach ±2.5)
export const WS = { bottom: 0.88, top: 0.16 };                    // windshield, along z
export const RW = { top: -1.0, bottom: -1.74 };                   // rear window
export const SIDE = { front: 0.85, rear: -1.35 };                 // side windows' ends (at the beltline)
export const T_TOP = 0.10, T_BOT = 0.94;                          // side glass between these shares of the greenhouse side

// Centerline height of the top: nose, hood, windshield, roof, rear window, deck.
export const yTop = curve([
  [-2.47, 0.955], [-2.40, 0.968], [-2.1, 0.976], [-1.80, 0.99], [-1.60, 1.04], [-1.30, 1.125], [-1.0, 1.203],
  [-0.80, 1.236], [-0.45, 1.25], [-0.10, 1.246], [0.05, 1.233], [0.16, 1.207], [0.50, 1.046], [0.88, 0.866],
  [1.0, 0.838], [1.5, 0.792], [2.0, 0.748], [2.2, 0.722], [2.28, 0.705], [2.33, 0.682], [2.37, 0.64], [2.41, 0.555], [2.44, 0.44], [2.46, 0.31], [2.47, 0.21],
]);
// Half width of the top surface (hood / roof / deck) before it rolls over into the sides.
export const xTop = curve([
  [-2.47, 0.68], [-2.35, 0.77], [-2.0, 0.80], [-1.80, 0.79], [-1.30, 0.68], [-1.0, 0.605], [-0.4, 0.585],
  [0.16, 0.60], [0.88, 0.75], [1.5, 0.77], [2.2, 0.73], [2.33, 0.69], [2.42, 0.62], [2.47, 0.58],
]);
// How much the top falls from the centerline to its edge (crown).
const crown = curve([[-2.47, 0.02], [-1.8, 0.02], [-1.3, 0.035], [-0.9, 0.04], [0.16, 0.045], [0.5, 0.06], [0.88, 0.04], [1.5, 0.035], [2.47, 0.03]]);
// Beltline: where the side ends and the greenhouse (or fender top) begins.
export const yBelt = curve([
  [-2.47, 0.90], [-2.0, 0.915], [-1.4, 0.92], [-0.9, 0.905], [0.0, 0.882], [0.88, 0.80], [1.4, 0.725], [2.0, 0.665],
  [2.28, 0.625], [2.33, 0.60], [2.37, 0.565], [2.41, 0.49], [2.44, 0.385], [2.46, 0.265], [2.47, 0.175],
]);
// Body half width at its widest (the character line), before the arch flares.
const wMax = curve([[-2.47, 0.925], [-2.40, 0.953], [-2.2, 0.962], [2.0, 0.962], [2.30, 0.948], [2.40, 0.915], [2.47, 0.83]]);
// How round the shoulder between top and side is: 0.12 = a straight greenhouse side, 0.45 = a round fender.
const round = curve([[-2.47, 0.42], [-1.8, 0.42], [-1.3, 0.26], [-0.98, 0.13], [0.16, 0.13], [0.6, 0.22], [0.88, 0.40], [2.47, 0.45]]);
// The bottom of the side away from the arches: front bumper, rocker, rising rear bumper.
export const yBase = curve([[-2.47, 0.20], [-2.30, 0.175], [-2.0, 0.085], [-1.79, 0.035], [1.79, 0.03], [2.0, 0.045], [2.47, 0.045]]);
// Inward tuck of the side by height (tumblehome above, rocker tuck below).
const tuck = curve([[0.0, 0.05], [0.04, 0.036], [0.12, 0.018], [0.30, 0.006], [0.52, 0.0], [0.64, 0.004], [0.76, 0.014], [0.96, 0.03], [1.3, 0.05]]);
const dTuck = (y: number) => (tuck(y + 0.005) - tuck(y - 0.005)) / 0.01;
// The top of the side window slides along the greenhouse side so the glass has slanted ends.
export const slide = curve([[-1.75, 0.5], [-1.35, T_BOT], [-0.75, T_TOP], [0.16, T_TOP], [0.40, 0.15], [0.60, 0.30], [0.75, 0.58], [0.85, T_BOT], [1.15, 0.5]]);

/** Where the bottom of the side is at z when it is inside an arch (or -1 when not). */
export function archTop(z: number): number {
  for (const az of [AXLE_Z, -AXLE_Z]) {
    const dz = z - az;
    if (Math.abs(dz) < ARCH_R) return AXLE_Y + Math.sqrt(ARCH_R * ARCH_R - dz * dz);
  }
  return -1;
}
export const inArch = (z: number) => archTop(z) >= 0;
export const yBottom = (z: number) => Math.max(yBase(z), archTop(z));

/** The fender bulges a little out around the arches. */
function flare(z: number, y: number): number {
  let f = 0;
  for (const az of [AXLE_Z, -AXLE_Z]) {
    const d = Math.hypot(z - az, y - AXLE_Y) - ARCH_R;
    if (d > -0.01) f = Math.max(f, 0.013 * Math.exp(-Math.max(d, 0) / 0.07));
  }
  return f;
}
/** x of the side skin at (z, y). */
export const sideX = (z: number, y: number) => wMax(z) + flare(z, y) - tuck(y);

// Knot counts of each part of the half section.
export const NA = 8, NB = 18, NC = 16, ND = 3;
const A_U = [0, 0.16, 0.32, 0.47, 0.61, 0.74, 0.87, 1.0];
/** Parameters along the greenhouse side: fixed knots, the sliding window top, then to the beltline. */
export function bKnots(z: number): number[] {
  const s = slide(z);
  const k: number[] = [0, 0.035, T_TOP * 0.55];
  for (let n = 0; n <= 5; n++) k.push(lerp(T_TOP, s, n / 5));          // indices 3..8 (8 = window top edge)
  for (let n = 1; n <= 7; n++) k.push(lerp(s, T_BOT, n / 7));          // 9..15 (15 = window bottom edge)
  k.push(0.975, 1.0);                                                   // 16, 17
  return k;
}
export const J_WIN_TOP = 8, J_WIN_BOT = 15;   // B-knot indices bounding the side glass

function bezier(p0: V2, p1: V2, p2: V2, p3: V2, t: number): V2 {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

/** The parts of a half section (x ≥ 0) at z, each as [x, y] points. `bottom` overrides yBottom. */
export function halfSection(z: number, bottom = yBottom(z), lip?: number) {
  const yt = yTop(z), xs = xTop(z), cr = crown(z);
  const A: V2[] = A_U.map((u) => [xs * u, yt - cr * u * u]);
  const yb = yBelt(z), xb = sideX(z, yb);
  const p0: V2 = [xs, yt - cr], p3: V2 = [xb, yb];
  const L = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]), k = round(z);
  const t0 = norm2([1, -2 * cr / xs]);
  const t3 = norm2([dTuck(yb), -1]);
  const p1: V2 = [p0[0] + t0[0] * L * k, p0[1] + t0[1] * L * k];
  const p2: V2 = [p3[0] - t3[0] * L * k, p3[1] - t3[1] * L * k];
  const B: V2[] = bKnots(z).map((t) => bezier(p0, p1, p2, p3, arcT(p0, p1, p2, p3, t)));
  const C: V2[] = [];
  for (let n = 0; n < NC; n++) {
    const y = lerp(yb, bottom, n / (NC - 1));
    C.push([sideX(z, y), y]);
  }
  const x0 = C[C.length - 1][0];
  const ret = lip ?? (inArch(z) ? 0.035 : x0 - 0.55);
  const D: V2[] = [[x0 - Math.min(0.012, ret * 0.3), bottom], [x0 - ret * 0.55, bottom], [x0 - ret, bottom]];
  return { A, B, C, D, yb, xb };
}

const norm2 = (v: V2): V2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

// Arc-length parameter on the Bezier, so knots are evenly spread along the curve.
function arcT(p0: V2, p1: V2, p2: V2, p3: V2, s: number): number {
  const N = 48;
  const acc = [0];
  let prev = p0;
  for (let k = 1; k <= N; k++) {
    const q = bezier(p0, p1, p2, p3, k / N);
    acc.push(acc[k - 1] + Math.hypot(q[0] - prev[0], q[1] - prev[1]));
    prev = q;
  }
  const want = s * acc[N];
  for (let k = 1; k <= N; k++) {
    if (acc[k] >= want) {
      const f = (want - acc[k - 1]) / Math.max(1e-9, acc[k] - acc[k - 1]);
      return (k - 1 + f) / N;
    }
  }
  return 1;
}

/** The whole section at z as 3D points, left bottom → over the top → right bottom. Also where each part starts. */
export function section(z: number, bottom?: number, lip?: number): { pts: V3[]; idx: { a0: number; b0: number; c0: number; d0: number } } {
  const h = halfSection(z, bottom, lip);
  // Right half from the top center outward: A, B (skip shared first), C (skip shared), D.
  const half: V2[] = [...h.A, ...h.B.slice(1), ...h.C.slice(1), ...h.D];
  const left = half.slice(1).reverse().map(([x, y]) => [-x, y, z] as V3);
  const right = half.map(([x, y]) => [x, y, z] as V3);
  const pts = [...left, ...right];
  const mid = left.length;              // index of the top center
  return { pts, idx: { a0: mid, b0: mid + NA - 1, c0: mid + NA - 1 + NB - 1, d0: mid + NA - 1 + NB - 1 + NC - 1 } };
}
export const HALF_COUNT = NA + (NB - 1) + (NC - 1) + ND;     // points in the right half including the center
export const SECTION_COUNT = 2 * HALF_COUNT - 1;
export const CENTER = HALF_COUNT - 1;                         // index of the top center in a section

/** Section index → which part it is in and the signed side: for masks. */
export function partOf(j: number): { part: "A" | "B" | "C" | "D"; k: number; side: number } {
  const off = j - CENTER, side = off >= 0 ? 1 : -1, a = Math.abs(off);
  if (a < NA - 1 || (a === NA - 1 && false)) return { part: "A", k: a, side };
  if (a < NA - 1 + NB - 1) return { part: "B", k: a - (NA - 1), side };
  if (a < NA - 1 + NB - 1 + NC - 1) return { part: "C", k: a - (NA - 1 + NB - 1), side };
  return { part: "D", k: a - (NA - 1 + NB - 1 + NC - 1), side };
}

/** z positions of the sections: fine everywhere, finer where the arches start, exact at window edges. */
export function stations(from: number, to: number, step = 0.012, extra: number[] = []): number[] {
  const zs = new Set<number>();
  const n = Math.ceil((to - from) / step);
  for (let k = 0; k <= n; k++) zs.add(+lerp(from, to, k / n).toFixed(5));
  for (const e of extra) if (e > from - 1e-9 && e < to + 1e-9) zs.add(+e.toFixed(5));
  // Near the ends of an arch the edge rises steeply: sample it closely.
  for (const az of [AXLE_Z, -AXLE_Z]) {
    for (const s of [-1, 1]) {
      for (const d of [0.0006, 0.002, 0.005, 0.01, 0.018, 0.03, 0.045, 0.065]) {
        const z = az + s * (ARCH_R - d);
        if (z > from && z < to) zs.add(+z.toFixed(5));
      }
    }
  }
  return [...zs].sort((a, b) => a - b).filter((z, k, all) => k === 0 || z - all[k - 1] > 2e-4);
}
export { smooth };

// The main grandstand of the Speedway: a stepped concrete bowl along the front straight and
// around turns 1 and 4, with aisles and vomitories, colored plastic seats in blocks, a press and
// suite level behind glass, a steel-framed roof, light towers, sponsor banners and flags (invented
// brands), finished ends with staircases, and a crowd of several thousand people on top.
//
//   const crowd = grandstands(track, { eyeAt: edit.eyeAt });     // Object3D[] for stage()
//
// All the structure is built as a few big custom meshes (one per material). Seats and people are
// instances (paint), in three levels of detail chosen from how near the camera ever comes.
import { paint, type Object3D, type Spot, type Track } from "scenewright/std";
import { Mesh3, add, mul, norm, rng, sub, type V3 } from "./mesh.ts";
import spectator, { CHEERING, SEATED, STANDING, spectatorCheering, spectatorStanding, type PersonOptions } from "./spectator.ts";
import { brandArt, concrete, roofMetal, suiteGlass } from "./shaders.ts";

export interface StandsOptions {
  /** Width in meters of a room left open in the control tower at the start/finish line (for a booth), 0 for none. */
  room?: number;
  /** The camera's position over time (`cameras(...).eyeAt`): people the camera never comes near are simpler. */
  eyeAt?: (t: number) => [number, number, number];
  /** Meters from the track's outside edge to the stand's front. Default 12. */
  out?: number;
  /** Meters along the track (may be negative: laps wrap) where the stand starts and ends. Defaults: 110 m before the front straight to 110 m after it (turns 4 and 1). */
  from?: number;
  to?: number;
  /** Where the start/finish line is along the track: the control tower stands there. Default: middle of the first straight. */
  startFinish?: number;
  /** Share of seats with a person, 0–1. Default 0.85. */
  density?: number;
  /** 0 leaves out the crowd (the stand and its seats only). */
  crowd?: boolean;
  /** Light brightness: 0 puts the light towers' and the roof's lamps out. Default 1. */
  lights?: number;
  /** "tinted" (default): dark reflective glass panels. "clear": real path-traced glass (slower, noisier). */
  glass?: "tinted" | "clear";
  /** Camera distance (m) within which people are fully detailed / mid detail. Defaults 40 / 120. */
  near?: number;
  mid?: number;
  seed?: number;
}

const DEG = 180 / Math.PI;

// ---- the cross-section, measured from the stand's front edge: a = meters back, y = meters up
const ROW_D = 0.85, A0 = 0.5, Y0 = 2.4, WALL_TOP = 3.3;
const LOW_N = 14, LOW_RISE = 0.38, UP_N = 16, UP_RISE = 0.45;
const AW = 1.7;                       // aisle width, m
const PITCH = 14.5;                   // bay length at the middle of the stand, m
const SEAT_W = 0.55;

interface Row { a: number; y: number; deck: 0 | 1 }
const rows: Row[] = [];
for (let k = 0; k < LOW_N; k++) rows.push({ a: A0 + k * ROW_D, y: Y0 + k * LOW_RISE, deck: 0 });
const A_LOW_END = A0 + LOW_N * ROW_D;                           // 12.4
const Y_CROSS = rows[LOW_N - 1].y + 0.56;                       // the cross aisle (diazoma)
const A_UP0 = A_LOW_END + 2.4;                                  // 14.8
const Y_UP0 = Y_CROSS + 2.2;                                    // tall wall with the vomitory mouths
for (let j = 0; j < UP_N; j++) rows.push({ a: A_UP0 + j * ROW_D, y: Y_UP0 + j * UP_RISE, deck: 1 });
const A_TOP_END = A_UP0 + UP_N * ROW_D;                         // 28.4
const Y_TOP = rows[rows.length - 1].y;                          // concourse level behind the last row
const A_SUITE = A_TOP_END + 2.5;                                // front of the suite level
const A_REAR = A_SUITE + 9.6;
const Y_KNEE = Y_TOP + 1.0, Y_GLASS = Y_KNEE + 3.0, Y_SUITE_TOP = Y_GLASS + 1.05;
// roof: pitched up toward the track
const A_TIP = A_LOW_END + 1.4, A_ROOF_BACK = A_REAR + 1.2;
const roofTop = (a: number) => 24.9 - (a - A_TIP) * 0.0895;
const TRUSS_D = 1.7;

const ang = (fx: number, fz: number) => Math.atan2(-fz, fx) * DEG;       // yaw that turns a box's X along (fx, fz)

export function grandstands(track: Track, options: StandsOptions = {}): Object3D[] {
  const out = options.out ?? 12;
  const W = track.width / 2;
  const sA = options.from ?? -110, sB = options.to ?? 370;
  const startFinish = options.startFinish ?? 130;
  const density = options.density ?? 0.85;
  const lights = options.lights ?? 1;
  const seed = options.seed ?? 11;
  const rand = rng(seed);

  // ---------------------------------------------------------------- frame along the track
  // The outside of a banked turn is the high side: the whole stand rides up with the track's outer edge
  // (ground contact stays at y = 0; everything from the first tread up is lifted).
  const C = (s: number) => { const p = track.at(s, 0); return { x: p.position[0], z: p.position[2], fx: p.forward[0], fz: p.forward[2], k: Math.max(0, p.curvature), lift: Math.max(0, track.at(s, -W).position[1] - 1.0) }; };
  const P = (s: number, a: number, y: number): V3 => { const c = C(s), d = W + out + a; return [c.x - c.fz * d, y + c.lift * Math.min(1, Math.max(0, y) / Y0), c.z + c.fx * d]; };
  const O = (s: number): V3 => { const c = C(s); return [-c.fz, 0, c.fx]; };
  const F = (s: number): V3 => { const c = C(s); return [c.fx, 0, c.fz]; };
  const fAt = (s: number, a: number) => 1 + C(s).k * (W + out + a);   // arc-length stretch outward

  // bay boundaries: aisles at radial lines about PITCH meters apart at mid-stand
  const makeBounds = (c: number) => { const b = [sA]; let s = sA; while (s < sB - 1e-6 && b.length < 200) { s += (c * PITCH) / fAt(s, 14); b.push(s); } return b; };
  let c0 = 1, B = makeBounds(c0);
  let nBays = B.length - 1;
  if (B[nBays] - sB > (B[nBays] - B[nBays - 1]) * 0.5) nBays--;
  for (let it = 0; it < 4; it++) { c0 *= (sB - sA) / (makeBounds(c0)[nBays] - sA); }
  B = makeBounds(c0).slice(0, nBays + 1);
  B[nBays] = sB;
  const bayMid = (i: number) => (B[i] + B[i + 1]) / 2;

  // ---------------------------------------------------------------- collectors
  const conc = new Mesh3(), steel = new Mesh3(), paintW = new Mesh3(), roof = new Mesh3(), glass = new Mesh3(), voids = new Mesh3(), lamps = new Mesh3(), warm = new Mesh3();
  const board = new Mesh3(), flags = new Mesh3(), glow = new Mesh3(), seatsG = new Mesh3();
  void seatsG;

  type Hint = "up" | "down" | "track" | "out";
  const hintVec = (h: Hint, s: number): V3 => (h === "up" ? [0, 1, 0] : h === "down" ? [0, -1, 0] : h === "out" ? O(s) : mul(O(s), -1));
  type UVF = (a: number, y: number, s: number) => [number, number];
  const uvAY = (flag: number, fromA: number): UVF => (a) => [flag, a - fromA];
  const uvRiser = (flag: number, y0: number): UVF => (_a, y) => [flag, y - y0];
  const uvWall = (flag: number): UVF => (_a, _y, s) => [flag, s * 1.0];

  /** A band swept along the track between s-values: a (across) and y from (a0,y0) to (a1,y1). */
  function sweep(m: Mesh3, s0: number, s1: number, a0: number, y0: number, a1: number, y1: number, hint: Hint, uv: UVF, step = 2.5): void {
    const f = fAt((s0 + s1) / 2, Math.max(a0, a1));
    const n = Math.max(1, Math.ceil(((s1 - s0) * f) / step));
    for (let i = 0; i < n; i++) {
      const sa = s0 + ((s1 - s0) * i) / n, sb = s0 + ((s1 - s0) * (i + 1)) / n;
      m.quad(P(sa, a0, y0), P(sb, a0, y0), P(sb, a1, y1), P(sa, a1, y1), hintVec(hint, (sa + sb) / 2), [uv(a0, y0, sa), uv(a0, y0, sb), uv(a1, y1, sb), uv(a1, y1, sa)]);
    }
  }
  /** Flat rectangle in the cross-section plane at s (an end face), looking along the track forward (+1) or backward (-1). */
  function cap(m: Mesh3, s: number, a0: number, a1: number, y0: number, y1: number, dir: 1 | -1, flag = 4): void {
    m.quad(P(s, a0, y0), P(s, a1, y0), P(s, a1, y1), P(s, a0, y1), mul(F(s), dir), [[flag, a0], [flag, a1], [flag, a1], [flag, a0]]);
  }
  /** Box standing in the cross-section: s0..s1 (meters at a), a0..a1, y0..y1 — a hex of mapped corners. */
  function block(m: Mesh3, s0: number, s1: number, a0: number, a1: number, y0: number, y1: number): void {
    m.hex([P(s0, a0, y0), P(s1, a0, y0), P(s1, a1, y0), P(s0, a1, y0), P(s0, a0, y1), P(s1, a0, y1), P(s1, a1, y1), P(s0, a1, y1)]);
  }
  /** A bar between two (s, a, y) points. */
  const bar = (m: Mesh3, p0: [number, number, number], p1: [number, number, number], w: number, h = w) => m.beam(P(p0[0], p0[1], p0[2]), P(p1[0], p1[1], p1[2]), w, h);
  const metersToS = (m: number, s: number, a: number) => m / fAt(s, a);

  // ---------------------------------------------------------------- concrete bowl
  // front wall (facade), its top and inner face
  sweep(conc, sA, sB, 0, 0, 0, WALL_TOP, "track", uvWall(4));
  sweep(conc, sA, sB, 0, WALL_TOP, A0, WALL_TOP, "up", uvAY(0, 0));
  sweep(conc, sA, sB, A0, Y0, A0, WALL_TOP, "out", uvWall(4));

  const lastRow = rows.length - 1;
  rows.forEach((r, k) => {
    const prevY = k === 0 ? Y0 : rows[k - 1].y;
    let riserFrom = prevY;
    if (k === LOW_N) riserFrom = Y_UP0 - 2.2;     // (cross-aisle floor, drawn below)
    if (k > 0 && k !== LOW_N) sweep(conc, sA, sB, r.a, prevY, r.a, r.y, "track", uvRiser(2, prevY), 2.5);
    void riserFrom;
    const aEnd = k === lastRow ? A_SUITE : r.a + ROW_D;
    // tread: aisle strips and seat-block strips
    for (let i = 0; i <= nBays; i++) {
      const bi = B[i], aLo = i === 0 ? 0 : AW / 2, aHi = i === 0 ? AW : i === nBays ? 0 : AW / 2;
      const fa = fAt(bi, r.a + 0.4);
      const aisleFrom = i === nBays ? bi - AW / fa : bi - aLo / fa, aisleTo = i === 0 ? bi + AW / fa : i === nBays ? bi : bi + aHi / fa;
      sweep(conc, aisleFrom, aisleTo, r.a, r.y, aEnd, r.y, "up", uvAY(1, r.a), 2.5);
      if (i < nBays) {
        const bn = B[i + 1];
        const blockFrom = bi + (i === 0 ? AW : AW / 2) / fa, blockTo = bn - (i + 1 === nBays ? AW : AW / 2) / fa;
        if (k === lastRow) { sweep(conc, blockFrom, blockTo, r.a, r.y, r.a + ROW_D, r.y, "up", uvAY(0, r.a), 2.5); sweep(conc, blockFrom, blockTo, r.a + ROW_D, r.y, aEnd, r.y, "up", uvAY(1, r.a), 2.5); }
        else sweep(conc, blockFrom, blockTo, r.a, r.y, aEnd, r.y, "up", uvAY(0, r.a), 2.5);
      }
    }
  });
  // cross aisle
  sweep(conc, sA, sB, A_LOW_END, rows[LOW_N - 1].y, A_LOW_END, Y_CROSS, "track", uvRiser(2, rows[LOW_N - 1].y));
  sweep(conc, sA, sB, A_LOW_END, Y_CROSS, A_UP0, Y_CROSS, "up", uvAY(1, A_LOW_END));
  sweep(conc, sA, sB, A_UP0, Y_CROSS, A_UP0, Y_UP0, "track", uvWall(4));
  // rear wall of the whole building and the suite block's faces
  sweep(conc, sA, sB, A_REAR, 0, A_REAR, Y_SUITE_TOP + 0.3, "out", uvWall(5));
  sweep(conc, sA, sB, A_SUITE, Y_TOP, A_SUITE, Y_KNEE, "track", uvWall(4));
  sweep(conc, sA, sB, A_SUITE - 0.6, Y_GLASS, A_SUITE - 0.6, Y_SUITE_TOP + 0.3, "track", uvWall(4));
  sweep(conc, sA, sB, A_SUITE - 0.6, Y_GLASS, A_SUITE, Y_GLASS, "down", uvAY(0, 0));
  sweep(conc, sA, sB, A_SUITE - 0.6, Y_SUITE_TOP + 0.3, A_REAR, Y_SUITE_TOP + 0.3, "up", uvAY(0, 0));
  // end caps: stepped silhouettes, then the suite block
  for (const [s, dir] of [[sA, -1], [sB, 1]] as [number, 1 | -1][]) {
    cap(conc, s, 0, A0, 0, WALL_TOP, dir);
    rows.forEach((r, k) => cap(conc, s, r.a, k === lastRow ? A_SUITE : r.a + ROW_D, 0, r.y, dir));
    cap(conc, s, A_LOW_END, A_UP0, 0, Y_CROSS, dir);
    cap(conc, s, A_SUITE, A_SUITE + 0.01, 0, 0.01, dir);
    cap(conc, s, A_SUITE - 0.6, A_REAR, 0, Y_SUITE_TOP + 0.3, dir);
    // a kerb coping along the stepped end (a low wall that finishes the edge)
    rows.forEach((r, k) => {
      const a1 = k === lastRow ? A_SUITE : r.a + ROW_D;
      const sOff = metersToS(0.25, s, r.a) * -dir;
      const sIn = s + sOff;
      conc.hex([P(s, r.a, r.y), P(sIn, r.a, r.y), P(sIn, a1, r.y), P(s, a1, r.y), P(s, r.a, r.y + 0.9), P(sIn, r.a, r.y + 0.9), P(sIn, a1, r.y + 0.9), P(s, a1, r.y + 0.9)]);
    });
  }

  // vomitories: dark mouths in the tall wall at the cross aisle, and service doors in the facade
  for (let i = 1; i < nBays; i++) {
    const s = B[i], half = metersToS(1.15, s, A_UP0);
    voids.quad(P(s - half, A_UP0 - 0.03, Y_CROSS), P(s + half, A_UP0 - 0.03, Y_CROSS), P(s + half, A_UP0 - 0.03, Y_CROSS + 2.0), P(s - half, A_UP0 - 0.03, Y_CROSS + 2.0), mul(O(s), -1));
    // portal frame
    block(paintW, s - half - metersToS(0.25, s, A_UP0), s - half, A_UP0 - 0.14, A_UP0, Y_CROSS, Y_CROSS + 2.2);
    block(paintW, s + half, s + half + metersToS(0.25, s, A_UP0), A_UP0 - 0.14, A_UP0, Y_CROSS, Y_CROSS + 2.2);
    block(paintW, s - half - metersToS(0.25, s, A_UP0), s + half + metersToS(0.25, s, A_UP0), A_UP0 - 0.14, A_UP0, Y_CROSS + 2.0, Y_CROSS + 2.2);
    if (i % 2 === 0) {
      const h2 = metersToS(1.3, s, 0);
      voids.quad(P(s - h2, -0.04, 0), P(s + h2, -0.04, 0), P(s + h2, -0.04, 2.3), P(s - h2, -0.04, 2.3), mul(O(s), -1));
      block(paintW, s - h2 - metersToS(0.2, s, 0), s + h2 + metersToS(0.2, s, 0), -0.1, 0, 2.3, 2.5);
    }
  }

  // ---------------------------------------------------------------- front: sponsor boards and rails
  const addBanners = (m: Mesh3, a: number, y0: number, y1: number, panelM: number, hint: Hint = "track", uvOff = 0) => {
    // panels of about panelM meters along the stand at that row
    const pS = metersToS(panelM, bayMid(Math.floor(nBays / 2)), a);
    const n = Math.max(1, Math.round((sB - sA) / pS));
    for (let p = 0; p < n; p++) {
      const s0 = sA + ((sB - sA) * p) / n, s1 = sA + ((sB - sA) * (p + 1)) / n;
      const id = (p * 3 + uvOff + (p % 5 === 2 ? 1 : 0)) % 8;
      const f = fAt((s0 + s1) / 2, a), parts = Math.max(1, Math.ceil(((s1 - s0) * f) / 2.5));
      for (let q = 0; q < parts; q++) {
        const sa = s0 + ((s1 - s0) * q) / parts, sb = s0 + ((s1 - s0) * (q + 1)) / parts;
        m.quad(P(sa, a, y0), P(sb, a, y0), P(sb, a, y1), P(sa, a, y1), hintVec(hint, (sa + sb) / 2), [[id + q / parts, 0], [id + (q + 1) / parts, 0], [id + (q + 1) / parts, 1], [id + q / parts, 1]]);
      }
    }
  };
  addBanners(board, -0.05, 0.55, 1.95, 7.0, "track", 0);                       // ad boards on the facade
  addBanners(board, A_SUITE, Y_TOP + 0.05, Y_KNEE - 0.05, 8.0, "track", 3);     // band under the suite glass
  // facade: pilasters at each aisle, a plinth line
  for (let i = 0; i <= nBays; i++) {
    const s = B[i], h = metersToS(0.35, s, 0);
    block(conc, s - h, s + h, -0.2, 0, 0, WALL_TOP + 0.3);
  }
  // front railing along the wall top: posts every ~2.4 m and a top rail
  const railLine = (a: number, y: number, hgt: number, s0 = sA, s1 = sB) => {
    const f = fAt((s0 + s1) / 2, a), n = Math.max(2, Math.ceil(((s1 - s0) * f) / 2.4));
    for (let i = 0; i <= n; i++) { const s = s0 + ((s1 - s0) * i) / n; block(steel, s - 0.004, s + 0.004, a - 0.02, a + 0.02, y, y + hgt); }
    for (let i = 0; i < n; i++) { const sa = s0 + ((s1 - s0) * i) / n, sb = s0 + ((s1 - s0) * (i + 1)) / n; bar(steel, [sa, a, y + hgt], [sb, a, y + hgt], 0.06); bar(steel, [sa, a, y + hgt * 0.5], [sb, a, y + hgt * 0.5], 0.035); }
  };
  railLine(0.25, WALL_TOP, 1.1);
  railLine(A_LOW_END + 0.1, Y_CROSS, 1.1);
  railLine(A_UP0 - 0.3, Y_CROSS, 1.1);
  railLine(A_SUITE - 0.5, Y_TOP, 1.0);

  // handrails down the middle of every aisle (parallel to the pitch line), with posts
  for (let i = 0; i <= nBays; i++) {
    const s = i === 0 ? B[0] + metersToS(AW * 0.9, B[0], 6) : i === nBays ? B[nBays] - metersToS(AW * 0.9, B[nBays], 6) : B[i];
    const s0 = s, aa = rows[0].a + 0.3, ab = rows[LOW_N - 1].a + 0.4, au = rows[LOW_N].a + 0.3, ae = rows[lastRow].a + 0.4;
    bar(steel, [s0, aa, rows[0].y + 1.0], [s0, ab, rows[LOW_N - 1].y + 1.0], 0.055);
    bar(steel, [s0, au, rows[LOW_N].y + 1.0], [s0, ae, rows[lastRow].y + 1.0], 0.055);
    for (let k = 0; k < LOW_N; k += 3) bar(steel, [s0, rows[k].a + 0.3, rows[k].y], [s0, rows[k].a + 0.3, rows[k].y + 1.0], 0.05);
    for (let k = LOW_N; k < rows.length; k += 3) bar(steel, [s0, rows[k].a + 0.3, rows[k].y], [s0, rows[k].a + 0.3, rows[k].y + 1.0], 0.05);
  }

  // ---------------------------------------------------------------- suite / press level
  // glass wall (tinted panes between mullions) and a lit, dark interior behind
  const glassShapeAt = (s0: number, s1: number) => sweep(glass, s0, s1, A_SUITE + 0.1, Y_KNEE, A_SUITE + 0.1, Y_GLASS, "track", (_a, y, s) => [s, y], 2.4);
  glassShapeAt(sA, sB);
  voids.quad(P(sA, A_SUITE + 1.4, Y_KNEE), P(sB, A_SUITE + 1.4, Y_KNEE), P(sB, A_SUITE + 1.4, Y_GLASS), P(sA, A_SUITE + 1.4, Y_GLASS), mul(O(bayMid(0)), -1));
  for (let i = 0; i < nBays; i++) {
    const s0 = B[i], s1 = B[i + 1], f = fAt(bayMid(i), A_SUITE), m = Math.max(2, Math.round(((s1 - s0) * f) / 2.4));
    for (let q = 0; q <= m; q++) { const s = s0 + ((s1 - s0) * q) / m; block(steel, s - metersToS(0.06, s, A_SUITE), s + metersToS(0.06, s, A_SUITE), A_SUITE - 0.05, A_SUITE + 0.16, Y_KNEE, Y_GLASS); }
  }
  // transoms
  sweep(steel, sA, sB, A_SUITE - 0.05, Y_KNEE + 1.4, A_SUITE + 0.16, Y_KNEE + 1.4, "up", uvAY(0, 0));
  bar(steel, [sA, A_SUITE + 0.05, Y_KNEE + 1.45], [sB, A_SUITE + 0.05, Y_KNEE + 1.45], 0.01);
  // suite balconies/boxes: ceiling light strips behind the glass
  for (let i = 0; i < nBays; i++) {
    const s0 = B[i] + metersToS(0.5, B[i], A_SUITE), s1 = B[i + 1] - metersToS(0.5, B[i], A_SUITE);
    warm.quad(P(s0, A_SUITE + 1.6, Y_GLASS - 0.1), P(s1, A_SUITE + 1.6, Y_GLASS - 0.1), P(s1, A_SUITE + 2.4, Y_GLASS - 0.1), P(s0, A_SUITE + 2.4, Y_GLASS - 0.1), [0, -1, 0]);
  }
  // rear: windows in two bands and pilasters
  const winRows: [number, number][] = [[3.2, 5.6], [9.2, 11.6], [Y_TOP + 1.0, Y_GLASS]];
  for (let i = 0; i < nBays; i++) {
    const s0 = B[i] + metersToS(1.4, B[i], A_REAR), s1 = B[i + 1] - metersToS(1.4, B[i], A_REAR);
    for (const [y0, y1] of winRows) glass.quad(P(s0, A_REAR + 0.03, y0), P(s1, A_REAR + 0.03, y0), P(s1, A_REAR + 0.03, y1), P(s0, A_REAR + 0.03, y1), O(bayMid(i)), [[s0, y0], [s1, y0], [s1, y1], [s0, y1]]);
    const sp = B[i], h = metersToS(0.45, sp, A_REAR);
    block(conc, sp - h, sp + h, A_REAR, A_REAR + 0.5, 0, Y_SUITE_TOP + 0.3);
    const sm = bayMid(i), dh = metersToS(1.3, sm, A_REAR);
    voids.quad(P(sm - dh, A_REAR + 0.04, 0), P(sm + dh, A_REAR + 0.04, 0), P(sm + dh, A_REAR + 0.04, 2.7), P(sm - dh, A_REAR + 0.04, 2.7), O(sm));
    block(paintW, sm - dh - metersToS(0.15, sm, A_REAR), sm + dh + metersToS(0.15, sm, A_REAR), A_REAR, A_REAR + 1.4, 2.7, 2.9);
  }

  // ---------------------------------------------------------------- roof: columns, trusses, deck
  const colA = A_TIP - 0.5;
  for (let i = 0; i <= nBays; i++) {
    const s = B[i], h = metersToS(0.3, s, colA), top = roofTop(colA) - TRUSS_D;
    block(paintW, s - h, s + h, colA - 0.22, colA + 0.22, Y_CROSS, top);
    block(conc, s - h * 1.8, s + h * 1.8, colA - 0.45, colA + 0.45, Y_CROSS, Y_CROSS + 0.5);   // footing
    // truss: top and bottom chords, zigzag webs
    const a1 = A_ROOF_BACK, aT = A_TIP - 0.3;
    bar(steel, [s, aT, roofTop(aT) - 0.15], [s, a1, roofTop(a1) - 0.15], 0.2, 0.22);
    bar(steel, [s, aT, roofTop(aT) - TRUSS_D], [s, a1, roofTop(a1) - TRUSS_D], 0.18, 0.2);
    const nW = 12;
    for (let q = 0; q < nW; q++) {
      const u0 = aT + ((a1 - aT) * q) / nW, u1 = aT + ((a1 - aT) * (q + 1)) / nW;
      const up = q % 2 === 0;
      bar(steel, [s, u0, roofTop(u0) - (up ? TRUSS_D : 0.15)], [s, u1, roofTop(u1) - (up ? 0.15 : TRUSS_D)], 0.1, 0.12);
    }
    // a raked strut from the column foot's line down to the roof's back (tie)
    if (i % 3 === 1) {
      const sn = B[Math.min(nBays, i + 1)];
      if (sn !== s) { bar(steel, [s, colA, Y_CROSS + 0.8], [sn, colA, roofTop(colA) - TRUSS_D - 0.4], 0.12); bar(steel, [sn, colA, Y_CROSS + 0.8], [s, colA, roofTop(colA) - TRUSS_D - 0.4], 0.12); }
    }
  }
  // purlins along the track under the deck, and the deck itself (top + underside) in strips
  for (const a of [A_TIP + 0.5, 20, 26, 32, 38, A_ROOF_BACK - 0.5]) bar(steel, [sA, a, roofTop(a) - 0.2], [sB, a, roofTop(a) - 0.2], 0.12, 0.14);
  const strips = [A_TIP - 0.3, 18, 24, 30, 36, A_ROOF_BACK];
  for (let q = 0; q < strips.length - 1; q++) {
    sweep(roof, sA, sB, strips[q], roofTop(strips[q]), strips[q + 1], roofTop(strips[q + 1]), "up", (a, _y, s) => [s, a]);
    sweep(steel, sA, sB, strips[q], roofTop(strips[q]) - 0.3, strips[q + 1], roofTop(strips[q + 1]) - 0.3, "down", uvAY(0, 0));
  }
  // fascia at the tip carries a long sponsor banner; a white gutter line along it
  addBanners(board, A_TIP - 0.3, roofTop(A_TIP - 0.3) - 1.15, roofTop(A_TIP - 0.3) + 0.15, 10.0, "track", 5);
  sweep(paintW, sA, sB, A_TIP - 0.3, roofTop(A_TIP - 0.3) - 1.15, A_TIP - 0.3, roofTop(A_TIP - 0.3) - 1.17, "down", uvAY(0, 0));
  sweep(paintW, sA, sB, A_ROOF_BACK, roofTop(A_ROOF_BACK) - 0.3, A_ROOF_BACK, roofTop(A_ROOF_BACK) + 0.25, "out", uvWall(5));
  for (const [s, dir] of [[sA, -1], [sB, 1]] as [number, 1 | -1][]) {
    // roof ends: a closed fascia
    const quad = (a0: number, y0: number, a1: number, y1: number, a2: number, y2: number, a3: number, y3: number) => paintW.quad(P(s, a0, y0), P(s, a1, y1), P(s, a2, y2), P(s, a3, y3), mul(F(s), dir));
    quad(A_TIP - 0.3, roofTop(A_TIP - 0.3) - 1.15, A_ROOF_BACK, roofTop(A_ROOF_BACK) - 0.3, A_ROOF_BACK, roofTop(A_ROOF_BACK) + 0.25, A_TIP - 0.3, roofTop(A_TIP - 0.3) + 0.15);
  }
  // lamps under the roof
  if (lights > 0) {
    for (const a of [22, 30, 36]) {
      for (let i = 0; i < nBays; i++) {
        const s = bayMid(i), h = metersToS(1.6, s, a);
        lamps.hex([P(s - h, a - 0.1, roofTop(a) - 0.52), P(s + h, a - 0.1, roofTop(a) - 0.52), P(s + h, a + 0.1, roofTop(a) - 0.52), P(s - h, a + 0.1, roofTop(a) - 0.52), P(s - h, a - 0.1, roofTop(a) - 0.36), P(s + h, a - 0.1, roofTop(a) - 0.36), P(s + h, a + 0.1, roofTop(a) - 0.36), P(s - h, a + 0.1, roofTop(a) - 0.36)]);
      }
    }
  }

  // ---------------------------------------------------------------- control tower on the roof at the start/finish line
  {
    const s0 = startFinish - 16, s1 = startFinish + 16;
    const a0 = A_SUITE + 0.5, a1 = A_REAR + 0.6, y0 = roofTop(a0) + 0.1, y1 = y0 + 6.6;
    // (The front wall has an opening behind the glass where a room is built in: `room`.)
    const gap = options.room ? options.room / 2 : 0;
    if (gap > 0) {
      sweep(conc, s0, startFinish - gap, a0, y0, a0, y1, "track", uvWall(4));
      sweep(conc, startFinish + gap, s1, a0, y0, a0, y1, "track", uvWall(4));
      sweep(conc, startFinish - gap, startFinish + gap, a0, y0, a0, y0 + 1.1, "track", uvWall(4));
      sweep(conc, startFinish - gap, startFinish + gap, a0, y1 - 1.0, a0, y1, "track", uvWall(4));
    } else {
      sweep(conc, s0, s1, a0, y0, a0, y1, "track", uvWall(4));
    }
    sweep(conc, s0, s1, a1, y0, a1, y1, "out", uvWall(5));
    sweep(conc, s0, s1, a0 - 0.7, y1, a1 + 0.3, y1, "up", uvAY(0, 0));
    sweep(conc, s0, s1, a0 - 0.7, y1 - 0.9, a1 + 0.3, y1 - 0.9, "down", uvAY(0, 0));
    sweep(conc, s0, s1, a0 - 0.7, y1 - 0.9, a0 - 0.7, y1, "track", uvWall(4));
    for (const [s, dir] of [[s0, -1], [s1, 1]] as [number, 1 | -1][]) cap(conc, s, a0, a1, y0, y1, dir);
    // big glass band + framing
    sweep(glass, s0 + 1.0, s1 - 1.0, a0 - 0.05, y0 + 1.1, a0 - 0.05, y1 - 1.0, "track", (_a, y, s) => [s, y], 2.4);
    for (let q = 0; q <= 10; q++) { const s = s0 + 1.0 + ((s1 - s0 - 2) * q) / 10; block(steel, s - 0.05, s + 0.05, a0 - 0.2, a0 - 0.02, y0 + 1.0, y1 - 0.95); }
    // (The dark interior stops either side of the room.)
    for (const [sa, sb] of gap > 0 ? [[s0 + 1, startFinish - gap], [startFinish + gap, s1 - 1]] : [[s0 + 1, s1 - 1]]) {
      voids.quad(P(sa, a0 + 1.5, y0 + 1.1), P(sb, a0 + 1.5, y0 + 1.1), P(sb, a0 + 1.5, y1 - 1.0), P(sa, a0 + 1.5, y1 - 1.0), mul(O(startFinish), -1));
    }
    // balcony in front of the glass
    sweep(conc, s0 + 0.5, s1 - 0.5, a0 - 1.4, y0 + 0.05, a0, y0 + 0.05, "up", uvAY(0, 0));
    sweep(steel, s0 + 0.5, s1 - 0.5, a0 - 1.4, y0 + 0.05, a0 - 1.4, y0 + 1.1, "track", uvAY(0, 0));
    for (let q = 0; q < 6; q++) {
      const sa = s0 + 1.2 + ((s1 - s0 - 2.4) * q) / 6, sb = s0 + 1.2 + ((s1 - s0 - 2.4) * (q + 0.8)) / 6;
      glass.quad(P(sa, a1 + 0.03, y0 + 1.4), P(sb, a1 + 0.03, y0 + 1.4), P(sb, a1 + 0.03, y1 - 1.4), P(sa, a1 + 0.03, y1 - 1.4), O(startFinish), [[sa, y0], [sb, y0], [sb, y1], [sa, y1]]);
    }
    for (let q = 0; q < 5; q++) block(steel, s0 + 4 + q * 5.5, s0 + 6.8 + q * 5.5, a1 - 3.5, a1 - 1.5, y1, y1 + 1.0);   // rooftop plant
    // mast and antennas
    const sm = startFinish;
    bar(steel, [sm, (a0 + a1) / 2, y1], [sm, (a0 + a1) / 2, y1 + 9], 0.16);
    bar(steel, [sm - 3, (a0 + a1) / 2, y1], [sm - 3, (a0 + a1) / 2, y1 + 4.5], 0.08);
    bar(steel, [sm + 4, (a0 + a1) / 2, y1], [sm + 4, (a0 + a1) / 2, y1 + 6], 0.08);
    // checkered-flag banner over the tower front
    const idx = 6;
    flags.quad(P(s0 + 3, a0 - 0.08, y1 - 0.85), P(s1 - 3, a0 - 0.08, y1 - 0.85), P(s1 - 3, a0 - 0.08, y1 - 0.05), P(s0 + 3, a0 - 0.08, y1 - 0.05), mul(O(sm), -1), [[idx, 0], [idx + 0.99, 0], [idx + 0.99, 1], [idx, 1]]);
  }

  // ---------------------------------------------------------------- flags on poles along the roof edge
  {
    const step = Math.max(1, Math.floor(nBays / 22));
    let n = 0;
    for (let i = 0; i <= nBays; i += step) {
      const s = B[i] + (i === nBays ? -metersToS(0.8, B[i], A_TIP) : i === 0 ? metersToS(0.8, B[i], A_TIP) : 0);
      const a = A_TIP + 0.4, yb = roofTop(a);
      bar(steel, [s, a, yb - 0.4], [s, a, yb + 9.0], 0.12);
      steel.ellipsoid(P(s, a, yb + 9.15), [0.1, 0.1, 0.1], 6, 4);
      // flag flying along the track (direction of travel), in 10 slices with a wave
      const col = n++ % 8, Fv = F(s), Ov = O(s), base = P(s, a, yb + 8.8);
      const L = 3.6, Hh = 2.1, seg = 10, ph = rand() * 6;
      const pt = (u: number, v: number): V3 => add(add(add(base, mul(Fv, u * L)), [0, -v * Hh, 0]), mul(Ov, Math.sin(u * 5.2 + ph) * 0.28 * u + 0.05 * Math.sin(v * 3 + ph)));
      for (let q = 0; q < seg; q++) {
        const u0 = q / seg, u1 = (q + 1) / seg;
        const uvs: [[number, number], [number, number], [number, number], [number, number]] = [[col + u0 * 0.99, 1], [col + u1 * 0.99, 1], [col + u1 * 0.99, 0], [col + u0 * 0.99, 0]];
        const hh = mul(Ov, 1);
        flags.quad(pt(u0, 0), pt(u1, 0), pt(u1, 1), pt(u0, 1), hh, uvs);
        flags.quad(pt(u0, 0), pt(u1, 0), pt(u1, 1), pt(u0, 1), mul(hh, -1), uvs);
      }
    }
  }

  // ---------------------------------------------------------------- finished ends: ribs, sponsor board, stairs up the slope, a zigzag stair on the rear wall
  const profY = (a: number): number => {
    if (a < A0) return WALL_TOP;
    for (let k = rows.length - 1; k >= 0; k--) if (a >= rows[k].a) return a < A_LOW_END || a >= A_UP0 ? (k === rows.length - 1 && a >= A_SUITE - 0.6 ? Y_SUITE_TOP + 0.3 : rows[k].y) : Y_CROSS;
    return WALL_TOP;
  };
  const sAt = (s: number, dir: number, m: number, a: number) => s + dir * metersToS(m, s, a);
  const stairFlight = (s: number, dir: number, off: number, wM: number, a0: number, y0: number, a1: number, y1: number, run = 0.32): void => {
    const steps = Math.max(4, Math.round(Math.hypot(a1 - a0, 0) / run));
    for (let t = 0; t < steps; t++) {
      const aa0 = a0 + ((a1 - a0) * t) / steps, aa1 = a0 + ((a1 - a0) * (t + 1)) / steps, yt = y0 + ((y1 - y0) * (t + 1)) / steps;
      const sl = sAt(s, dir, off, aa0), sr = sAt(s, dir, off + wM, aa0);
      block(conc, Math.min(sl, sr), Math.max(sl, sr), Math.min(aa0, aa1), Math.max(aa0, aa1), yt - 0.14, yt);
    }
    for (const side of [off, off + wM]) {
      const sl0 = sAt(s, dir, side, a0), sl1 = sAt(s, dir, side, a1);
      bar(steel, [sl0, a0, y0 - 0.1], [sl1, a1, y1 - 0.1], 0.07, 0.32);
      bar(steel, [sl0, a0, y0 + 1.0], [sl1, a1, y1 + 1.0], 0.05);
      bar(steel, [sl0, a0, y0 + 0.5], [sl1, a1, y1 + 0.5], 0.03);
      const nP = Math.max(2, Math.round(Math.abs(a1 - a0) / 1.6));
      for (let q = 0; q <= nP; q++) {
        const aa = a0 + ((a1 - a0) * q) / nP, yy = y0 + ((y1 - y0) * q) / nP, ss = sAt(s, dir, side, aa);
        bar(steel, [ss, aa, yy], [ss, aa, yy + 1.0], 0.04);
      }
    }
    // support posts under the flight every ~5 m
    const nS = Math.max(2, Math.round(Math.abs(a1 - a0) / 5));
    for (let q = 0; q <= nS; q++) {
      const aa = a0 + ((a1 - a0) * q) / nS, yy = y0 + ((y1 - y0) * q) / nS, ss = sAt(s, dir, off + wM / 2, aa);
      if (yy > 0.6) { block(steel, ss - metersToS(0.12, ss, aa), ss + metersToS(0.12, ss, aa), aa - 0.12, aa + 0.12, 0, yy - 0.3); if (yy > 4) bar(steel, [sAt(s, dir, off, aa), aa, yy - 2.2], [sAt(s, dir, off + wM, aa), aa, yy - 0.3], 0.08); }
    }
  };
  const slab = (s: number, dir: number, off: number, wM: number, a0: number, a1: number, y: number): void => {
    const sl = sAt(s, dir, off, (a0 + a1) / 2), sr = sAt(s, dir, off + wM, (a0 + a1) / 2);
    block(conc, Math.min(sl, sr), Math.max(sl, sr), a0, a1, y - 0.22, y);
    for (const sx of [sl, sr]) { bar(steel, [sx, a0, y + 1.0], [sx, a1, y + 1.0], 0.05); bar(steel, [sx, a0, y + 0.5], [sx, a1, y + 0.5], 0.03); }
  };
  for (const [s, dir] of [[sA, -1], [sB, 1]] as [number, 1 | -1][]) {
    // vertical ribs on the end face (follow the stepped silhouette) and a protruding coping line
    for (let a = 2.0; a < A_REAR - 0.5; a += 3.4) {
      const sx0 = s, sx1 = sAt(s, dir, 0.32, a);
      block(conc, Math.min(sx0, sx1), Math.max(sx0, sx1), a - 0.25, a + 0.25, 0, profY(a) + (a > A_SUITE ? 0 : 0.3));
    }
    // sponsor board across the face, below the seating profile
    const bs = sAt(s, dir, 0.04, 6);
    board.quad(P(bs, 2.5, 0.55), P(bs, 10.5, 0.55), P(bs, 10.5, 2.15), P(bs, 2.5, 2.15), mul(F(s), dir), [[(dir > 0 ? 2 : 6) + 0.0, 0], [(dir > 0 ? 2 : 6) + 0.99, 0], [(dir > 0 ? 2 : 6) + 0.99, 1], [(dir > 0 ? 2 : 6) + 0.0, 1]]);
    // stairs up the slope outside the end wall: two flights and landings
    const off = 0.6, wM = 1.9;
    stairFlight(s, dir, off, wM, -1.0, 0.0, A_LOW_END + 0.2, Y_CROSS);
    slab(s, dir, off, wM, A_LOW_END + 0.2, A_UP0 + 1.4, Y_CROSS);
    stairFlight(s, dir, off, wM, A_UP0 + 1.4, Y_CROSS, A_TOP_END + 0.8, Y_TOP);
    slab(s, dir, off, wM, A_TOP_END + 0.8, A_SUITE + 1.2, Y_TOP);
    // a tie from the landing into the stand's end wall so the stair reads as attached
    for (const [ya, aa] of [[Y_CROSS, A_UP0 + 0.4], [Y_TOP, A_SUITE + 0.4]] as [number, number][]) {
      block(conc, s, sAt(s, dir, off, aa), aa - 0.3, aa + 0.3, ya - 0.3, ya);
    }
    // zigzag fire stair on the rear wall, starting at the end
    const rise = Y_TOP / 4, a0 = A_REAR + 0.5, a1 = A_REAR + 2.2, runM = 7.0;
    const inward = -dir as 1 | -1;
    let sc = sAt(s, inward, 1.0, A_REAR + 1.3);
    for (let fl = 0; fl < 4; fl++) {
      const goIn = fl % 2 === 0;
      const sFrom = goIn ? sc : sAt(sc, inward, runM, A_REAR + 1.3), sTo = goIn ? sAt(sc, inward, runM, A_REAR + 1.3) : sc;
      const nSt = 23;
      for (let t = 0; t < nSt; t++) {
        const u0 = t / nSt, u1 = (t + 1) / nSt;
        const sa = sFrom + (sTo - sFrom) * u0, sb = sFrom + (sTo - sFrom) * u1, yt = fl * rise + rise * u1;
        block(conc, Math.min(sa, sb), Math.max(sa, sb), a0, a1, yt - 0.14, yt);
      }
      bar(steel, [sFrom, a1 + 0.02, fl * rise + 1.0], [sTo, a1 + 0.02, (fl + 1) * rise + 1.0], 0.05);
      bar(steel, [sFrom, a1 + 0.02, fl * rise + 0.5], [sTo, a1 + 0.02, (fl + 1) * rise + 0.5], 0.03);
      bar(steel, [sFrom, a1 - 0.1, fl * rise - 0.1], [sTo, a1 - 0.1, (fl + 1) * rise - 0.1], 0.07, 0.32);
      // landing at the end of the flight
      const sl0 = sTo, sl1 = sAt(sTo, goIn ? inward : -inward, 1.9, A_REAR + 1.3);
      block(conc, Math.min(sl0, sl1), Math.max(sl0, sl1), a0, a1, (fl + 1) * rise - 0.22, (fl + 1) * rise);
      bar(steel, [sl0, a1 + 0.02, (fl + 1) * rise + 1.0], [sl1, a1 + 0.02, (fl + 1) * rise + 1.0], 0.05);
      const sp = (sl0 + sl1) / 2;
      block(steel, sp - 0.15, sp + 0.15, a1 - 0.3, a1, 0, (fl + 1) * rise - 0.22);
      sc = sl1;
    }
  }

  // ---------------------------------------------------------------- light towers behind the stand
  const lightTowers = [sA + 6, sA + (sB - sA) * 0.34, sA + (sB - sA) * 0.68, sB - 6];
  for (const s of lightTowers) {
    const aT = A_REAR + 9, Fv = F(s), Ov = O(s), yaw = ang(Fv[0], Fv[2]);
    const base = P(s, aT, 0), Hm = 39;
    const corner = (u: number, w: number, y: number, half: number): V3 => add(add(base, [0, y, 0]), add(mul(Fv, u * half), mul(Ov, w * half)));
    const legs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const nS = 8, h0 = 1.9, h1 = 0.8;
    const half = (k: number) => h0 + (h1 - h0) * (k / nS);
    for (const [u, w] of legs) steel.beam(corner(u, w, 0, h0), corner(u, w, Hm, h1), 0.22, 0.22);
    for (let k = 0; k < nS; k++) {
      const y0 = (k / nS) * Hm, y1 = ((k + 1) / nS) * Hm;
      for (let l = 0; l < 4; l++) {
        const [u0, w0] = legs[l], [u1, w1] = legs[(l + 1) % 4];
        steel.beam(corner(u0, w0, y0, half(k)), corner(u1, w1, y1, half(k + 1)), 0.08, 0.08);
        steel.beam(corner(u1, w1, y0, half(k)), corner(u0, w0, y1, half(k + 1)), 0.08, 0.08);
        steel.beam(corner(u0, w0, y1, half(k + 1)), corner(u1, w1, y1, half(k + 1)), 0.09, 0.09);
      }
    }
    // catwalk and lamp bank, facing the track
    steel.box(add(base, [0, Hm + 0.2, 0]), [3.2, 0.3, 3.2], yaw);
    const headC = add(add(base, [0, Hm + 3.6, 0]), mul(Ov, -1.0));
    steel.box(headC, [10.5, 6.2, 0.35], yaw);
    for (let r = 0; r < 4; r++) for (let q = 0; q < 7; q++) {
      const c = add(add(headC, [0, (r - 1.5) * 1.35, 0]), add(mul(Fv, (q - 3) * 1.4), mul(Ov, -0.34)));
      lamps.box(c, [1.1, 0.95, 0.3], yaw);
    }
    steel.box(add(headC, mul(Ov, 0.8)), [1.0, 6.4, 1.2], yaw);
    for (const [u, w] of [[-1, 0]]) void u, void w;
  }

  // ---------------------------------------------------------------- seats and people
  interface Seat { s: number; a: number; y: number; row: number; bay: number; deck: number }
  const seats: Seat[] = [];
  const SEAT_A = 0.52;                                   // seat reference sits this far behind the tread's front edge
  for (let i = 0; i < nBays; i++) {
    rows.forEach((r, k) => {
      const aS = r.a + SEAT_A, f = fAt(bayMid(i), aS);
      const sl = (B[i + 1] - B[i]) * f;
      const lm = i === 0 ? AW : AW / 2, rm = i === nBays - 1 ? AW : AW / 2;
      const usable = sl - lm - rm, n = Math.floor(usable / SEAT_W), pitch = usable / n;
      for (let j = 0; j < n; j++) seats.push({ s: B[i] + (lm + (j + 0.5) * pitch) / f, a: aS, y: r.y, row: k, bay: i, deck: r.deck });
    });
  }
  const yawAt = (s: number) => { const o = O(s); return Math.atan2(-o[0], -o[2]) * DEG; };
  void yawAt;
  const yawFace = (s: number) => { const c = C(s); return Math.atan2(c.fz, -c.fx) * DEG; };   // faces the track

  // seat shape
  const seatMesh = new Mesh3();
  seatMesh.box([0, 0.405, 0.0], [0.46, 0.06, 0.42]);
  seatMesh.box([0, 0.64, -0.30], [0.44, 0.4, 0.05]);
  seatMesh.box([-0.235, 0.2, -0.02], [0.03, 0.4, 0.4]);
  seatMesh.box([0.235, 0.2, -0.02], [0.03, 0.4, 0.4]);
  const [slo, shi] = seatMesh.bounds();
  const seatZc = (slo[2] + shi[2]) / 2;
  seatMesh.translate([0, 0, -seatZc]);
  const palette = ["#b3261e", "#1f4f9a", "#e8e4da", "#2c3036", "#d29a1a", "#2d7a4b"];
  const lowPal = [0, 1, 2], upPal = [1, 3, 0, 4];
  const seatColor = (st: Seat) => (st.deck === 0 ? lowPal[(st.bay + (st.row >> 3)) % lowPal.length] : upPal[(st.bay >> 1) % upPal.length]);
  const seatPos = (st: Seat): V3 => P(st.s, st.a - seatZc * -1 * 0 - seatZc, st.y);    // seat mesh center is seatZc toward the track from its reference
  const seatSpots: Spot[][] = palette.map(() => []);
  for (const st of seats) seatSpots[seatColor(st)].push({ pos: seatPos(st), yaw: yawFace(st.s) });
  const seatObjs: Object3D[] = [];
  seatSpots.forEach((spots, c) => {
    if (!spots.length) return;
    seatObjs.push(...paint(spots, [seatMesh.build({ color: palette[c], material: "plastic", roughness: 0.55 })[0]], { id: `seats${c}`, yawJitter: 0, scaleJitter: 0 }));
  });

  // the crowd
  const crowdObjs: Object3D[] = [];
  if (options.crowd !== false) {
    const shirts = ["#c44a3a", "#2f5fa8", "#e8e2d4", "#e0a33a", "#3d7d4a", "#1f2430", "#8e3b6e", "#d96b2b", "#5b9bc9", "#a9a39a", "#7a1f2b", "#44a08d", "#f2d6a2", "#33445e"];
    const skins = ["#f0c9a8", "#e0ac84", "#c68a5e", "#a06a44", "#7b4b2e", "#4f2f1f", "#efc2a0"];
    const hairs = ["#15110d", "#2a1e16", "#4a3320", "#7a5a30", "#b08a4a", "#8a8a8a", "#c9a24a", "#3a1a12"];
    const styles: NonNullable<PersonOptions["hairStyle"]>[] = ["short", "short", "long", "ponytail", "curly", "buzz", "bald", "short"];
    const hats: NonNullable<PersonOptions["hat"]>[] = ["none", "none", "none", "cap", "cap", "beanie", "visor", "brimmed", "none"];
    const pants = ["#2b3140", "#3a3f4c", "#5a5f6b", "#1b1c1f", "#58606e", "#6a5a46", "#2e3d5a"];
    const vr = rng(seed + 100);
    const pickf = <T,>(a: T[]) => a[Math.floor(vr() * a.length)];
    const variantOpts = (n: number): PersonOptions[] => {
      const o: PersonOptions[] = [];
      for (let q = 0; q < n; q++) o.push({
        shirt: shirts[(q * 5 + 1) % shirts.length], skin: pickf(skins), hair: pickf(hairs), hairStyle: pickf(styles), hat: pickf(hats), hatColor: pickf(shirts),
        pants: pickf(pants), sleeves: vr() < 0.45 ? "long" : "short", beard: vr() < 0.15, scarf: vr() < 0.2 ? pickf(shirts) : undefined,
      });
      return o;
    };
    const near = options.near ?? 40, midR = options.mid ?? 120;
    const eyes: V3[] = [];
    if (options.eyeAt) { for (let t = 0; t <= 600; t += 0.25) { try { eyes.push(options.eyeAt(t)); } catch { break; } } }
    const tierOf = (p: V3): 0 | 1 | 2 => {
      if (!eyes.length) return 1;
      let best = Infinity;
      for (const e of eyes) { const d = (e[0] - p[0]) ** 2 + (e[1] - p[1]) ** 2 + (e[2] - p[2]) ** 2; if (d < best) best = d; }
      const d = Math.sqrt(best);
      return d < near ? 0 : d < midR ? 1 : 2;
    };
    const levels: ("high" | "mid" | "low")[] = ["high", "mid", "low"];
    const counts = [[8, 2, 2], [6, 2, 2], [4, 2, 2]];
    const buckets: Spot[][][] = [[[], [], []], [[], [], []], [[], [], []]];       // [tier][pose]
    const bayDensity = Array.from({ length: nBays }, () => Math.max(0.55, Math.min(0.97, density + (rand() - 0.5) * 0.18)));
    const gapLeft = new Map<string, number>();
    let occupied = 0;
    for (const st of seats) {
      const key = `${st.bay}:${st.row}`;
      let gap = gapLeft.get(key) ?? 0;
      if (gap > 0) { gapLeft.set(key, gap - 1); continue; }
      if (rand() < 0.012) { gapLeft.set(key, 2 + Math.floor(rand() * 6)); continue; }
      const rowDens = bayDensity[st.bay] * (st.deck === 1 && st.row > rows.length - 5 ? 0.82 : 1) * (st.row === 0 ? 0.95 : 1);
      if (rand() > rowDens) continue;
      occupied++;
      const r = rand();
      const pose = r < 0.055 ? 1 : r < 0.105 ? 2 : 0;
      const yaw = yawFace(st.s) + (rand() - 0.5) * 10;
      const aW = pose === 0 ? st.a - SEATED.shift : st.a - 0.1 - STANDING.shift * 0 - (pose === 1 ? STANDING.shift : CHEERING.shift) - 0.0;
      void aW;
      // seated: element middle is SEATED.shift ahead (toward the track) of the seat reference; standing people stand in front of the seat
      const aPos = pose === 0 ? st.a - SEATED.shift : (st.a - 0.2) - (pose === 1 ? STANDING.shift : CHEERING.shift);
      const p = P(st.s + (rand() - 0.5) * 0.03, aPos, st.y);
      const tier = tierOf(p);
      buckets[tier][pose].push({ pos: p, yaw });
    }
    const tints = ["#ffffff", "#f4eee8", "#e8eef6", "#f6ecd9"];
    levels.forEach((detail, tier) => {
      const vs = counts[tier];
      const mk = (pose: number, n: number) => variantOpts(n + 0).map((o) => ({ ...o, detail }));
      const make = (pose: number): Object3D[] => mk(pose, vs[pose]).map((o) => (pose === 0 ? spectator(o) : pose === 1 ? spectatorStanding(o) : spectatorCheering(o)));
      const bobs = [{ height: 0.022, rate: 0.9, groups: 3 }, { height: 0.035, rate: 1.1, groups: 2 }, { height: 0.07, rate: 1.9, groups: 2 }];
      for (let pose = 0; pose < 3; pose++) {
        if (!buckets[tier][pose].length) continue;
        crowdObjs.push(...paint(buckets[tier][pose], make(pose), { id: `crowd.${detail}.${["seated", "standing", "cheer"][pose]}`, tints, seed: seed + tier * 7 + pose, yawJitter: 4, scaleJitter: 0.05, bob: bobs[pose] }));
      }
    });
    stats.people = occupied;
  }
  stats.seats = seats.length;

  // ---------------------------------------------------------------- the objects
  const objs: Object3D[] = [];
  const push = (m: Mesh3, name: string, opt: Parameters<Mesh3["build"]>[0]) => { const b = m.build({ id: name, ...opt }); stats.triangles += m.triangles; objs.push(...b); };
  stats.triangles = 0;
  push(conc, "stand.concrete", { color: "#8d8a84", material: "matte", shader: concrete });
  push(paintW, "stand.paint", { color: "#d9dbdc", material: "matte" });
  push(steel, "stand.steel", { color: "#4a5058", material: "metal", roughness: 0.5 });
  push(roof, "stand.roof", { color: "#bcc0c4", material: "metal", roughness: 0.45, shader: roofMetal });
  push(voids, "stand.voids", { color: "#0b0b0d", material: "matte", emissive: [0.015, 0.013, 0.011] });
  push(warm, "stand.suitelight", { color: "#f2d9a8", material: "matte", emissive: [2.2 * lights, 1.7 * lights, 1.1 * lights] });
  if (options.glass === "clear") push(glass, "stand.glass", { color: "#eef6fa", material: "glass", ior: 1.05 });
  else push(glass, "stand.glass", { color: "#0e1c26", material: "glossy", roughness: 0.05, shader: suiteGlass });
  push(board, "stand.boards", { color: "#cccccc", material: "matte", shader: brandArt(5) });
  push(flags, "stand.flags", { color: "#cccccc", material: "matte", shader: brandArt(1.7) });
  push(lamps, "stand.lamps", { color: "#fff6e0", material: "matte", emissive: [7 * lights, 6.6 * lights, 5.4 * lights], castShadow: false });
  void glow;
  objs.push(...seatObjs, ...crowdObjs);
  return objs;
}

/** Counts from the last grandstands() call: seats, people, unique triangles. */
export const stats = { seats: 0, people: 0, triangles: 0 };

/**
 * Where a room built into the control tower stands: the point on its floor `back` meters behind
 * the tower's glass, middle of the tower, and the direction from the track out to it.
 */
export function towerRoom(track: Track, options: { out?: number; startFinish?: number; back?: number; floor?: number } = {}): { at: V3; out: V3 } {
  const s = options.startFinish ?? 130, W = track.width / 2, out = options.out ?? 12;
  const p = track.at(s, 0);
  const o: V3 = [-p.forward[2], 0, p.forward[0]];
  const a0 = A_SUITE + 0.5, y0 = roofTop(a0) + 0.1;
  const d = W + out + a0 + (options.back ?? 1.9);
  return { at: [p.position[0] + o[0] * d, y0 + (options.floor ?? 0.4), p.position[2] + o[2] * d], out: o };
}

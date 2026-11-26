// Everything that lines the racing surface of a banked oval: asphalt, outside wall with its
// energy-absorbing barrier face, catch fence, inside wall, pit road, infield grass.
// Original design: the sponsor boards carry invented brands (KORVEX, HALDEN, ...) drawn with a
// tiny built-in block font, so nothing here belongs to a real company.
//
// Everything is a mesh swept along the track like standStructure(): a cross-section ("profile")
// of strips is placed at every row of the track and the rows are stitched together. Every strip
// has its own vertices (hard edges stay hard) and a code in uv.x that tells the shader which
// part of the cross-section it is on; uv.y is meters along the track.
//
// The oval's orientation is DETECTED (which side of the lane axis is outside), so these parts
// follow the track whichever way the engine's banking and handedness fall.
import { customMesh, shape, wgsl, type Kernel, type Object3D, type Track } from "scenewright/std";

type V3 = [number, number, number];
/** A cross-section point: d meters away from the track, h meters above the track edge; `true` pins h as an absolute y, "under" takes the lower of absolute y = h and just under the track edge. */
type P2 = [d: number, h: number, ground?: boolean | "under"];

// ------------------------------------------------------------------------------------------------
// track geometry, read from the Track alone

interface Geo {
  out: 1 | -1;                       // lane sign of the outside of the turns
  S: number; R: number; cx: number; cz: number;   // straight length, turn radius, center
  turns: [number, number][];         // [from, to] s of each turn
  straight: [number, number];        // the straight next to s = 0 (from may be negative: it ends at 0 or crosses it)
}
/** Which side of the lane axis is the outside of the turns (+1 = positive lanes / left), and the oval's shape. */
export const trackGeometry = (track: Track) => geo(track);
const geoCache = new WeakMap<Track, Geo>();
function geo(track: Track): Geo {
  const hit = geoCache.get(track);
  if (hit) return hit;
  let xmin = 1e9, xmax = -1e9, zmin = 1e9, zmax = -1e9;
  const L = track.length;
  for (let i = 0; i < 1200; i++) {
    const p = track.at((i / 1200) * L, 0).position;
    xmin = Math.min(xmin, p[0]); xmax = Math.max(xmax, p[0]); zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]);
  }
  const R = (zmax - zmin) / 2, S = Math.max(0, xmax - xmin - 2 * R), cx = (xmax + xmin) / 2, cz = (zmax + zmin) / 2;
  // Outside = the side of the lane axis that is farther from the middle, measured mid-turn.
  let best = 0, bestK = 0;
  for (let s = 0; s < L; s += 2) { const k = Math.abs(track.at(s, 0).curvature); if (k > bestK) { bestK = k; best = s; } }
  const a = track.at(best, 8).position, b = track.at(best, -8).position;
  const out: 1 | -1 = Math.hypot(a[0] - cx, a[2] - cz) > Math.hypot(b[0] - cx, b[2] - cz) ? 1 : -1;
  // Turns and the straight beside s = 0.
  const tol = 1e-4;
  const isStraight = (s: number) => Math.abs(track.at(s, 0).curvature) < tol;
  const turns: [number, number][] = [];
  let start = -1;
  for (let s = 0; s <= L; s += 1) {
    const t = s < L && !isStraight(s);
    if (t && start < 0) start = s;
    if (!t && start >= 0) { turns.push([start, s]); start = -1; }
  }
  if (start >= 0) turns.push([start, L]);
  if (turns.length > 1 && turns[0][0] === 0 && turns[turns.length - 1][1] >= L) { const last = turns.pop()!; turns[0] = [last[0] - L, turns[0][1]]; }
  let s0 = [0, -3, 3, -40, 40].find(isStraight) ?? 0;
  let lo = s0, hi = s0;
  while (isStraight(lo - 1) && s0 - lo < L / 2) lo -= 1;
  while (isStraight(hi + 1) && hi - s0 < L / 2) hi += 1;
  const g: Geo = { out, S, R, cx, cz, turns, straight: [lo, hi] };
  geoCache.set(track, g);
  return g;
}

// ------------------------------------------------------------------------------------------------
// swept meshes

/** Row positions along the track: coarse on the flat straights, fine where it curves or banks. */
function rowsOf(track: Track, from: number, to: number, coarse = 6, fine = 1): number[] {
  const rows = [from];
  let s = from;
  while (s < to - 1e-6) {
    const p = track.at(s, 0), q = track.at(s + coarse, 0);
    const flat = Math.abs(p.bank) < 0.02 && Math.abs(q.bank) < 0.02 && Math.abs(p.curvature) < 1e-5 && Math.abs(q.curvature) < 1e-5;
    s = Math.min(to, s + (flat ? coarse : fine));
    rows.push(s);
  }
  return rows;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Triangles of each object built so far, by id (for budgeting). */
export const triangleCounts: Record<string, number> = {};

interface Strip { pts: P2[]; code: number }

/** A mesh builder: strips of a cross-section swept along rows, plus loose boxes and prisms. */
class Mesh {
  positions: V3[] = [];
  uvs: [number, number][] = [];
  indices: number[] = [];

  /**
   * Sweep strips along the track. `lane` is the lane of the profile's origin; `away` is the lane
   * direction (+1 left, -1 right) that positive `d` points toward. A strip's points run so that
   * its front faces the track when `away` points away from it. `uvOffset` is subtracted from s
   * in uv.y (so pieces that cross s = 0 do not jump).
   */
  sweep(track: Track, rows: number[], lane: number, away: 1 | -1, strips: Strip[], uvOffset = 0, wrap = false) {
    for (const strip of strips) {
      const n = strip.pts.length;
      const base = this.positions.length;
      // arclength along the strip, in meters, for uv.x
      const arc: number[] = [0];
      for (let i = 1; i < n; i++) arc.push(arc[i - 1] + Math.hypot(strip.pts[i][0] - strip.pts[i - 1][0], strip.pts[i][1] - strip.pts[i - 1][1]));
      for (const s of rows) {
        const p = track.at(s, lane);
        const fl = norm([p.left[0], 0, p.left[2]]);
        for (let i = 0; i < n; i++) {
          const [d, h, ground] = strip.pts[i];
          this.positions.push([p.position[0] + fl[0] * away * d, ground === "under" ? Math.min(h, p.position[1] - 0.05) : ground ? h : p.position[1] + h, p.position[2] + fl[2] * away * d]);
          this.uvs.push([strip.code + arc[i], wrap ? ((s % track.length) + track.length) % track.length : s - uvOffset]);
        }
      }
      for (let r = 0; r < rows.length - 1; r++) {
        for (let i = 0; i < n - 1; i++) {
          const a = base + r * n + i, b = a + 1, d = a + n, e = d + 1;
          if (away > 0) this.indices.push(a, d, b, b, d, e);
          else this.indices.push(a, b, d, b, e, d);
        }
      }
    }
  }

  /** A box with uv.x = code + meters along (u), uv.y = meters up (v) + vOffset, oriented by right/up/fwd axes. */
  box(center: V3, half: V3, ax: { r: V3; u: V3; f: V3 }, code: number, vOffset = 0) {
    const faces: [V3, V3, V3, number, number][] = [
      // normal axis, tangent axis, up axis (for uv), half extents along tangent / up
      [ax.f, ax.r, ax.u, half[0], half[1]],
      [ax.f.map((v) => -v) as V3, ax.r.map((v) => -v) as V3, ax.u, half[0], half[1]],
      [ax.r, ax.f.map((v) => -v) as V3, ax.u, half[2], half[1]],
      [ax.r.map((v) => -v) as V3, ax.f, ax.u, half[2], half[1]],
      [ax.u, ax.r, ax.f.map((v) => -v) as V3, half[0], half[2]],
      [ax.u.map((v) => -v) as V3, ax.r, ax.f, half[0], half[2]],
    ];
    const ext = (n: V3) => Math.abs(n[0] * ax.r[0] + n[1] * ax.r[1] + n[2] * ax.r[2]) > 0.5 ? half[0] : Math.abs(n[0] * ax.u[0] + n[1] * ax.u[1] + n[2] * ax.u[2]) > 0.5 ? half[1] : half[2];
    for (const [n, t, up, ht, hu] of faces) {
      const o = add(center, n, ext(n));
      const base = this.positions.length;
      const corner = (a: number, b: number): V3 => add(add(o, t, a * ht), up, b * hu);
      const quad: [V3, number, number][] = [[corner(-1, -1), 0, 0], [corner(1, -1), 2 * ht, 0], [corner(1, 1), 2 * ht, 2 * hu], [corner(-1, 1), 0, 2 * hu]];
      for (const [p, u, v] of quad) { this.positions.push(p); this.uvs.push([code + u, vOffset + v]); }
      // wind so the normal faces n
      const nn = cross(sub(quad[1][0], quad[0][0]), sub(quad[2][0], quad[0][0]));
      const dir = nn[0] * n[0] + nn[1] * n[1] + nn[2] * n[2] > 0;
      this.indices.push(...(dir ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
    }
  }

  /** A square-section beam from a to b. */
  beam(a: V3, b: V3, w: number, code: number, v = 0) {
    const f = norm(sub(b, a));
    const side = norm(cross(f, Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = norm(cross(side, f));
    const len = Math.hypot(...sub(b, a));
    const c = add(add(a, b), [0, 0, 0], 0).map((x) => x / 2) as V3;
    this.box(c, [w / 2, w / 2, len / 2], { r: side, u: up, f }, code, v);
  }

  /** An eight-sided stack of rings (a tire stack) standing at p. */
  stack(p: V3, radius: number, height: number, code: number, v = 0) {
    const n = 10;
    const base = this.positions.length;
    for (let ring = 0; ring < 2; ring++) {
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2;
        this.positions.push([p[0] + Math.cos(a) * radius, p[1] + ring * height, p[2] + Math.sin(a) * radius]);
        this.uvs.push([code + (k / n) * Math.PI * 2 * radius, v + ring * height]);
      }
    }
    for (let k = 0; k < n; k++) {
      const a = base + k, b = a + 1, d = a + n + 1, e = d + 1;
      this.indices.push(a, d, b, b, d, e);
    }
    const top = this.positions.length;
    this.positions.push([p[0], p[1] + height, p[2]]); this.uvs.push([code + 50, v + height]);
    for (let k = 0; k < n; k++) this.indices.push(top, base + n + 1 + k + 1, base + n + 1 + k);
  }

  get triangles() { return this.indices.length / 3; }

  object(options: Record<string, unknown>): Object3D {
    triangleCounts[String(options.id)] = this.triangles;
    const mesh = customMesh({ positions: this.positions, indices: this.indices, uvs: this.uvs });
    const [lo, hi] = mesh.bounds;
    return shape(mesh, { lint: false, ...options, position: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] } as never);
  }
}

// ------------------------------------------------------------------------------------------------
// shared WGSL: brands drawn with a 3x5 block font, noise helpers

const GLYPHS: Record<string, string[]> = {
  A: ["010", "101", "111", "101", "101"], B: ["110", "101", "110", "101", "110"], D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"], H: ["101", "101", "111", "101", "101"], I: ["111", "010", "010", "010", "111"],
  K: ["101", "101", "110", "101", "101"], L: ["100", "100", "100", "100", "111"], N: ["111", "101", "101", "101", "101"],
  O: ["111", "101", "101", "101", "111"], P: ["110", "101", "110", "100", "100"], R: ["110", "101", "110", "101", "101"],
  T: ["111", "010", "010", "010", "010"], V: ["101", "101", "101", "101", "010"], X: ["101", "101", "010", "101", "101"],
  Y: ["101", "101", "010", "010", "010"], Z: ["111", "001", "010", "100", "111"],
};
const ALPHABET = Object.keys(GLYPHS);
const glyphBits = (ch: string) => GLYPHS[ch].join("").split("").reduce((acc, b) => (acc << 1) | (b === "1" ? 1 : 0), 0);

// Invented brands: name, background, lettering, accent (sRGB hex).
const BRANDS: [string, string, string, string][] = [
  ["KORVEX", "#b3241f", "#f4efe4", "#f0b81c"], ["HALDEN", "#15346b", "#f2f0e8", "#d8452a"],
  ["ZENTRA", "#0f7a80", "#f4f4f0", "#141618"], ["PYLON", "#f0b81c", "#17181a", "#17181a"],
  ["BRIOL", "#1f5a3a", "#f1ecd8", "#a7d044"], ["TARNO", "#15171a", "#e8432f", "#f4efe4"],
  ["ELDRA", "#5a2a7c", "#f6d7e6", "#f0b81c"], ["NOVEK", "#e9e8e2", "#1b3d8f", "#d8452a"],
];
const f4 = (n: number) => n.toFixed(4);
const hex = (c: string) => `vec3f(${[1, 3, 5].map((i) => f4(parseInt(c.slice(i, i + 2), 16) / 255)).join(", ")})`;

const BRAND_WGSL = `
const TK_GLYPH = array<u32, ${ALPHABET.length}>(${ALPHABET.map((c) => glyphBits(c) + "u").join(", ")});
const TK_TEXT = array<u32, ${BRANDS.length * 8}>(${BRANDS.map(([n]) => Array.from({ length: 8 }, (_, i) => (i < n.length ? ALPHABET.indexOf(n[i]) : 99) + "u").join(", ")).join(", ")});
const TK_BG = array<vec3f, ${BRANDS.length}>(${BRANDS.map((b) => hex(b[1])).join(", ")});
const TK_FG = array<vec3f, ${BRANDS.length}>(${BRANDS.map((b) => hex(b[2])).join(", ")});
const TK_AC = array<vec3f, ${BRANDS.length}>(${BRANDS.map((b) => hex(b[3])).join(", ")});

// A sponsor board w by hgt meters: bu along, bh up. Returns linear color.
fn tk_board(bu: f32, bh: f32, w: f32, hgt: f32, brand: u32) -> vec3f {
    var glyph = TK_GLYPH;
    var text = TK_TEXT;
    var bgs = TK_BG; var fgs = TK_FG; var acs = TK_AC;
    let bg = srgb_to_linear(bgs[brand]);
    let fg = srgb_to_linear(fgs[brand]);
    let ac = srgb_to_linear(acs[brand]);
    var c = bg;
    // accent rails top and bottom
    if (bh < hgt * 0.07 || bh > hgt * 0.93) { c = ac; }
    // slanted accent stripes on the right end
    let sx = bu - (w - hgt * 1.6) + bh * 0.6;
    if ((sx > 0.0 && sx < hgt * 0.25) || (sx > hgt * 0.45 && sx < hgt * 0.6)) { c = ac; }
    // emblem on the left: ring, plus a shape that depends on the brand
    let ec = vec2f(hgt * 0.75, hgt * 0.5);
    let q = vec2f(bu, bh) - ec;
    let rr = length(q);
    let r0 = hgt * 0.36;
    if (rr < r0 && rr > r0 * 0.78) { c = fg; }
    let kind = brand % 3u;
    var inner = false;
    if (kind == 0u) { inner = rr < r0 * 0.45; }
    else if (kind == 1u) { inner = (abs(q.x) < r0 * 0.55 && abs(q.y) < r0 * 0.14) || (abs(q.y) < r0 * 0.55 && abs(q.x) < r0 * 0.14); }
    else { inner = q.y > -r0 * 0.45 && q.y < r0 * 0.5 - abs(q.x) * 1.3; }
    if (inner) { c = ac; }
    // lettering
    var n = 0u;
    for (var i = 0u; i < 8u; i++) { if (text[brand * 8u + i] < 90u) { n += 1u; } }
    let px = hgt * 0.115;
    let tw = f32(n * 4u) * px - px;
    let x0 = hgt * 1.4 + (w - hgt * 1.4 - hgt * 1.7 - tw) * 0.5;
    let lx = (bu - x0) / px;
    let ly = (hgt * 0.5 + 2.5 * px - bh) / px;
    if (lx >= 0.0 && ly >= 0.0 && ly < 5.0) {
        let k = u32(floor(lx / 4.0));
        let col = u32(floor(lx)) - k * 4u;
        if (k < n && col < 3u) {
            let g = glyph[text[brand * 8u + k]];
            let row = u32(floor(ly));
            if (((g >> (14u - (row * 3u + col))) & 1u) == 1u) { c = fg; }
        }
    }
    return c;
}
`;

const NOISE_WGSL = `
fn tk_cam(p: vec3f) -> f32 { return length(p - camera_eye); }
// smoothstep that falls from 1 at a to 0 at b (a > b)
fn tk_rs(a: f32, b: f32, x: f32) -> f32 { return 1.0 - smoothstep(b, a, x); }
// Voronoi edges of cells of size 1: 0 on an edge, up to 1 inside. Returns (edge distance, hash of the edge).
fn tk_edges(p: vec2f) -> vec2f {
    let g = floor(p);
    let f = p - g;
    var d1 = 9.0; var d2 = 9.0;
    var id1 = vec2f(0.0); var id2 = vec2f(0.0);
    for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
            let o = vec2f(f32(i), f32(j));
            let r = hash22(g + o);
            let q = o + r - f;
            let dd = dot(q, q);
            if (dd < d1) { d2 = d1; id2 = id1; d1 = dd; id1 = g + o; }
            else if (dd < d2) { d2 = dd; id2 = g + o; }
        }
    }
    return vec2f(sqrt(d2) - sqrt(d1), hash21(id1 + id2 + 7.0));
}
`;

const k = (code: string): Kernel => ({ code });

// ------------------------------------------------------------------------------------------------
// asphalt

/** Skid marks: [s, length, ol0 (meters toward the outside), dol/ds]. */
const SKIDS: [number, number, number, number][] = [
  [58, 24, 6.0, 0.10], [226, 30, 2.5, 0.24], [352, 14, -4.0, 0.05], [618, 28, 4.5, 0.2], [790, 34, 1.0, 0.22], [905, 18, 7.0, -0.12], [168, 20, -1.0, 0.3],
];

/**
 * A `surface()` shader for `trackSurface(track, { apron, shader: asphalt(track) })`: worn
 * asphalt, rubbered groove in the upper-middle lanes, marbles near the wall, tar-sealed cracks,
 * white edge lines, a yellow line on the infield apron, a start/finish line at s = 0 and skid marks.
 * `apron` must match the one given to trackSurface (default 6).
 */
export function asphalt(track: Track, options: { apron?: number } = {}): Kernel {
  const g = geo(track);
  const apron = options.apron ?? 6;
  const half = track.width / 2;
  const total = track.width + 2 * apron;
  return wgsl`${NOISE_WGSL}
const A_TOTAL: f32 = ${f4(total)};
const A_HALF: f32 = ${f4(half)};
const A_OUT: f32 = ${f4(g.out)};
const A_LEN: f32 = ${f4(track.length)};
const A_SKID = array<vec4f, ${SKIDS.length}>(${SKIDS.map((s) => `vec4f(${s.map(f4).join(", ")})`).join(", ")});

fn a_skid(ol: f32, along: f32) -> f32 {
    var sk = A_SKID;
    var m = 0.0;
    for (var i = 0; i < ${SKIDS.length}; i++) {
        let q = sk[i];
        let u = (along - q.x) / q.y;
        if (u > 0.0 && u < 1.0) {
            let c = q.z + q.w * (along - q.x);
            let dl = abs(ol - c);
            let tr = tk_rs(0.2, 0.07, abs(dl - 0.78));
            let e = smoothstep(0.0, 0.12, u) * tk_rs(1.0, 0.55, u);
            let streak = 0.55 + 0.45 * noise2(vec2f(ol * 22.0, along * 0.8));
            m = max(m, tr * e * streak);
        }
    }
    return m;
}

fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let lane = (pt.uv.x - 0.5) * A_TOTAL;      // meters left of the middle
    let ol = lane * A_OUT;                      // meters toward the outside
    let along = pt.uv.y;
    let dist = tk_cam(pt.world);
    let near = 1.0 - smoothstep(5.0, 45.0, dist);
    let p = vec2f(lane, along);

    // base asphalt: big mottling, paver streaks, aggregate
    let mott = fbm2(p * 0.18, 3);
    let streak = noise2(vec2f(lane * 0.35, along * 0.015));
    let grit = 0.5 + (noise2(p * 38.0) - 0.5) * 0.6 * (1.0 - smoothstep(2.0, 14.0, dist)) + (noise2(p * 11.0) - 0.5) * 0.4 * (1.0 - smoothstep(5.0, 35.0, dist));
    var v = 0.075 * (0.82 + 0.4 * mott) * (0.96 + 0.08 * streak);
    v *= 1.0 + (grit - 0.5) * 0.55 * near;
    var col = vec3f(v * 0.98, v, v * 1.03);
    let onApron = abs(ol) > A_HALF;
    if (onApron) { col *= 1.25; }

    // rubbered racing groove, upper-middle lanes, patchy along the lap
    let rpatch = 0.65 + 0.5 * fbm2(vec2f(along * 0.03, 3.1), 2);
    let g1 = exp(-pow((ol - 3.2) / 2.4, 2.0)) * rpatch;
    let g2 = exp(-pow((ol + 3.6) / 1.5, 2.0)) * 0.45 * rpatch;
    let rub = clamp(g1 + g2, 0.0, 1.0);
    col *= 1.0 - 0.5 * rub;
    var rough = mix(0.86, 0.5, rub);
    // marbles: loose rubber crumbs thrown up toward the wall
    let marbles = smoothstep(7.0, 9.4, ol) * (1.0 - smoothstep(9.6, 11.0, ol));
    col = mix(col, vec3f(0.05, 0.05, 0.052) * (0.7 + grit * 0.7), marbles * 0.6);
    rough = mix(rough, 0.97, marbles);
    // groove sheen
    col += vec3f(0.01) * rub * near * noise2(p * vec2f(5.0, 2.0));

    // cracks sealed with tar, and paving seams
    let w = max(0.012, dist * 0.0012);
    let e = tk_edges(vec2f(lane * 0.16 + 0.3 * fbm2(p * 0.12, 2), along * 0.09 + 0.2 * fbm2(p * 0.2 + 9.0, 2)));
    let isCrack = step(0.62, e.y) * tk_rs(w * 0.16, 0.0, e.x - 0.001);
    let seam = tk_rs(w * 1.2, 0.0, abs(fract(along / 47.0 + 0.5) - 0.5) * 47.0);
    let seal = clamp(isCrack + seam * 0.7, 0.0, 1.0);
    col = mix(col, vec3f(0.012), seal * 0.9);
    rough = mix(rough, 0.32, seal);

    // skid marks
    let sk = a_skid(ol, along);
    col = mix(col, vec3f(0.012), sk * 0.75);
    rough = mix(rough, 0.45, sk * 0.5);

    // paint: white edge lines at the edges of the racing surface, yellow on the infield apron
    let wear = 0.72 + 0.28 * noise2(p * vec2f(6.0, 2.0)) - 0.25 * rub;
    let edgeLine = tk_rs(0.14, 0.11, abs(abs(ol) - A_HALF + 0.3)) * wear;
    let yelLine = tk_rs(0.14, 0.11, abs(ol + A_HALF + 0.9)) * (0.8 + 0.2 * noise2(p * vec2f(7.0, 2.0)));
    col = mix(col, vec3f(0.62, 0.62, 0.6), edgeLine);
    col = mix(col, vec3f(0.78, 0.5, 0.04), yelLine);
    rough = mix(rough, 0.55, max(edgeLine, yelLine));

    // start / finish at s = 0: invented checker, a transposed middle and bordering stripes
    var sf = along;
    if (sf > A_LEN * 0.5) { sf = sf - A_LEN; }
    if (abs(lane) < A_HALF - 0.4 && abs(sf) < 1.0) {
        let iy = i32(floor((sf + 0.6) / 0.3));
        let ix = i32(floor((lane + A_HALF) / 0.3));
        var bw = ((ix + iy) & 1) == 1;
        if (abs(lane) < 1.5) { bw = !bw; }
        let inChecker = sf > -0.6 && sf < 0.6;
        let inStripe = (sf > 0.62 && sf < 0.8) || (sf < -0.62 && sf > -0.8);
        var paint = vec3f(0.0);
        var on = false;
        if (inChecker) { on = true; paint = select(vec3f(0.02), vec3f(0.64), bw); }
        if (inStripe) { on = true; paint = vec3f(0.62, 0.62, 0.6); }
        if (on) {
            let worn = 0.8 + 0.2 * noise2(p * vec2f(9.0, 9.0)) - 0.3 * rub;
            col = mix(col, paint, clamp(worn, 0.0, 1.0));
            rough = 0.55;
        }
    }

    s.color = col;
    s.roughness = rough;
    s.metallic = 0.0;
    return s;
}`;
}

// ------------------------------------------------------------------------------------------------
// walls

function turnList(g: Geo): string {
  const t = g.turns.slice(0, 4);
  while (t.length < 4) t.push([-100, -100]);
  return t.map(([a, b]) => `vec2f(${f4(a)}, ${f4(b)})`).join(", ");
}

/** The shared concrete/barrier shader: regions by uv.x (front 0, top 100, back 200). */
function wallShader(track: Track, o: { boardHeight: number; boardBottom: number; scuff: number; band: boolean; tubes: boolean; faceDir: 1 | -1 }): Kernel {
  const g = geo(track);
  return wgsl`${NOISE_WGSL}${BRAND_WGSL}
const W_LEN: f32 = ${f4(track.length)};
const W_TURNS = array<vec2f, 4>(${turnList(g)});
fn w_turn(s: f32) -> f32 {
    var t = W_TURNS;
    var m = 0.0;
    for (var i = 0; i < 4; i++) { m = max(m, smoothstep(t[i].x - 20.0, t[i].x + 30.0, s) * (1.0 - smoothstep(t[i].y - 30.0, t[i].y + 20.0, s))); }
    return m;
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let region = i32(floor(pt.uv.x / 100.0));
    let h = pt.uv.x - f32(region) * 100.0;
    let along = pt.uv.y;
    let dist = tk_cam(pt.world);
    let near = 1.0 - smoothstep(6.0, 50.0, dist);
    let p = vec2f(along, h);

    // weathered concrete
    let cm = fbm2(vec2f(along * 0.4, h * 1.5), 3);
    var conc = srgb_to_linear(vec3f(0.60, 0.59, 0.56)) * (0.82 + 0.3 * cm);
    conc *= 1.0 + (noise2(p * 30.0) - 0.5) * 0.18 * near;
    var col = conc;
    var rough = 0.88;
    var metal = 0.0;
    var nrm = pt.normal;

    if (region == 0) {
        // painted steel/foam barrier face. Panels 3 m long, bolted at the joints.
        var paint = srgb_to_linear(vec3f(0.80, 0.79, 0.74)) * (0.9 + 0.12 * cm);
        // boards read left to right for a viewer on the track: flip along-track when facing -forward
        let su = ${o.faceDir < 0 ? "W_LEN - along" : "along"};
        let seg = floor(su / 9.0);
        let r = hash21(vec2f(seg, 5.0));
        let hasBoard = r < 0.82 && h > ${f4(o.boardBottom)} && h < ${f4(o.boardBottom + o.boardHeight)};
        if (hasBoard) {
            let brand = u32(floor(hash21(vec2f(seg, 11.0)) * ${BRANDS.length}.0)) % ${BRANDS.length}u;
            let bu = (su - seg * 9.0);
            if (bu > 0.1 && bu < 8.9) {
                paint = tk_board(bu - 0.1, h - ${f4(o.boardBottom)}, 8.8, ${f4(o.boardHeight)}, brand);
                paint *= 0.9 + 0.1 * noise2(p * 14.0);
            }
        } else if (${o.band ? "true" : "false"}) {
            // plain segments: a dark band low on the face
            if (h < 0.24) { paint = srgb_to_linear(vec3f(0.16, 0.17, 0.2)); }
        }
        // concrete plinth at the foot
        if (h < 0.1) { paint = conc * 0.9; }
        col = paint;
        rough = 0.5;
        // panel joints every 3 m and bolts
        let ja = abs(fract(along / 3.0 + 0.5) - 0.5) * 3.0;
        let joint = tk_rs(0.018, 0.006, ja);
        col *= 1.0 - 0.7 * joint;
        let bolt = tk_rs(0.025, 0.012, length(vec2f(ja - 0.07, fract(h / 0.36) * 0.36 - 0.18)));
        col *= 1.0 - 0.45 * bolt * near;
        // grooves where the tubes meet
        if (${o.tubes ? "true" : "false"}) {
            let gr = abs(fract((h - 0.12) / 0.36 + 0.5) - 0.5) * 0.36;
            col *= 1.0 - 0.45 * tk_rs(0.02, 0.0, gr);
        }
        // grime toward the ground, rubber from the cars, scuffs and paint transfers where cars brushed
        col *= 0.75 + 0.25 * smoothstep(0.0, 0.5, h);
        let tm = w_turn(along);
        let cell = floor(along / 4.0);
        let ch = hash21(vec2f(cell, 3.0));
        let dens = ${f4(o.scuff)} * (0.12 + 0.88 * tm);
        let lx = (along - cell * 4.0);
        let sx = hash21(vec2f(cell, 8.0)) * 1.4;
        let sl = 1.2 + hash21(vec2f(cell, 9.0)) * 2.4;
        let sh = 0.18 + hash21(vec2f(cell, 4.0)) * 0.8;
        let th = 0.05 + hash21(vec2f(cell, 6.0)) * 0.13;
        let inx = smoothstep(sx, sx + 0.25, lx) * (1.0 - smoothstep(sx + sl - 0.5, sx + sl, lx));
        let iny = tk_rs(th, 0.0, abs(h - sh - (lx - sx) * 0.02));
        let hit = step(ch, dens);
        let smear = inx * iny * hit * (0.5 + 0.5 * noise2(vec2f(along * 6.0, h * 25.0)));
        col = mix(col, vec3f(0.012), smear * 0.85);
        // a second family: broad grey-black scrubs, and rare colored paint transfer
        let sc2 = smoothstep(0.42, 0.8, fbm2(vec2f(along * 0.7, h * 4.0) + vec2f(cell * 3.0, 0.0), 3)) * tm * ${f4(o.scuff)} * hit;
        col = mix(col, col * 0.25, sc2 * 0.9);
        let tr = step(0.93, hash21(vec2f(cell, 14.0))) * ${f4(o.scuff)} * inx * tk_rs(0.05, 0.0, abs(h - 0.5 - hash21(vec2f(cell, 15.0)) * 0.4));
        let tc = select(vec3f(0.5, 0.05, 0.03), vec3f(0.04, 0.12, 0.42), hash21(vec2f(cell, 16.0)) > 0.5);
        col = mix(col, tc, tr * 0.7);
        // marbles dusted along the foot
        col = mix(col, vec3f(0.03), tk_rs(0.3, 0.0, h) * 0.5 * (0.5 + 0.5 * noise2(vec2f(along * 3.0, h * 6.0))));
    } else if (region == 1) {
        // top: concrete cap, painted white edge stripe, dusty
        col = conc * 1.05;
        let stripe = tk_rs(0.06, 0.05, abs(h - 0.12));
        col = mix(col, srgb_to_linear(vec3f(0.78, 0.76, 0.7)), stripe * 0.9);
        col *= 0.9 + 0.1 * noise2(vec2f(along * 4.0, h * 4.0));
    } else {
        // back / outside: raw formed concrete with tie holes and vertical streaks
        col = conc * 0.88;
        col *= 0.92 + 0.12 * noise2(vec2f(along * 2.0, h * 0.5));
        let bj = tk_rs(0.012, 0.004, abs(fract(along / 4.0 + 0.5) - 0.5) * 4.0);
        col *= 1.0 - 0.5 * bj;
        let streak = fbm2(vec2f(along * 5.0, h * 0.25), 2);
        col *= 0.85 + 0.25 * streak;
    }
    s.color = col;
    s.roughness = rough;
    s.metallic = metal;
    s.normal = nrm;
    return s;
}`;
}

interface WallOptions {
  /** Lane of the wall's face as measured from the middle of the track, meters (default: edge of the apron). */
  lane?: number;
  apron?: number;
  from?: number;
  to?: number;
  /** Wall height above the apron edge. */
  height?: number;
  id?: string;
}

const tubeFace = (h1: number, tubes: number, first = 0.12): P2[] => {
  // The face bulges between tube seams: points outward (negative d) toward the track.
  const pts: P2[] = [[-0.06, -0.05], [-0.06, first]];
  const per = (h1 - first) / tubes;
  for (let t = 0; t < tubes; t++) {
    for (let k = 1; k <= 5; k++) {
      const u = k / 5;
      pts.push([-0.06 - 0.06 * Math.sin(Math.PI * u), first + per * (t + u)]);
    }
  }
  return pts;
};

/**
 * The concrete outside retaining wall with an energy-absorbing barrier face (rows of steel
 * tubes), painted with invented sponsor boards, scuffed where cars brushed it. Follows the
 * outside edge of the apron, `height` meters tall (default 1.2), and drops to the ground behind
 * itself. Returns objects for the stage. Triangles: about 70,000 for the whole lap.
 */
export function outerWall(track: Track, options: WallOptions = {}): Object3D[] {
  const g = geo(track);
  const apron = options.apron ?? 6;
  const H = options.height ?? 1.2;
  const lane = g.out * (options.lane ?? track.width / 2 + apron);
  const rows = rowsOf(track, options.from ?? 0, options.to ?? track.length, 6, 1);
  const face = tubeFace(H, 3);
  face[face.length - 1] = [face[face.length - 1][0], H];
  const m = new Mesh();
  m.sweep(track, rows, lane, g.out, [
    { pts: face, code: 0 },
    { pts: [[-0.06, H], [0.45, H]], code: 100 },
    { pts: [[0.45, H], [0.45, 0, "under"]], code: 200 },
  ], 0, true);
  return [m.object({ id: options.id ?? "outer-wall", material: "matte", color: "#aaa89f", shader: wallShader(track, { boardHeight: 0.84, boardBottom: 0.2, scuff: 0.55, band: true, tubes: true, faceDir: g.out }) })];
}

// ------------------------------------------------------------------------------------------------
// catch fence

/**
 * The tall catch fence on top of the outside wall: steel posts every 3 m leaning in at the top,
 * five cables, and a wire-mesh panel drawn as a see-through surface (transmission in the
 * path tracer: thin dark wires where the mesh is, clear between). Returns [posts+cables, mesh].
 */
export function catchFence(track: Track, options: WallOptions & { postSpacing?: number; cell?: number } = {}): Object3D[] {
  const g = geo(track);
  const apron = options.apron ?? 6;
  const wallH = options.height ?? 1.2;
  const lane = g.out * (options.lane ?? track.width / 2 + apron);
  const from = options.from ?? 0, to = options.to ?? track.length;
  const spacing = options.postSpacing ?? 3;
  const cell = options.cell ?? 0.09;
  const wd = 0.2;                           // posts sit just behind the wall's front
  const vertical = 3.4, armD = 1.3, armH = 0.95;
  // the post's centerline: straight up, then leaning in toward the track
  const line = (u: number): P2 => {
    if (u <= vertical) return [wd, wallH + u];
    const a = Math.min(1, (u - vertical) / Math.hypot(armD, armH));
    return [wd - armD * a, wallH + vertical + armH * a];
  };
  const total = vertical + Math.hypot(armD, armH);
  const m = new Mesh();
  const at = (s: number, u: number): V3 => {
    const p = track.at(s, lane);
    const fl = norm([p.left[0], 0, p.left[2]]);
    const [d, h] = line(u);
    return [p.position[0] + fl[0] * g.out * d, p.position[1] + h, p.position[2] + fl[2] * g.out * d];
  };
  // posts: two beams each (upright, arm)
  const nPosts = Math.floor((to - from) / spacing);
  for (let i = 0; i < nPosts; i++) {
    const s = from + i * spacing;
    m.beam(at(s, 0), at(s, vertical), 0.11, 0);
    m.beam(at(s, vertical), at(s, total), 0.09, 0);
  }
  // cables along the posts' line, at fixed distances up the line
  const cableRows = rowsOf(track, from, to, 3, 1);
  const cableAt = [0.9, 1.9, 2.9, vertical + 0.5, total];
  for (const u of cableAt) {
    for (let r = 0; r < cableRows.length - 1; r++) {
      m.beam(at(cableRows[r], u), at(cableRows[r + 1], u), 0.028, 0);
    }
  }
  // the mesh: one swept panel, three points along the post line
  const panel = new Mesh();
  const uA = 0.45, uB = vertical, uC = total - 0.05;
  const pts: P2[] = [line(uA), line(uB), line(uC)];
  panel.sweep(track, rowsOf(track, from, to, 6, 1), lane, g.out, [{ pts, code: 0 }], 0, true);
  const steel = m.object({ id: "fence-posts", material: "metal", roughness: 0.55, color: "#6c7178", castShadow: true,
    shader: k(`fn surface(pt: SurfacePoint, base: Surface) -> Surface { var s = base; let n = noise2(pt.world.xz * 3.0 + vec2f(pt.world.y * 5.0, 0.0)); s.color = vec3f(0.12, 0.125, 0.13) * (0.75 + 0.5 * n); s.metallic = 0.85; s.roughness = 0.5 + 0.2 * n; return s; }`) });
  const mesh = panel.object({
    id: "fence-mesh", color: "#101214", material: "plastic", castShadow: false,
    shader: wgsl`
const F_CELL: f32 = ${f4(cell)};
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    // diamond lattice: lines along u+v and u-v
    let dist = length(pt.world - camera_eye);
    let a = (pt.uv.x + pt.uv.y) / F_CELL;
    let b = (pt.uv.x - pt.uv.y) / F_CELL;
    let hw = clamp(dist * 0.00022, 0.0015, 0.0026);       // wire half-width in meters, a little wider far away
    let wire = hw * 1.4142 / F_CELL;                       // in lattice units (lines are cell / 1.414 apart)
    let da = abs(fract(a + 0.5) - 0.5);
    let db = abs(fract(b + 0.5) - 0.5);
    let w = clamp(1.0 - min(da, db) / wire, 0.0, 1.0);
    let cover = clamp(w * 1.0, 0.0, 1.0);
    // a few bent / rusted patches
    let dirt = 0.7 + 0.5 * noise2(pt.uv * vec2f(0.8, 0.5));
    // the color tints light passing THROUGH too, so it is white where the mesh is open and dark only on the wire
    s.color = mix(vec3f(1.0), vec3f(0.10, 0.105, 0.11) * dirt, clamp(cover * 4.0, 0.0, 1.0));
    s.metallic = 0.0;
    s.roughness = 0.6;
    s.transmission = 1.0 - cover;
    s.ior = 1.0;
    s.opacity = 1.0 - 0.0 * cover;
    return s;
}`,
  });
  return [steel, mesh];
}

// ------------------------------------------------------------------------------------------------
// inner wall and pit road

/** The inside edge of the front straight: where it runs (straight beside s = 0, minus a margin). */
function pitRange(track: Track, from?: number, to?: number): [number, number] {
  const g = geo(track);
  const [a, b] = g.straight;
  return [from ?? a + 22, to ?? b - 22];
}

/**
 * A lower inside wall (0.9 m) along the front straight, on the infield side of the apron.
 * `from`/`to` are s values (default: the straight beside s = 0 with 22 m margins). White concrete
 * with a dark band and invented boards.
 */
export function innerWall(track: Track, options: WallOptions = {}): Object3D[] {
  const g = geo(track);
  const apron = options.apron ?? 6;
  const [from, to] = pitRange(track, options.from, options.to);
  const H = options.height ?? 0.9;
  const lane = -g.out * (options.lane ?? track.width / 2 + apron);
  const rows = rowsOf(track, from, to, 6, 1);
  const m = new Mesh();
  const away = (-g.out) as 1 | -1;
  m.sweep(track, rows, lane, away, [
    { pts: [[-0.06, -0.05], [-0.06, H]], code: 0 },
    { pts: [[-0.06, H], [0.4, H]], code: 100 },
    { pts: [[0.4, H], [0.4, 0, "under"]], code: 200 },
    // end caps are not needed: the wall continues into the pit-road wall
  ], from);
  // the faces point toward the track side; strips above run bottom to top, front to back, down
  const wall = m.object({ id: options.id ?? "inner-wall", material: "matte", color: "#b0aea6",
    shader: wallShader(track, { boardHeight: 0.46, boardBottom: 0.3, scuff: 0.18, band: true, tubes: false, faceDir: away }) });
  return [wall];
}

interface PitOptions {
  from?: number;
  to?: number;
  apron?: number;
  /** Stalls are this long along the track, meters. */
  stall?: number;
  /** Pit boxes (team structures) one per this many stalls. */
  boxEvery?: number;
}

/**
 * Pit road along the infield side of the front straight: a concrete pavement with white stall
 * boxes and colored team squares, the pit wall, tire stacks and a few pit boxes (canopied
 * counters with invented-brand signs). Returns [pavement, pitWall, boxes].
 */
export function pitRoad(track: Track, options: PitOptions = {}): Object3D[] {
  const g = geo(track);
  const apron = options.apron ?? 6;
  const [from, to] = pitRange(track, options.from, options.to);
  const stall = options.stall ?? 12;
  const inn = -g.out as 1 | -1;                       // lane sign of the infield
  const l0 = track.width / 2 + apron + 0.7;           // pavement starts behind the inner wall
  const wide = 9.2;
  const rows = rowsOf(track, from, to, 6, 1);
  // pavement: one strip, uv.x = code + meters across, uv.y = meters along from `from`
  const pave = new Mesh();
  pave.sweep(track, rows, inn * l0, inn, [{ pts: [[0, 0.03, true], [wide, 0.03, true]], code: 0 }], from);
  // those ground-clamped y values would ignore terrain; the straight is flat at y = 0
  const pavement = pave.object({ id: "pit-pavement", material: "matte", color: "#9a9890", castShadow: false,
    shader: wgsl`${NOISE_WGSL}
const P_STALL: f32 = ${f4(stall)};
const P_WIDE: f32 = ${f4(wide)};
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let across = pt.uv.x;
    let along = pt.uv.y;
    let p = vec2f(across, along);
    let dist = tk_cam(pt.world);
    let near = 1.0 - smoothstep(6.0, 50.0, dist);
    var col = srgb_to_linear(vec3f(0.60, 0.59, 0.56)) * (0.8 + 0.3 * fbm2(p * 0.3, 3));
    col *= 1.0 + (noise2(p * 30.0) - 0.5) * 0.15 * near;
    // slab joints every 4.5 m across and 6 m along
    let j = max(tk_rs(0.012, 0.004, abs(fract(along / 6.0 + 0.5) - 0.5) * 6.0), tk_rs(0.012, 0.004, abs(fract(across / 4.6 + 0.5) - 0.5) * 4.6));
    col *= 1.0 - 0.45 * j;
    // wear lane in the middle of the fast lane, oil stains, rubber in the stalls
    col *= 1.0 - 0.18 * exp(-pow((across - 1.9) / 1.1, 2.0));
    col *= 1.0 - 0.25 * smoothstep(0.62, 0.9, fbm2(p * 0.9 + 4.0, 3));
    let stallIdx = floor(along / P_STALL);
    let lx = along - stallIdx * P_STALL;
    var paint = 0.0;
    var tint = vec3f(0.0);
    var tintOn = 0.0;
    // painted: lane line, stall boxes between 4.4 and 8.6 m across
    let wear = 0.75 + 0.25 * noise2(p * 6.0);
    paint = max(paint, tk_rs(0.1, 0.07, abs(across - 4.0)) );
    let inBox = across > 4.4 && across < 8.7;
    if (inBox) {
        let edgeLong = tk_rs(0.09, 0.06, min(abs(lx - 0.5), abs(lx - (P_STALL - 0.5))));
        paint = max(paint, edgeLong);
        // the stall's side tick marks
        paint = max(paint, tk_rs(0.08, 0.05, abs(across - 4.4)) * step(lx, 1.6));
        paint = max(paint, tk_rs(0.08, 0.05, abs(across - 4.4)) * step(P_STALL - 1.6, lx));
        // team square by the wall
        if (lx > 0.9 && lx < P_STALL - 0.9 && across > 6.2 && across < 8.3) {
            let team = hash21(vec2f(stallIdx, 2.0));
            let tc = palette(team, vec3f(0.35, 0.3, 0.3), vec3f(0.35, 0.3, 0.3), vec3f(1.0, 1.0, 1.0), vec3f(0.0, 0.33, 0.67));
            tint = tc * 0.6; tintOn = 0.4;
        }
    }
    // the wall-side curb is yellow
    let yel = tk_rs(0.16, 0.12, abs(across - (P_WIDE - 0.2)));
    col = mix(col, tint, tintOn * 0.8 * (0.8 + 0.2 * noise2(p * 3.0)));
    col = mix(col, vec3f(0.62, 0.62, 0.6), clamp(paint, 0.0, 1.0) * wear);
    col = mix(col, vec3f(0.78, 0.5, 0.04), yel * wear);
    // tire marks and drips in the stalls
    let rub = tk_rs(0.55, 0.0, abs(lx - P_STALL * 0.5)) * f32(inBox) * 0.12;
    col *= 1.0 - rub * (0.5 + 0.5 * noise2(p * vec2f(3.0, 1.0)));
    s.color = col;
    s.roughness = 0.82 - 0.2 * j;
    return s;
}` });

  // pit wall + boxes + tires on the infield side of the pavement
  const m = new Mesh();
  const wallLane = inn * (l0 + wide + 0.25);
  const wm = new Mesh();
  wm.sweep(track, rows, wallLane, inn, [
    { pts: [[-0.2, -0.05], [-0.2, 0.95]], code: 0 },
    { pts: [[-0.2, 0.95], [0.2, 0.95]], code: 100 },
    { pts: [[0.2, 0.95], [0.2, -0.05]], code: 200 },
  ], from);
  const pitWall = wm.object({ id: "pit-wall", material: "matte", color: "#b0aea6",
    shader: wallShader(track, { boardHeight: 0.5, boardBottom: 0.28, scuff: 0.1, band: true, tubes: false, faceDir: inn }) });

  // boxes: counters under canopies, every `boxEvery` stalls; tire stacks at each stall's wall edge
  const every = options.boxEvery ?? 2;
  const boxLen = stall * every - 3;
  for (let s = from + stall; s + boxLen < to - stall; s += stall * every) {
    const mid = s + boxLen / 2;
    const p = track.at(mid, wallLane);
    const f = norm(p.forward);
    const fl = norm([p.left[0], 0, p.left[2]]);
    const back: V3 = [fl[0] * inn, 0, fl[2] * inn];      // toward the infield
    const up: V3 = [0, 1, 0];
    const brand = Math.floor(((mid * 7.31) % 1 + 1) * 1000) % BRANDS.length;
    const ax = { r: cross(up, back), u: up, f: back };
    const place = (dBack: number, y: number): V3 => [p.position[0] + back[0] * dBack, y, p.position[2] + back[2] * dBack];
    const vb = brand * 10;
    // slab, back panel (brand color), roof, two supports, a counter, the sign above the roof
    m.box(place(3.5, 0.08), [boxLen / 2, 0.08, 3.4], ax, 300, vb);                          // slab
    m.box(place(6.7, 1.5), [boxLen / 2, 1.4, 0.12], ax, 400, vb);                            // back panel
    m.box(place(3.6, 3.05), [boxLen / 2 + 0.3, 0.1, 3.6], ax, 500, vb);                     // roof
    m.box(place(0.55, 1.1), [boxLen / 2, 0.3, 0.3], ax, 600, vb);                           // counter
    m.box(place(0.4, 3.75), [3.5, 0.55, 0.05], ax, 700, vb);                                 // sign front
    for (const sx of [-1, 1]) {
      m.box([place(0.4, 1.5)[0] + f[0] * sx * (boxLen / 2 - 0.2), 1.5, place(0.4, 1.5)[2] + f[2] * sx * (boxLen / 2 - 0.2)], [0.08, 1.5, 0.08], ax, 800, vb);
    }
  }
  const nStall = Math.floor((to - from) / stall);
  for (let i = 1; i < nStall - 1; i++) {
    const s = from + (i + 0.5) * stall;
    const p = track.at(s, wallLane);
    const fl = norm([p.left[0], 0, p.left[2]]);
    const back: V3 = [fl[0] * inn, 0, fl[2] * inn];
    const f = norm(p.forward);
    // a stack of tires on the pavement side of the wall
    const base: V3 = [p.position[0] - back[0] * 1.2 + f[0] * 3.2, 0.03, p.position[2] - back[2] * 1.2 + f[2] * 3.2];
    for (let k = 0; k < 3; k++) m.stack([base[0], base[1] + k * 0.3, base[2]], 0.34, 0.3, 900 + (k % 2) * 0, 0);
  }
  const boxes = m.object({ id: "pit-boxes", material: "matte", color: "#888", shader: wgsl`${NOISE_WGSL}${BRAND_WGSL}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let kind = i32(floor(pt.uv.x / 100.0));
    let u = pt.uv.x - f32(kind) * 100.0;
    let brand = u32(floor(pt.uv.y / 10.0)) % ${BRANDS.length}u;
    let v = pt.uv.y - floor(pt.uv.y / 10.0) * 10.0;
    var bgs = TK_BG;
    var col = srgb_to_linear(vec3f(0.55, 0.54, 0.5));
    var rough = 0.7;
    var metal = 0.0;
    if (kind == 3) { col = srgb_to_linear(vec3f(0.5, 0.49, 0.46)) * (0.8 + 0.3 * fbm2(pt.world.xz * 0.5, 2)); }
    if (kind == 4) { col = srgb_to_linear(bgs[brand]) * 0.85; rough = 0.5; }
    if (kind == 5) { col = srgb_to_linear(vec3f(0.78, 0.78, 0.76)); rough = 0.5; metal = 0.3; }
    if (kind == 6) { col = srgb_to_linear(vec3f(0.22, 0.23, 0.25)); metal = 0.5; rough = 0.45; }
    if (kind == 7) { col = tk_board(u, v, 7.0, 1.1, brand); rough = 0.45; }
    if (kind == 8) { col = srgb_to_linear(vec3f(0.3, 0.3, 0.33)); metal = 0.8; rough = 0.45; }
    if (kind == 9) { col = vec3f(0.018) * (0.7 + 0.6 * noise2(pt.world.xz * 40.0)); rough = 0.92; }
    s.color = col;
    s.roughness = rough;
    s.metallic = metal;
    return s;
}` });
  return [pavement, pitWall, boxes];
}

// ------------------------------------------------------------------------------------------------
// infield grass

/**
 * The ground shader: mowed stripes that follow the track, a worn sandy strip beside the apron,
 * clumps and dry patches. Read from the track itself (an oval's turns and straights), so give
 * it to a big flat object: `sheet({ size: [1500, 1500], shader: infieldGrass(track) })` or a
 * thin box. Fine blade detail fades with distance so it does not shimmer.
 */
export function infieldGrass(track: Track, options: { apron?: number } = {}): Kernel {
  const g = geo(track);
  const apron = options.apron ?? 6;
  const edge = track.width / 2 + apron;
  return wgsl`${NOISE_WGSL}
const G_S: f32 = ${f4(g.S)};
const G_R: f32 = ${f4(g.R)};
const G_C: vec2f = vec2f(${f4(g.cx)}, ${f4(g.cz)});
const G_EDGE: f32 = ${f4(edge)};
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let w = pt.world.xz - G_C;
    let q = vec2f(max(abs(w.x) - G_S * 0.5, 0.0), w.y);
    let rc = length(q);                              // distance from the skeleton of the oval
    // meters beyond the paved edge: positive both in the infield and outside
    let inner = (G_R - G_EDGE) - rc;
    let outer = rc - (G_R + G_EDGE);
    let off = select(outer, inner, rc < G_R);
    let dist = tk_cam(pt.world);
    let near = 1.0 - smoothstep(8.0, 80.0, dist);
    let p = pt.world.xz;

    // mowing stripes follow the track (rings of 4.5 m), each stripe a slightly different green
    let band = floor(max(off, 0.0) / 4.5);
    let stripe = 0.5 + 0.5 * sin(band * 3.14159);
    let blade = noise2(p * 28.0) * 0.6 + noise2(p * 9.0) * 0.4;
    var col = srgb_to_linear(vec3f(0.23, 0.38, 0.12));
    col = mix(col * 0.82, col * 1.16, stripe);
    col *= 0.86 + 0.26 * fbm2(p * 0.07, 3);
    col *= 1.0 + (blade - 0.5) * 0.45 * near;
    // clover/dry patches
    let dry = smoothstep(0.55, 0.85, fbm2(p * 0.04 + 12.0, 3));
    col = mix(col, srgb_to_linear(vec3f(0.42, 0.4, 0.2)), dry * 0.45);
    // worn strip beside the apron: sand and bare earth where crews and cars have been
    let wear = (1.0 - smoothstep(0.0, 4.5, off)) * (0.55 + 0.45 * noise2(p * 1.5));
    let sand = srgb_to_linear(vec3f(0.5, 0.42, 0.3)) * (0.85 + 0.25 * blade);
    col = mix(col, sand, clamp(wear * 1.2, 0.0, 1.0));
    // tire ruts and the line the mower turned on
    col *= 1.0 - 0.1 * tk_rs(0.1, 0.0, abs(fract(off / 4.5 + 0.5) - 0.5) * 4.5) * step(0.0, off);
    s.color = col;
    s.roughness = 0.95;
    s.metallic = 0.0;
    return s;
}`;
}

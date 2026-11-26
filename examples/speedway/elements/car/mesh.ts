// Mesh helpers for the car: grids of points (lofts), lathes about the X axis, tubes, prisms.
// Everything is built in the element's own coordinates and handed to shape() at the middle of its
// box, so the coordinates stay where they were built.
import { customMesh, shape, type Object3D } from "scenewright/std";

export type V3 = [number, number, number];
export type V2 = [number, number];

export interface MeshData { positions: V3[]; indices: number[]; normals: V3[]; uvs: V2[] }

export const empty = (): MeshData => ({ positions: [], indices: [], normals: [], uvs: [] });

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smooth = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

/** Append b to a (in place) and return a. */
export function merge(a: MeshData, b: MeshData): MeshData {
  const base = a.positions.length;
  a.positions.push(...b.positions);
  a.normals.push(...b.normals);
  a.uvs.push(...b.uvs);
  for (const i of b.indices) a.indices.push(i + base);
  return a;
}

/** Turn every triangle around (and its normals): for surfaces seen from the other side. */
export function flipped(m: MeshData): MeshData {
  const idx: number[] = [];
  for (let k = 0; k < m.indices.length; k += 3) idx.push(m.indices[k], m.indices[k + 2], m.indices[k + 1]);
  return { positions: m.positions, indices: idx, normals: m.normals.map((n) => mul(n, -1)), uvs: m.uvs };
}

/**
 * A surface through rows of points: rows[i][j]. Quads (i, j)–(i+1, j+1) are kept where
 * keep(i, j) is true. The outside is the side of cross(d/di, d/dj). Normals are smooth over the
 * whole grid (taken from the points, whatever is kept). uv = (i, j) scaled by `uvScale`.
 */
export function grid(rows: V3[][], keep: (i: number, j: number) => boolean = () => true, uv?: (i: number, j: number) => V2): MeshData {
  const ni = rows.length, nj = rows[0].length;
  const m = empty();
  const id = (i: number, j: number) => i * nj + j;
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const p = rows[i][j];
      const pi0 = rows[Math.max(0, i - 1)][j], pi1 = rows[Math.min(ni - 1, i + 1)][j];
      const pj0 = rows[i][Math.max(0, j - 1)], pj1 = rows[i][Math.min(nj - 1, j + 1)];
      let di = sub(pi1, pi0), dj = sub(pj1, pj0);
      // A collapsed row or column (a point where a strip ends): look one further.
      if (len(di) < 1e-7) di = sub(rows[Math.min(ni - 1, i + 2)][j], rows[Math.max(0, i - 2)][j]);
      if (len(dj) < 1e-7) dj = sub(rows[i][Math.min(nj - 1, j + 2)], rows[i][Math.max(0, j - 2)]);
      m.positions.push(p);
      m.normals.push(norm(cross(di, dj)));
      m.uvs.push(uv ? uv(i, j) : [i / Math.max(1, ni - 1), j / Math.max(1, nj - 1)]);
    }
  }
  for (let i = 0; i + 1 < ni; i++) {
    for (let j = 0; j + 1 < nj; j++) {
      if (!keep(i, j)) continue;
      const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
      m.indices.push(a, b, c, a, c, d);
    }
  }
  return compact(m);
}

/** Drop the points no triangle uses. */
export function compact(m: MeshData): MeshData {
  const map = new Map<number, number>();
  const out = empty();
  for (const i of m.indices) {
    let k = map.get(i);
    if (k === undefined) {
      k = out.positions.length;
      map.set(i, k);
      out.positions.push(m.positions[i]);
      out.normals.push(m.normals[i]);
      out.uvs.push(m.uvs[i]);
    }
    out.indices.push(k);
  }
  return out;
}

/** Flat-shaded quad strip between two polylines (a[k] → b[k]); outside = cross(a[k+1]-a[k], b[k]-a[k]). */
export function strip(a: V3[], b: V3[]): MeshData {
  const m = empty();
  for (let k = 0; k + 1 < a.length; k++) {
    const p = [a[k], a[k + 1], b[k + 1], b[k]];
    const n = norm(cross(sub(p[1], p[0]), sub(p[3], p[0])));
    if (len(cross(sub(p[1], p[0]), sub(p[3], p[0]))) < 1e-12 && len(cross(sub(p[2], p[1]), sub(p[3], p[1]))) < 1e-12) continue;
    const base = m.positions.length;
    for (const q of p) { m.positions.push(q); m.normals.push(n); m.uvs.push([0, 0]); }
    m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return m;
}

/**
 * A lathe about the X axis: profile points [radius, x], turned once around. `smoothAt` lists
 * profile indices where the surface creases (their points are doubled so normals do not blend).
 * The outside is to the right of the profile's direction when walking it with +radius up.
 */
export function latheX(profile: V2[], seg = 64, crease: number[] = [], center: V3 = [0, 0, 0]): MeshData {
  // Split the profile at creases into runs that each get their own smooth normals.
  const runs: V2[][] = [];
  let cur: V2[] = [profile[0]];
  for (let k = 1; k < profile.length; k++) {
    cur.push(profile[k]);
    if (crease.includes(k) && k + 1 < profile.length) { runs.push(cur); cur = [profile[k]]; }
  }
  runs.push(cur);
  const out = empty();
  for (const run of runs) {
    const rows: V3[][] = [];
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      rows.push(run.map(([r, x]) => [center[0] + x, center[1] + r * Math.cos(a), center[2] + r * Math.sin(a)] as V3));
    }
    // Points on the axis have no direction across: fix their normals afterwards.
    const g = gridRaw(rows);
    merge(out, g);
  }
  return out;
}

/** grid() without dropping unused points or collapsed-row care, for closed lathes. */
function gridRaw(rows: V3[][]): MeshData {
  const ni = rows.length, nj = rows[0].length;
  const m = empty();
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const p = rows[i][j];
      const ip = i === 0 ? ni - 2 : i - 1, inx = i === ni - 1 ? 1 : i + 1;   // around the turn
      const di = sub(rows[inx][j], rows[ip][j]);
      let dj = sub(rows[i][Math.min(nj - 1, j + 1)], rows[i][Math.max(0, j - 1)]);
      if (len(dj) < 1e-9) dj = [1, 0, 0];
      let n = norm(cross(di, dj));
      if (len(di) < 1e-9) n = [Math.sign(dj[0]) * 0 + (p[0] >= 0 ? 1 : -1), 0, 0];
      m.positions.push(p);
      m.normals.push(n);
      m.uvs.push([i / (ni - 1), j / Math.max(1, nj - 1)]);
    }
  }
  for (let i = 0; i + 1 < ni; i++) {
    for (let j = 0; j + 1 < nj; j++) {
      const a = i * nj + j, b = (i + 1) * nj + j, c = (i + 1) * nj + j + 1, d = i * nj + j + 1;
      m.indices.push(a, b, c, a, c, d);
    }
  }
  return m;
}

/** A closed round tube from a to b (with flat end caps). */
export function tube(a: V3, b: V3, r: number, seg = 14): MeshData {
  const ax = norm(sub(b, a));
  const helper: V3 = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(ax, helper)), v = cross(u, ax);
  const m = empty();
  const ring = (c: V3) => {
    const pts: V3[] = [];
    for (let s = 0; s <= seg; s++) {
      const t = (s / seg) * Math.PI * 2;
      pts.push(add(c, add(mul(u, r * Math.cos(t)), mul(v, r * Math.sin(t)))));
    }
    return pts;
  };
  const ra = ring(a), rb = ring(b);
  for (let s = 0; s <= seg; s++) {
    const n = norm(sub(ra[s], a));
    m.positions.push(ra[s], rb[s]);
    m.normals.push(n, n);
    m.uvs.push([s / seg, 0], [s / seg, 1]);
  }
  for (let s = 0; s < seg; s++) {
    const p = s * 2;
    // Outside: going around (u → v) and along the axis.
    m.indices.push(p, p + 2, p + 3, p, p + 3, p + 1);
  }
  orient(m, (p, n) => dot(n, sub(p, a)) - dot(sub(p, a), ax) * dot(n, ax));
  for (const [c, rr, dir] of [[a, ra, -1], [b, rb, 1]] as [V3, V3[], number][]) {
    const base = m.positions.length;
    m.positions.push(c); m.normals.push(mul(ax, dir)); m.uvs.push([0, 0]);
    for (const p of rr) { m.positions.push(p); m.normals.push(mul(ax, dir)); m.uvs.push([0, 0]); }
    for (let s = 0; s < seg; s++) {
      if (dir > 0) m.indices.push(base, base + 1 + s, base + 2 + s); else m.indices.push(base, base + 2 + s, base + 1 + s);
    }
  }
  return fixWinding(m);
}

/**
 * A prism: a closed 2D outline (counter-clockwise in the u–v plane) extruded along `axis`
 * from `at` by `depth`. u, v, axis must form a right-handed frame. Sides are flat-shaded.
 */
export function prism(outline: V2[], at: V3, u: V3, v: V3, axis: V3, depth: number, bevel = 0): MeshData {
  const m = empty();
  const P = (q: V2, d: number, shrink = 0): V3 => {
    // Shrink toward the outline's middle for a bevelled top.
    let x = q[0], y = q[1];
    if (shrink > 0) {
      const cx = outline.reduce((s, o) => s + o[0], 0) / outline.length, cy = outline.reduce((s, o) => s + o[1], 0) / outline.length;
      const l = Math.hypot(x - cx, y - cy) || 1;
      x -= ((x - cx) / l) * shrink; y -= ((y - cy) / l) * shrink;
    }
    return add(at, add(add(mul(u, x), mul(v, y)), mul(axis, d)));
  };
  const n = outline.length;
  // Top (at depth) and bottom (at 0), fan-triangulated (outlines here are convex).
  const top = depth - bevel;
  for (const [d, dir, sh] of [[depth, 1, bevel], [0, -1, 0]] as [number, number, number][]) {
    const base = m.positions.length;
    for (const q of outline) { m.positions.push(P(q, d, sh)); m.normals.push(mul(axis, dir)); m.uvs.push(q); }
    for (let k = 1; k + 1 < n; k++) {
      if (dir > 0) m.indices.push(base, base + k, base + k + 1); else m.indices.push(base, base + k + 1, base + k);
    }
  }
  const ring0 = outline.map((q) => P(q, 0)), ring1 = outline.map((q) => P(q, top));
  ring0.push(ring0[0]); ring1.push(ring1[0]);
  merge(m, strip(ring0, ring1));
  if (bevel > 0) {
    const ring2 = outline.map((q) => P(q, depth, bevel));
    ring2.push(ring2[0]);
    merge(m, strip(ring1, ring2));
  }
  return fixWinding(m);
}

/** Make every triangle's winding agree with its vertex normals (counter-clockwise seen from outside). */
export function fixWinding(m: MeshData): MeshData {
  for (let k = 0; k < m.indices.length; k += 3) {
    const [a, b, c] = [m.indices[k], m.indices[k + 1], m.indices[k + 2]];
    const g = cross(sub(m.positions[b], m.positions[a]), sub(m.positions[c], m.positions[a]));
    const n = add(add(m.normals[a], m.normals[b]), m.normals[c]);
    if (dot(g, n) < 0) { m.indices[k + 1] = c; m.indices[k + 2] = b; }
  }
  return m;
}

/** Point normals away from what `side(p, n)` says is inside (negative = flip that normal). */
function orient(m: MeshData, side: (p: V3, n: V3) => number) {
  m.normals = m.normals.map((n, k) => (side(m.positions[k], n) < 0 ? mul(n, -1) : n));
}

/** Transform a mesh by a function of each point (normals by a function of point and normal). */
export function mapMesh(m: MeshData, f: (p: V3) => V3, fn: (n: V3, p: V3) => V3): MeshData {
  return { positions: m.positions.map(f), indices: m.indices.slice(), normals: m.normals.map((n, k) => norm(fn(n, m.positions[k]))), uvs: m.uvs.slice() };
}

export function boundsOf(m: MeshData): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of m.positions) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
  return [lo, hi];
}

/** A shape() that keeps the coordinates the mesh was built in. */
export function solid(m: MeshData, options: Record<string, unknown> = {}): Object3D {
  if (m.indices.length === 0) throw new Error("solid(): empty mesh");
  const [lo, hi] = boundsOf(m);
  const mid: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  return shape(customMesh({ positions: m.positions, indices: m.indices, normals: m.normals, uvs: m.uvs }), { ...options, position: mid } as never);
}

/** Monotone cubic interpolation through [x, y] keys (x increasing): smooth, no overshoot. */
export function curve(keys: V2[]): (x: number) => number {
  const xs = keys.map((k) => k[0]), ys = keys.map((k) => k[1]);
  const n = xs.length;
  const d: number[] = [], m: number[] = new Array(n).fill(0);
  for (let k = 0; k + 1 < n; k++) d.push((ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let k = 1; k + 1 < n; k++) m[k] = d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2;
  for (let k = 0; k + 1 < n; k++) {
    if (d[k] === 0) { m[k] = 0; m[k + 1] = 0; continue; }
    const a = m[k] / d[k], b = m[k + 1] / d[k], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[k] = t * a * d[k]; m[k + 1] = t * b * d[k]; }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let k = 0;
    while (k + 2 < n && x > xs[k + 1]) k++;
    const h = xs[k + 1] - xs[k], t = (x - xs[k]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
  };
}

// Mesh helpers for the announcer and the booth: transforms, sweeps, merges, the slit head.
import { customMesh, type Mesh } from "scenewright/std";

export type V3 = [number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The engine's rotation order (roll Z, then tilt X, then turn Y), degrees — same as `rotate`. */
export function rot(v: V3, deg: V3): V3 {
  const [rx, ry, rz] = deg.map((d) => (d * Math.PI) / 180);
  let [x, y, z] = v;
  [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
  return [x, y, z];
}
/** The inverse of rot(). */
export function unrot(v: V3, deg: V3): V3 {
  const [rx, ry, rz] = deg.map((d) => (-d * Math.PI) / 180);
  let [x, y, z] = v;
  [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
  return [x, y, z];
}

const positionsOf = (m: Mesh): V3[] => Array.from({ length: m.vertices.length / 8 }, (_, i) => [m.vertices[i * 8], m.vertices[i * 8 + 1], m.vertices[i * 8 + 2]] as V3);
const uvsOf = (m: Mesh): [number, number][] => Array.from({ length: m.vertices.length / 8 }, (_, i) => [m.vertices[i * 8 + 3], m.vertices[i * 8 + 7]] as [number, number]);
const normalsOf = (m: Mesh): V3[] => Array.from({ length: m.vertices.length / 8 }, (_, i) => [m.vertices[i * 8 + 4], m.vertices[i * 8 + 5], m.vertices[i * 8 + 6]] as V3);
export { positionsOf, uvsOf };

/** Move every vertex (scale, then rotate by `turn`, then shift by `at`); normals follow. */
export function place(m: Mesh, at: V3, turn: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): Mesh {
  const p = positionsOf(m).map((v) => add(rot([v[0] * scale[0], v[1] * scale[1], v[2] * scale[2]], turn), at));
  const n = normalsOf(m).map((v) => unit(rot([v[0] / scale[0], v[1] / scale[1], v[2] / scale[2]], turn)));
  return customMesh({ positions: p, indices: m.indices, normals: n, uvs: uvsOf(m) });
}

/** Any function of each vertex (normals recomputed). */
export function warp(m: Mesh, f: (p: V3, i: number) => V3): Mesh {
  return customMesh({ positions: positionsOf(m).map(f), indices: m.indices, uvs: uvsOf(m) });
}

/** Several meshes as one. */
export function merge(meshes: Mesh[]): Mesh {
  const positions: V3[] = [], normals: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  for (const m of meshes) {
    const base = positions.length;
    positions.push(...positionsOf(m));
    normals.push(...normalsOf(m));
    uvs.push(...uvsOf(m));
    indices.push(...m.indices.map((i) => i + base));
  }
  return customMesh({ positions, indices, normals, uvs });
}

/** Make triangles face away from `inside` (a point inside a closed, roughly convex shape). */
export function orient(m: Mesh, inside: V3): Mesh {
  const p = positionsOf(m);
  let score = 0;
  for (let i = 0; i + 2 < m.indices.length; i += 3) {
    const [a, b, c] = [p[m.indices[i]], p[m.indices[i + 1]], p[m.indices[i + 2]]];
    score += dot(cross(sub(b, a), sub(c, a)), sub(a, inside));
  }
  if (score >= 0) return m;
  const idx: number[] = [];
  for (let i = 0; i + 2 < m.indices.length; i += 3) idx.push(m.indices[i], m.indices[i + 2], m.indices[i + 1]);
  return customMesh({ positions: p, indices: idx, uvs: uvsOf(m) });
}

/** A grid surface (u around, v along) from a point function, optionally closed around u. */
export function grid(nu: number, nv: number, f: (u: number, v: number) => V3, closeU = true): Mesh {
  const positions: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    positions.push(f(i / nu, j / nv));
    uvs.push([i / nu, j / nv]);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    indices.push(a, c, d, a, d, b);
  }
  // (closeU: the seam column duplicates the first, which is what a closed grid needs for uvs.)
  void closeU;
  return customMesh({ positions, indices, uvs });
}

/** An ellipsoid of radii r around the origin. */
export function blob(r: V3, nu = 48, nv = 32): Mesh {
  return orient(grid(nu, nv, (u, v) => {
    const th = u * Math.PI * 2, ph = v * Math.PI;
    return [Math.sin(ph) * Math.sin(th) * r[0], Math.cos(ph) * r[1], Math.sin(ph) * Math.cos(th) * r[2]];
  }), [0, 0, 0]);
}

/**
 * A tube along a path of points (Catmull-Rom smoothed), radius by position along it (0–1),
 * with rounded ends. `flat` squashes the cross-section (1 round, 0.5 half as thick along its normal).
 */
export function tube(points: V3[], radius: number | ((s: number) => number), options: { sides?: number; steps?: number; flat?: number; up?: V3 } = {}): Mesh {
  const sides = options.sides ?? 16, steps = options.steps ?? Math.max(8, points.length * 10), flat = options.flat ?? 1;
  const r = typeof radius === "number" ? () => radius : radius;
  const at = (s: number): V3 => {
    const n = points.length - 1, x = Math.min(n - 1e-6, Math.max(0, s * n)), k = Math.floor(x), f = x - k;
    const p0 = points[Math.max(0, k - 1)], p1 = points[k], p2 = points[k + 1], p3 = points[Math.min(n, k + 2)];
    const c = (a: number, b: number, cc: number, d: number) => 0.5 * (2 * b + (-a + cc) * f + (2 * a - 5 * b + 4 * cc - d) * f * f + (-a + 3 * b - 3 * cc + d) * f * f * f);
    return [c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1]), c(p0[2], p1[2], p2[2], p3[2])];
  };
  const centers: V3[] = [];
  for (let k = 0; k <= steps; k++) centers.push(at(k / steps));
  // Rotation-minimizing frames.
  const tangents = centers.map((_, k) => unit(sub(centers[Math.min(steps, k + 1)], centers[Math.max(0, k - 1)])));
  let nrm = unit(cross(tangents[0], options.up ?? (Math.abs(tangents[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])));
  const frames: [V3, V3][] = [];
  for (let k = 0; k <= steps; k++) {
    const t = tangents[k];
    nrm = unit(sub(nrm, mul(t, dot(nrm, t))));
    frames.push([nrm, cross(t, nrm)]);
  }
  const positions: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  const caps = 6;
  // Rings: a rounded cap at the start, the body, a rounded cap at the end.
  const rings: { c: V3; k: number; rr: number; s: number }[] = [];
  const r0 = r(0), r1 = r(1);
  for (let q = 0; q < caps; q++) {
    const a = (Math.PI / 2) * (1 - q / caps);
    rings.push({ c: sub(centers[0], mul(tangents[0], r0 * Math.sin(a))), k: 0, rr: r0 * Math.cos(a), s: 0 });
  }
  for (let k = 0; k <= steps; k++) rings.push({ c: centers[k], k, rr: r(k / steps), s: k / steps });
  for (let q = 1; q <= caps; q++) {
    const a = (Math.PI / 2) * (q / caps);
    rings.push({ c: add(centers[steps], mul(tangents[steps], r1 * Math.sin(a))), k: steps, rr: r1 * Math.cos(a) + 1e-5, s: 1 });
  }
  rings[0].rr = 1e-5;
  rings.forEach((ring, j) => {
    const [n, b] = frames[ring.k];
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      positions.push(add(ring.c, add(mul(n, Math.cos(a) * ring.rr * flat), mul(b, Math.sin(a) * ring.rr))));
      uvs.push([i / sides, ring.s]);
    }
    if (j > 0) for (let i = 0; i < sides; i++) {
      const a0 = (j - 1) * (sides + 1) + i, b0 = a0 + 1, c0 = a0 + sides + 1, d0 = c0 + 1;
      indices.push(a0, b0, d0, a0, d0, c0);
    }
  });
  // Face outward: test one triangle in the middle of the body against its ring center.
  const m = customMesh({ positions, indices, uvs });
  const mid = (caps + Math.floor(steps / 2)) * sides * 6;
  const [ia, ib, ic] = [indices[mid], indices[mid + 1], indices[mid + 2]];
  const out = dot(cross(sub(positions[ib], positions[ia]), sub(positions[ic], positions[ia])), sub(positions[ia], rings[caps + Math.floor(steps / 2)].c));
  if (out >= 0) return m;
  const flip: number[] = [];
  for (let i = 0; i + 2 < indices.length; i += 3) flip.push(indices[i], indices[i + 2], indices[i + 1]);
  return customMesh({ positions, indices: flip, uvs });
}

/** Points on an arc, for tube(). */
export function arc(center: V3, rx: number, ry: number, from: number, to: number, n = 12, plane: "xy" | "xz" | "yz" = "xy", z = 0): V3[] {
  const out: V3[] = [];
  for (let k = 0; k <= n; k++) {
    const a = ((from + (to - from) * (k / n)) * Math.PI) / 180;
    const s = Math.sin(a) * rx, c = Math.cos(a) * ry;
    out.push(plane === "xy" ? [center[0] + s, center[1] + c, center[2] + z] : plane === "xz" ? [center[0] + s, center[1] + z, center[2] + c] : [center[0] + z, center[1] + c, center[2] + s]);
  }
  return out;
}

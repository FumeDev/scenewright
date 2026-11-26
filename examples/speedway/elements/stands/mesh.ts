// Small mesh-building kit shared by the grandstand and the spectators: flat-shaded quads, boxes,
// beams and smooth ellipsoids collected into ONE custom mesh per material, so a whole stand is a
// handful of path-traced meshes instead of thousands of objects.
import { customMesh, shape, type Object3D, type ObjectOptions } from "scenewright/std";

export type V3 = [number, number, number];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

type UV = [number, number];

export class Mesh3 {
  pos: V3[] = [];
  nrm: V3[] = [];
  uv: UV[] = [];
  idx: number[] = [];

  get triangles() { return this.idx.length / 3; }

  /** One quad (a, b, c, d around it). With `hint`, the winding flips so the face looks that way. */
  quad(a: V3, b: V3, c: V3, d: V3, hint?: V3, uv?: [UV, UV, UV, UV]): void {
    let n = cross(sub(b, a), sub(c, a));
    const n2 = cross(sub(c, a), sub(d, a));
    n = add(n, n2);
    if (len(n) < 1e-9) return;
    n = norm(n);
    let q = [a, b, c, d], t: UV[] = uv ? [uv[0], uv[1], uv[2], uv[3]] : [[0, 0], [1, 0], [1, 1], [0, 1]];
    if (hint && dot(n, hint) < 0) { q = [a, d, c, b]; t = [t[0], t[3], t[2], t[1]]; n = mul(n, -1); }
    const base = this.pos.length;
    for (let i = 0; i < 4; i++) { this.pos.push(q[i]); this.nrm.push(n); this.uv.push(t[i]); }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  tri(a: V3, b: V3, c: V3, hint?: V3): void {
    let n = cross(sub(b, a), sub(c, a));
    if (len(n) < 1e-9) return;
    n = norm(n);
    let q = [a, b, c];
    if (hint && dot(n, hint) < 0) { q = [a, c, b]; n = mul(n, -1); }
    const base = this.pos.length;
    for (const p of q) { this.pos.push(p); this.nrm.push(n); this.uv.push([0, 0]); }
    this.idx.push(base, base + 1, base + 2);
  }

  /** A hexahedron from 8 corners: 0–3 a loop around the bottom, 4–7 the matching top corners. */
  hex(c: V3[], uvScale = 1): void {
    const ctr = mul(c.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / 8);
    const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    for (const f of faces) {
      const fc = mul(f.reduce((s, i) => add(s, c[i]), [0, 0, 0] as V3), 0.25);
      this.quad(c[f[0]], c[f[1]], c[f[2]], c[f[3]], sub(fc, ctr), [[0, 0], [uvScale, 0], [uvScale, uvScale], [0, uvScale]]);
    }
  }

  /** An axis box turned `yaw` degrees about the vertical, centered at `c`. */
  box(c: V3, size: V3, yaw = 0): void {
    const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const r = (yaw * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
    const p = (x: number, y: number, z: number): V3 => [c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs];
    this.hex([p(-hx, -hy, -hz), p(hx, -hy, -hz), p(hx, -hy, hz), p(-hx, -hy, hz), p(-hx, hy, -hz), p(hx, hy, -hz), p(hx, hy, hz), p(-hx, hy, hz)]);
  }

  /** A square-section bar from `p0` to `p1`, `w` by `h` across (h is the thickness along `up`). */
  beam(p0: V3, p1: V3, w: number, h = w, up: V3 = [0, 1, 0]): void {
    const d = norm(sub(p1, p0));
    let u = cross(d, up);
    if (len(u) < 1e-4) u = cross(d, [1, 0, 0]);
    u = norm(u);
    const v = norm(cross(u, d));
    const k = (p: V3, a: number, b: number): V3 => add(p, add(mul(u, a * w / 2), mul(v, b * h / 2)));
    this.hex([k(p0, -1, -1), k(p0, 1, -1), k(p0, 1, 1), k(p0, -1, 1), k(p1, -1, -1), k(p1, 1, -1), k(p1, 1, 1), k(p1, -1, 1)]);
  }

  /** A smooth ellipsoid (radii rx, ry, rz) with `nu` segments around and `nv` from pole to pole. */
  ellipsoid(c: V3, r: V3, nu = 10, nv = 7, yaw = 0, tilt = 0): void {
    const rows: number[][] = [];
    const yw = (yaw * Math.PI) / 180, cy = Math.cos(yw), sy = Math.sin(yw);
    const tl = (tilt * Math.PI) / 180, ct = Math.cos(tl), st = Math.sin(tl);
    const base = this.pos.length;
    for (let j = 0; j <= nv; j++) {
      const th = (j / nv) * Math.PI;
      for (let i = 0; i < nu; i++) {
        const ph = (i / nu) * Math.PI * 2;
        let n: V3 = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
        let p: V3 = [n[0] * r[0], n[1] * r[1], n[2] * r[2]];
        // tilt about X (nose down / back), then yaw about Y
        const tp = (q: V3): V3 => [q[0], q[1] * ct - q[2] * st, q[1] * st + q[2] * ct];
        const yp = (q: V3): V3 => [q[0] * cy + q[2] * sy, q[1], -q[0] * sy + q[2] * cy];
        p = yp(tp(p));
        n = norm(yp(tp([n[0] / r[0], n[1] / r[1], n[2] / r[2]])));
        this.pos.push(add(c, p)); this.nrm.push(n); this.uv.push([i / nu, j / nv]);
      }
    }
    const q = (j: number, i: number) => base + j * nu + (i % nu);
    const okTri = dot(cross(sub(this.pos[q(2, 0)], this.pos[q(1, 0)]), sub(this.pos[q(1, 1)], this.pos[q(1, 0)])), this.nrm[q(1, 0)]);
    // okTri > 0 means (a, d, b) is counter-clockwise seen from outside
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = q(j, i), b = q(j, i + 1), d = q(j + 1, i), e = q(j + 1, i + 1);
        if (okTri > 0) { if (j > 0) this.idx.push(a, d, b); if (j < nv - 1) this.idx.push(b, d, e); }
        else { if (j > 0) this.idx.push(a, b, d); if (j < nv - 1) this.idx.push(b, e, d); }
      }
    }
  }

  /** An upright cylinder or cone frustum (radius r0 at the bottom, r1 at the top), smooth sides. */
  cylinder(c: V3, r0: number, r1: number, h: number, n = 8, cap = true): void {
    const base = this.pos.length;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      const slope = (r0 - r1) / h;
      const nn = norm([x, slope, z]);
      this.pos.push([c[0] + x * r0, c[1] - h / 2, c[2] + z * r0], [c[0] + x * r1, c[1] + h / 2, c[2] + z * r1]);
      this.nrm.push(nn, nn); this.uv.push([i / n, 0], [i / n, 1]);
    }
    for (let i = 0; i < n; i++) {
      const a = base + i * 2, b = a + 1, d = a + 2, e = a + 3;
      this.idx.push(a, b, d, b, e, d);
    }
    if (cap) {
      for (const top of [false, true]) {
        const r = top ? r1 : r0, y = c[1] + (top ? h / 2 : -h / 2);
        if (r <= 0) continue;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
          const A: V3 = [c[0], y, c[2]], B: V3 = [c[0] + Math.cos(a0) * r, y, c[2] + Math.sin(a0) * r], C: V3 = [c[0] + Math.cos(a1) * r, y, c[2] + Math.sin(a1) * r];
          this.tri(A, B, C, [0, top ? 1 : -1, 0]);
        }
      }
    }
  }

  bounds(): [V3, V3] {
    const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (const p of this.pos) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    return [lo, hi];
  }

  translate(d: V3): void { this.pos = this.pos.map((p) => add(p, d)); }

  /** The mesh as objects (split in pieces under `max` vertices, in case a mesh limit exists). */
  build(options: ObjectOptions = {}, max = 60000): Object3D[] {
    if (this.idx.length === 0) return [];
    const out: Object3D[] = [];
    // Split triangles into chunks.
    const chunks: { pos: V3[]; nrm: V3[]; uv: UV[]; idx: number[] }[] = [];
    let cur = { pos: [] as V3[], nrm: [] as V3[], uv: [] as UV[], idx: [] as number[] };
    const map = new Map<number, number>();
    for (let t = 0; t < this.idx.length; t += 3) {
      if (cur.pos.length > max - 3) { chunks.push(cur); cur = { pos: [], nrm: [], uv: [], idx: [] }; map.clear(); }
      for (let k = 0; k < 3; k++) {
        const i = this.idx[t + k];
        let j = map.get(i);
        if (j === undefined) { j = cur.pos.length; cur.pos.push(this.pos[i]); cur.nrm.push(this.nrm[i]); cur.uv.push(this.uv[i]); map.set(i, j); }
        cur.idx.push(j);
      }
    }
    chunks.push(cur);
    chunks.forEach((c, n) => {
      const mesh = customMesh({ positions: c.pos, indices: c.idx, normals: c.nrm, uvs: c.uv });
      const [lo, hi] = mesh.bounds;
      const id = options.id && chunks.length > 1 ? `${options.id}.${n}` : options.id;
      out.push(shape(mesh, { lint: false, ...options, ...(id ? { id } : {}), position: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] }));
    });
    return out;
  }
}

/** Deterministic random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

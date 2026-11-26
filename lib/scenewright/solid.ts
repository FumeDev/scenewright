/**
 * Solid modelling: shapes described as solids (what is inside), combined with smooth blends,
 * cut, shelled, and turned into closed meshes; and what a modeller needs to work with the
 * surfaces it builds — closest points and ray hits, shape checks, shading bakes.
 *
 * Why solids: a model assembled from separate surfaces (lofts, plates, tubes) has seams where
 * they meet, gaps a free camera can see through, and hard corners where they intersect. A solid
 * built with `union(…, { blend })` is one closed skin with a real fillet at every joint, and
 * `subtract` makes real openings (an intake, a cockpit) instead of dark lids.
 *
 *   const body = union([solidOf(chassis), solidOf(sidepod), capsule([0, 0.6, 0.3], [0, 0.8, -0.2], 0.03)], { blend: 0.05 });
 *   const shell = subtract(body, [ellipsoid([0, 0.6, 0], [0.2, 0.08, 0.45])], { blend: 0.02 });
 *   const car = solidShape(shell, { cell: 0.004, color: "#111", material: "glossy" });
 *
 * Meshing runs in the engine (all cores) at script time, on a grid of `cell` meters: the finest
 * detail kept is about two cells, so parts thinner than that (a wing, a plate) are better left
 * as their own meshes beside the solid. A 5 m car body at 4 mm takes a few seconds.
 */
import { customMesh, shape, type Mesh, type Object3D, type ObjectOptions } from "scenewright/stage";

declare const __sw: {
  solid(json: string, cell: number, tolerance: number): string;
  surface(json: string): number;
  query(id: number, json: string): string;
  checkParts(json: string, angle: number): string;
  bake(json: string): string;
  log(msg: string): void;
};

type V3 = [number, number, number];

/** A solid: plain data (a tree of shapes and operations), meshed by solidMesh()/solidShape(). */
export type Solid =
  | { op: "mesh"; vertices: number[]; indices: number[] }
  | { op: "sphere"; center: V3; radius: number }
  | { op: "box"; center: V3; half: V3; radius: number }
  | { op: "capsule"; a: V3; b: V3; radius: number }
  | { op: "ellipsoid"; center: V3; radii: V3 }
  | { op: "union" | "intersect"; items: Solid[]; blend: number }
  | { op: "subtract"; from: Solid; items: Solid[]; blend: number }
  | { op: "offset"; item: Solid; by: number }
  | { op: "shell"; item: Solid; thickness: number };

// ---------------------------------------------------------------- shapes

/** A closed mesh (or a 3D object, where it stands) as a solid. It must be closed: no holes. */
export function solidOf(x: Mesh | Object3D): Solid {
  const m = "type" in x && x.type === "object3d" ? worldMesh(x) : (x as Mesh);
  const p = packed(m);
  return { op: "mesh", vertices: p.vertices as unknown as number[], indices: p.indices as unknown as number[] };
}
/** A ball. */
export function ball(center: V3, radius: number): Solid {
  return { op: "sphere", center, radius };
}
/** A box `size` [w, h, d] centered on `center`, its edges rounded by `radius`. */
export function block(center: V3, size: V3, radius = 0): Solid {
  return { op: "box", center, half: [size[0] / 2, size[1] / 2, size[2] / 2], radius };
}
/** A rod with round ends from a to b. */
export function capsule(a: V3, b: V3, radius: number): Solid {
  return { op: "capsule", a, b, radius };
}
/** An ellipsoid with half-sizes `radii`. */
export function ellipsoid(center: V3, radii: V3): Solid {
  return { op: "ellipsoid", center, radii };
}

// ---------------------------------------------------------------- operations

/** Everything in any of them. `blend` (meters) melts them together with a fillet that size. */
export function union(items: Solid[], options: { blend?: number } = {}): Solid {
  return { op: "union", items, blend: options.blend ?? 0 };
}
/** Only what is in all of them. */
export function intersect(items: Solid[], options: { blend?: number } = {}): Solid {
  return { op: "intersect", items, blend: options.blend ?? 0 };
}
/** `from` with the `cutters` cut out of it; `blend` rounds the cut's edges. */
export function subtract(from: Solid, cutters: Solid[], options: { blend?: number } = {}): Solid {
  return { op: "subtract", from, items: cutters, blend: options.blend ?? 0 };
}
/** Grown outward by `by` meters (negative shrinks). Growing rounds every edge by `by`. */
export function offset(item: Solid, by: number): Solid {
  return { op: "offset", item, by };
}
/** Only a skin `thickness` thick around the surface (half inside, half out): a hollow part. */
export function shell(item: Solid, thickness: number): Solid {
  return { op: "shell", item, thickness };
}

// ---------------------------------------------------------------- meshing

/** Decode base64 to bytes (QuickJS has no atob). */
function bytesOf(b64: string): Uint8Array {
  const table = new Uint8Array(128);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < abc.length; i++) table[abc.charCodeAt(i)] = i;
  let pad = 0;
  while (b64.length - 1 - pad >= 0 && b64[b64.length - 1 - pad] === "=") pad++;
  const out = new Uint8Array((b64.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < b64.length; i += 4) {
    const n = (table[b64.charCodeAt(i)] << 18) | (table[b64.charCodeAt(i + 1)] << 12) | (table[b64.charCodeAt(i + 2)] << 6) | table[b64.charCodeAt(i + 3)];
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
/** Encode 32-bit numbers as base64 (big meshes go to the engine this way: JSON text of millions of numbers is too long). */
function b64of(values: ArrayLike<number>, kind: "f32" | "u32"): string {
  const typed = kind === "f32" ? Float32Array.from(values) : Uint32Array.from(values);
  const bytes = new Uint8Array(typed.buffer);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const parts: string[] = [];
  let line = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    line += abc[(n >> 18) & 63] + abc[(n >> 12) & 63] + (i + 1 < bytes.length ? abc[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? abc[n & 63] : "=");
    if (line.length > 65536) { parts.push(line); line = ""; }
  }
  parts.push(line);
  return parts.join("");
}
/** A mesh as the engine takes it. */
function packed(m: Mesh, name?: string) {
  return { name, vertices: b64of(m.vertices, "f32"), indices: b64of(m.indices, "u32") };
}
const f32s = (b64: string) => new Float32Array(bytesOf(b64).buffer);
const u32s = (b64: string) => new Uint32Array(bytesOf(b64).buffer);

/**
 * Mesh a solid: a closed, smooth-shaded mesh. `cell` meters is the grid size (default 5 mm).
 * The mesh is then thinned where the surface is flat or gently curved, as long as the surface
 * moves less than `tolerance` meters (default a tenth of a cell; 0 keeps every grid triangle).
 */
export function solidMesh(s: Solid, options: { cell?: number; tolerance?: number } = {}): Mesh {
  const cell = options.cell ?? 0.005;
  const out = JSON.parse(__sw.solid(JSON.stringify(s), cell, options.tolerance ?? -1));
  if (out.seconds > 5) __sw.log(`solid: ${out.vertices} vertices in ${out.seconds.toFixed(1)} s (cell ${cell * 1000} mm)`);
  const p = f32s(out.positions), n = f32s(out.normals), idx = u32s(out.indices);
  const positions: V3[] = [], normals: V3[] = [];
  for (let i = 0; i < p.length; i += 3) {
    positions.push([p[i], p[i + 1], p[i + 2]]);
    normals.push([n[i], n[i + 1], n[i + 2]]);
  }
  return customMesh({ positions, normals, indices: Array.from(idx) });
}

/** A solid as a 3D object, placed where it was built (its coordinates are the scene's). */
export function solidShape(s: Solid, options: ObjectOptions & { cell?: number; tolerance?: number } = {}): Object3D {
  const { cell, tolerance, ...rest } = options;
  const mesh = solidMesh(s, { cell, tolerance });
  const [lo, hi] = mesh.bounds;
  return shape(mesh, { ...rest, position: rest.position ?? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] });
}

// ---------------------------------------------------------------- where things are

function turn(v: V3, deg: V3): V3 {
  const [rx, ry, rz] = deg.map((d) => (d * Math.PI) / 180);
  let [x, y, z] = v;
  [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
  return [x, y, z];
}

/** A still 3D object's meshes where they stand (its position, rotation, scale and offset applied), one per part. */
export function worldMeshes(obj: Object3D): { name: string; mesh: Mesh }[] {
  const o = obj.options;
  const still = (v: unknown) => v === undefined || typeof v === "number" || Array.isArray(v);
  if (![o.rotate, o.scale, o.offset].every(still)) throw new Error(`${o.id ?? "object"}: worldMeshes() needs a still object (no keyframed rotate, scale or offset)`);
  const k: V3 = typeof o.scale === "number" ? [o.scale, o.scale, o.scale] : Array.isArray(o.scale) ? (o.scale.length === 3 ? (o.scale as V3) : [o.scale[0], o.scale[0], o.scale[0]] as V3) : [1, 1, 1];
  const r = (o.rotate ?? [0, 0, 0]) as V3, shift = (o.offset ?? [0, 0, 0]) as V3;
  const sources = obj.parts ? obj.parts.map((p) => ({ name: p.name, mesh: p.mesh })) : [{ name: o.id ?? "object", mesh: obj.mesh }];
  return sources.map(({ name, mesh }) => {
    const v = mesh.vertices.slice();
    for (let i = 0; i < v.length; i += 8) {
      const p = turn([v[i] * k[0], v[i + 1] * k[1], v[i + 2] * k[2]], r);
      const n = turn([v[i + 4] / (k[0] || 1), v[i + 5] / (k[1] || 1), v[i + 6] / (k[2] || 1)], r);
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      for (let a = 0; a < 3; a++) {
        v[i + a] = p[a] + obj.position[a] + shift[a];
        v[i + 4 + a] = n[a] / l;
      }
    }
    let lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < v.length; i += 8) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], v[i + a]); hi[a] = Math.max(hi[a], v[i + a]); }
    return { name, mesh: { vertices: v, indices: mesh.indices, bounds: [lo, hi] as [V3, V3] } };
  });
}

/** All of an object's parts as one mesh, where it stands. */
export function worldMesh(obj: Object3D): Mesh {
  const all = worldMeshes(obj);
  if (all.length === 1) return all[0].mesh;
  const vertices: number[] = [], indices: number[] = [];
  let lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const { mesh } of all) {
    const base = vertices.length / 8;
    for (const x of mesh.vertices) vertices.push(x);
    for (const i of mesh.indices) indices.push(i + base);
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], mesh.bounds[0][a]); hi[a] = Math.max(hi[a], mesh.bounds[1][a]); }
  }
  return { vertices, indices, bounds: [lo, hi] };
}

/** A point on a surface: where, which way the surface faces there, how far it was. */
export interface SurfaceHit { point: V3; normal: V3; distance: number }

/** A surface prepared for questions about where things are on it (see `surface()`). */
export interface Surface {
  /** The closest point on the surface to p (null if none within `limit` meters). */
  closest(p: V3, limit?: number): SurfaceHit | null;
  /** Many at once (much faster than one by one). */
  closestMany(points: V3[], limit?: number): (SurfaceHit | null)[];
  /** Where a ray from `origin` along `direction` first meets the surface (null if it misses). */
  raycast(origin: V3, direction: V3, far?: number): SurfaceHit | null;
  raycastMany(rays: [V3, V3][], far?: number): (SurfaceHit | null)[];
  /** Whether a point is inside (for a closed surface). */
  inside(p: V3): boolean;
  /**
   * Lay points onto the surface along a direction (a decal, a row of fasteners): each point is
   * moved along `direction` until it meets the surface, then lifted `lift` meters off it along
   * its normal. Points whose ray misses keep their place (and `sw shape` shows them: keep a
   * decal inside the surface's outline).
   */
  project(points: V3[], direction: V3, lift?: number): V3[];
}

/**
 * Prepare a mesh or a 3D object (where it stands) for questions: the closest point, ray hits,
 * inside or out. Use it to put details exactly on bodywork — decals, fasteners, mirrors, winglets.
 *
 *   const body = surface(chassis);
 *   const at = body.raycast([0.5, 0.6, -1.1], [-1, 0, 0]);   // the point on the side at that height
 */
export function surface(x: Mesh | Object3D): Surface {
  const m = "type" in x && x.type === "object3d" ? worldMesh(x) : (x as Mesh);
  const id = __sw.surface(JSON.stringify(packed(m)));
  const ask = (q: object) => JSON.parse(__sw.query(id, JSON.stringify(q)));
  const s: Surface = {
    closest: (p, limit) => ask({ closest: [p], limit }).closest[0],
    closestMany: (points, limit) => ask({ closest: points, limit }).closest,
    raycast: (o, d, far) => ask({ rays: [[o, d]], far }).rays[0],
    raycastMany: (rays, far) => ask({ rays, far }).rays,
    inside: (p) => ask({ inside: [p] }).inside[0],
    project: (points, direction, lift = 0.0015) => {
      // Start each ray well behind the point (so a point already sunk under the surface comes out).
      const l = Math.hypot(...direction) || 1, d: V3 = [direction[0] / l, direction[1] / l, direction[2] / l];
      const back = 0.5;
      const hits = s.raycastMany(points.map((p) => [[p[0] - d[0] * back, p[1] - d[1] * back, p[2] - d[2] * back], d] as [V3, V3]), 2);
      return points.map((p, i) => {
        const h = hits[i];
        if (!h) return p;
        const n = h.normal[0] * d[0] + h.normal[1] * d[1] + h.normal[2] * d[2] > 0 ? h.normal.map((c) => -c) : h.normal;
        return [h.point[0] + n[0] * lift, h.point[1] + n[1] * lift, h.point[2] + n[2] * lift] as V3;
      });
    },
  };
  return s;
}

// ---------------------------------------------------------------- checks

/** What checkShape() found in one part. */
export interface PartCheck {
  name: string;
  triangles: number;
  /** Edges with a face on one side only: holes a camera can see into. */
  openEdges: number;
  holeAt: V3[];
  nonManifold: number;
  /** A closed part whose normals point inward (it shades inside out): its triangle count; 0 when fine. */
  inverted: number;
  /** Smooth-shaded edges bending more than the facet angle: visible faceting. */
  faceted: number;
  worstFacet: number;
  facetAt: V3 | null;
  /** Share of this part's vertices inside another (closed) part: sunk, hidden, or poking through. */
  sunk: number;
  sunkIn: string | null;
}

/**
 * Check the shape of an object's parts (or several objects): holes a camera can see into,
 * inside-out faces, visible faceting, parts sunk inside others. Returns one entry per part, and
 * with `log` (default true) prints the problems.
 *
 * Thin parts that are open by design (a decal sheet, a single-sided panel) report holes; that is
 * expected — what matters is a hole where the inside of something would show.
 */
export function checkShape(objects: Object3D | Object3D[], options: { facet?: number; log?: boolean } = {}): PartCheck[] {
  const list = (Array.isArray(objects) ? objects : [objects]).flatMap((o) => worldMeshes(o));
  const report: PartCheck[] = JSON.parse(__sw.checkParts(JSON.stringify(list.map(({ name, mesh }) => packed(mesh, name))), options.facet ?? 20));
  if (options.log ?? true) {
    const at = (p: V3 | null | undefined) => (p ? `[${p.map((c) => c.toFixed(3)).join(", ")}]` : "");
    for (const r of report) {
      const bad: string[] = [];
      if (r.openEdges) bad.push(`${r.openEdges} open edges (holes) near ${r.holeAt.slice(0, 2).map(at).join(" ")}`);
      if (r.nonManifold) bad.push(`${r.nonManifold} edges shared by 3+ faces`);
      if (r.inverted) bad.push("normals point inward (shades inside out)");
      if (r.faceted) bad.push(`${r.faceted} faceted edges (worst ${r.worstFacet.toFixed(0)}° at ${at(r.facetAt)})`);
      if (r.sunk > 0.5) bad.push(`${Math.round(r.sunk * 100)}% inside ${r.sunkIn}`);
      __sw.log(`shape ${r.name} (${r.triangles} triangles): ${bad.length ? bad.join("; ") : "ok"}`);
    }
  }
  return report;
}

// ---------------------------------------------------------------- shading bakes

/**
 * Bake per-vertex shading facts into a mesh's texture coordinates, for surface() shaders:
 *   pt.uv.x — how open the point is (1 open sky, 0 enclosed): crevices and joints come out dark,
 *             the place for dust, dirt, darker grime, less gloss.
 *   pt.uv.y — how curved it is (1/m, convex positive): edges and ridges are high, the place
 *             for edge highlights and worn paint; hollows are negative.
 * `occluders` are other meshes (or objects) that shelter it. The mesh's own uv are replaced, so
 * bake meshes that do not need theirs (bodywork painted by position, not by a picture).
 */
export function bake(x: Mesh | Object3D, options: { occluders?: (Mesh | Object3D)[]; rays?: number; reach?: number } = {}): Mesh {
  const mesh = "type" in x && x.type === "object3d" ? worldMesh(x) : (x as Mesh);
  const occ = (options.occluders ?? []).map((o) => ("type" in o && o.type === "object3d" ? worldMesh(o) : (o as Mesh)));
  const out = JSON.parse(__sw.bake(JSON.stringify({ ...packed(mesh), occluders: occ.map((m) => packed(m)), rays: options.rays ?? 48, reach: options.reach ?? 0.4 })));
  const open = f32s(out.open), curv = f32s(out.curvature);
  const v = mesh.vertices.slice();
  for (let i = 0; i < open.length; i++) {
    v[i * 8 + 3] = open[i];
    v[i * 8 + 7] = curv[i];
  }
  return { vertices: v, indices: mesh.indices, bounds: mesh.bounds };
}

/**
 * Scenewright 3D stage: meshes, a camera, lights, physically based materials, shadows.
 *
 * Like the rest of the standard library, none of this is built into the engine. A stage is a
 * handful of core nodes — buffers holding vertices, `draw` kernels with a depth buffer — and
 * one WGSL library (STAGE_WGSL below) that every object's kernel shares. Copy it, change it,
 * or write a different renderer on the same nodes.
 *
 * Space: meters, +Y up, +X right, +Z toward the viewer at azimuth 0. Angles are degrees.
 */
import {
  buffer, depthOf, draw, image, key, measure, overridable, firstSample, hardwareRays, isSampled, readModel, registerElement, registerStage, renderQuality, renderTier, rgb, scriptStack, text, timeOrigin, uid, vector, video, videoInfo,
  type Buf, type ColorInput, type Kernel, type Sampled, type Signal, type Tex,
} from "scenewright";
import { SURFACE_WGSL, pathtrace, remember, type FogOptions, type TraceItem, type TraceResult } from "scenewright/trace";

export { passes } from "scenewright/trace";

// ---------------------------------------------------------------- meshes

/** Triangle mesh: 8 numbers per vertex (x, y, z, u, nx, ny, nz, v) and triangle indices. */
export interface Mesh {
  vertices: number[];
  indices: number[];
  /** Bounding box [min, max] in meters. */
  bounds: [[number, number, number], [number, number, number]];
}

type V3 = [number, number, number];

function finish(pos: V3[], nrm: V3[], uv: [number, number][], indices: number[]): Mesh {
  const vertices: number[] = [];
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    const p = pos[i], n = nrm[i], t = uv[i] ?? [0, 0];
    vertices.push(p[0], p[1], p[2], t[0], n[0], n[1], n[2], t[1]);
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[k]);
      max[k] = Math.max(max[k], p[k]);
    }
  }
  return { vertices, indices, bounds: [min, max] };
}

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/**
 * A mesh from your own data. `positions` are [x, y, z] points and `indices` list triangles
 * (counter-clockwise seen from outside). Normals are computed if you leave them out.
 */
export function customMesh(data: { positions: V3[]; indices: number[]; normals?: V3[]; uvs?: [number, number][] }): Mesh {
  const { positions, indices } = data;
  let normals = data.normals;
  if (!normals) {
    const acc: V3[] = positions.map(() => [0, 0, 0]);
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const [a, b, c] = [positions[indices[i]], positions[indices[i + 1]], positions[indices[i + 2]]];
      const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n: V3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      for (const k of [indices[i], indices[i + 1], indices[i + 2]]) for (let j = 0; j < 3; j++) acc[k][j] += n[j];
    }
    normals = acc.map(norm);
  }
  return finish(positions, normals, data.uvs ?? positions.map(() => [0, 0] as [number, number]), indices);
}

/**
 * A box, optionally with rounded edges. `size` is [width (X), height (Y), depth (Z)].
 * `soft` (0–1) makes it a cushion: each face swells outward, most in its middle, as stuffing
 * pushes on cloth. The result is scaled back so the box still measures exactly `size`.
 */
export function boxMesh(size: V3, radius = 0, soft = 0): Mesh {
  const h: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const r = Math.min(radius, h[0], h[1], h[2]);
  const swell = Math.max(0, Math.min(1, soft));
  // Grid positions along one in-plane axis of half-size H. A face owns half of each rounded edge
  // (0°–45° of the quarter circle); those points are spaced evenly in angle, so the curve is
  // smooth however large the face is next to the radius. Evenly spaced points across the whole
  // face (as before) left a 10 cm curve on an 86 cm face with one or two points: a flat bevel.
  const ARC = 8;
  const along = (H: number): number[] => {
    const flat = H - r, out: number[] = [];
    const across = swell > 0 ? Math.max(2, Math.round(16 * flat / Math.max(...h))) : 1;
    if (r > 0) for (let k = ARC; k >= 1; k--) out.push(-(flat + r * Math.tan((k / ARC) * Math.PI / 4)));
    for (let i = 0; i <= across; i++) out.push(-flat + (2 * flat * i) / across);
    if (r > 0) for (let k = 1; k <= ARC; k++) out.push(flat + r * Math.tan((k / ARC) * Math.PI / 4));
    return out.filter((v, i) => i === 0 || Math.abs(v - out[i - 1]) > 1e-9);
  };
  const bump = (x: number) => { const c = Math.max(0, 1 - x * x); return c * c; }; // flat where faces meet
  // The point of face (axis, sign) at in-plane coordinates a (along ua) and b (along va).
  const at = (axis: number, sign: number, ua: number, va: number, a: number, b: number): V3 => {
    const p: V3 = [0, 0, 0];
    p[axis] = sign * h[axis];
    p[ua] = a;
    p[va] = b;
    if (r > 0) {
      // Pull the point onto the rounded surface: clamp to the inner box, push out by r.
      const inner: V3 = [Math.max(-h[0] + r, Math.min(h[0] - r, p[0])), Math.max(-h[1] + r, Math.min(h[1] - r, p[1])), Math.max(-h[2] + r, Math.min(h[2] - r, p[2]))];
      const d = norm([p[0] - inner[0], p[1] - inner[1], p[2] - inner[2]]);
      for (let k = 0; k < 3; k++) p[k] = inner[k] + d[k] * r;
    }
    if (swell > 0) p[axis] += sign * swell * 0.5 * Math.min(h[ua], h[va]) * bump(a / h[ua]) * bump(b / h[va]);
    return p;
  };
  const pos: V3[] = [], nrm: V3[] = [], uv: [number, number][] = [], idx: number[] = [];
  // Each face: an axis (0,1,2), a sign, and the two in-plane axes ordered so winding is CCW from outside.
  const faces: [number, number, number, number][] = [[0, 1, 2, 1], [0, -1, 1, 2], [1, 1, 0, 2], [1, -1, 2, 0], [2, 1, 1, 0], [2, -1, 0, 1]];
  for (const [axis, sign, ua, va] of faces) {
    const base = pos.length;
    const us = along(h[ua]), vs = along(h[va]);
    for (let j = 0; j < vs.length; j++) {
      for (let i = 0; i < us.length; i++) {
        const a = us[i] * sign, b = vs[j];
        pos.push(at(axis, sign, ua, va, a, b));
        // The normal from the surface itself: the cross product of its two slopes.
        const e = 1e-5 * Math.max(...h);
        const pa0 = at(axis, sign, ua, va, a - e, b), pa1 = at(axis, sign, ua, va, a + e, b);
        const pb0 = at(axis, sign, ua, va, a, b - e), pb1 = at(axis, sign, ua, va, a, b + e);
        const du: V3 = [pa1[0] - pa0[0], pa1[1] - pa0[1], pa1[2] - pa0[2]], dv: V3 = [pb1[0] - pb0[0], pb1[1] - pb0[1], pb1[2] - pb0[2]];
        let n = norm([du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]]);
        if (n[axis] * sign < 0) n = [-n[0], -n[1], -n[2]];
        nrm.push(n);
        uv.push([(us[i] / h[ua] + 1) / 2, 1 - (vs[j] / h[va] + 1) / 2]);
      }
    }
    const nu = us.length;
    for (let j = 0; j + 1 < vs.length; j++) {
      for (let i = 0; i + 1 < nu; i++) {
        const a = base + j * nu + i, b = a + 1, c = a + nu, d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }
  }
  if (swell > 0) {
    // Swelling made it larger: scale it back to `size` (normals scale by the inverse).
    const m = [0, 1, 2].map((k) => Math.max(...pos.map((p) => Math.abs(p[k]))));
    const s = m.map((v, k) => h[k] / v);
    for (const p of pos) for (let k = 0; k < 3; k++) p[k] *= s[k];
    for (let i = 0; i < nrm.length; i++) nrm[i] = norm([nrm[i][0] / s[0], nrm[i][1] / s[1], nrm[i][2] / s[2]]);
  }
  const m = finish(pos, nrm, uv, idx);
  m.bounds = [[-h[0], -h[1], -h[2]], [h[0], h[1], h[2]]];
  return m;
}

/** A sphere. */
export function sphereMesh(radius: number, segments = 48): Mesh {
  const rings = Math.max(8, Math.round(segments / 2));
  const pos: V3[] = [], nrm: V3[] = [], uv: [number, number][] = [], idx: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const phi = (j / rings) * Math.PI;
    for (let i = 0; i <= segments; i++) {
      const th = (i / segments) * Math.PI * 2;
      const n: V3 = [Math.sin(phi) * Math.sin(th), Math.cos(phi), Math.sin(phi) * Math.cos(th)];
      pos.push([n[0] * radius, n[1] * radius, n[2] * radius]);
      nrm.push(n);
      uv.push([i / segments, j / rings]);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * (segments + 1) + i, b = a + 1, c = a + segments + 1, d = c + 1;
      idx.push(a, c, d, a, d, b);
    }
  }
  return finish(pos, nrm, uv, idx);
}

/** An upright cylinder, or a cone when `topRadius` is 0. */
export function cylinderMesh(radius: number, height: number, segments = 48, topRadius = radius): Mesh {
  const pos: V3[] = [], nrm: V3[] = [], uv: [number, number][] = [], idx: number[] = [];
  const hy = height / 2;
  const slope = (radius - topRadius) / height;
  for (let i = 0; i <= segments; i++) {
    const th = (i / segments) * Math.PI * 2, s = Math.sin(th), c = Math.cos(th);
    const n = norm([s, slope, c]);
    pos.push([s * radius, -hy, c * radius], [s * topRadius, hy, c * topRadius]);
    nrm.push(n, n);
    uv.push([i / segments, 1], [i / segments, 0]);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, d, a, d, b);
  }
  for (const [y, r, ny] of [[-hy, radius, -1], [hy, topRadius, 1]] as [number, number, number][]) {
    if (r <= 0) continue;
    const center = pos.length;
    pos.push([0, y, 0]);
    nrm.push([0, ny, 0]);
    uv.push([0.5, 0.5]);
    for (let i = 0; i <= segments; i++) {
      const th = (i / segments) * Math.PI * 2;
      pos.push([Math.sin(th) * r, y, Math.cos(th) * r]);
      nrm.push([0, ny, 0]);
      uv.push([Math.sin(th) * 0.5 + 0.5, Math.cos(th) * 0.5 + 0.5]);
    }
    for (let i = 0; i < segments; i++) {
      if (ny > 0) idx.push(center, center + 1 + i, center + 2 + i);
      else idx.push(center, center + 2 + i, center + 1 + i);
    }
  }
  return finish(pos, nrm, uv, idx);
}

/**
 * A shape turned on a lathe: a profile of [radius, height] points swept around the vertical axis.
 * Go up the outside; for a hollow vessel come back down the inside:
 *
 *   latheMesh([[0, 0], [0.04, 0], [0.04, 0.12], [0.035, 0.12], [0.035, 0.008], [0, 0.008]])   // a drinking glass
 */
export function latheMesh(profile: [radius: number, height: number][], segments = 64): Mesh {
  if (!Array.isArray(profile) || profile.length < 2) throw new Error("latheMesh(): the profile needs at least two [radius, height] points");
  // A profile that encloses a solid (it closes on itself, or starts and ends on the axis) is
  // walked counter-clockwise in (radius, height), so its normals point out of the solid whichever
  // way it was written. (An open vessel's profile is kept as given: up the outside.)
  {
    const first = profile[0], last = profile[profile.length - 1];
    const closed = (Math.abs(first[0] - last[0]) < 1e-9 && Math.abs(first[1] - last[1]) < 1e-9) || (Math.abs(first[0]) < 1e-9 && Math.abs(last[0]) < 1e-9);
    if (closed) {
      let area = 0;
      for (let k = 0; k < profile.length; k++) {
        const a = profile[k], b = profile[(k + 1) % profile.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      if (area < 0) profile = profile.slice().reverse();
    }
  }
  const pos: V3[] = [], nrm: V3[] = [], uv: [number, number][] = [], idx: number[] = [];
  const n = profile.length;
  // A corner sharper than about 35° gets two normals, so edges stay crisp and curves stay smooth.
  const dir = (a: number, b: number): [number, number] => {
    const dr = profile[b][0] - profile[a][0], dy = profile[b][1] - profile[a][1], l = Math.hypot(dr, dy) || 1;
    return [dy / l, -dr / l];
  };
  const rings: { r: number; y: number; nr: number; ny: number; v: number }[] = [];
  const edgeStart: number[] = [];
  for (let k = 0; k < n - 1; k++) {
    const here = dir(k, k + 1);
    const before = k > 0 ? dir(k - 1, k) : here, after = k < n - 2 ? dir(k + 1, k + 2) : here;
    const blend = (a: [number, number], b: [number, number]): [number, number] => {
      if (a[0] * b[0] + a[1] * b[1] < 0.82) return a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    const n0 = blend(here, before), n1 = blend(here, after);
    edgeStart.push(rings.length);
    rings.push({ r: profile[k][0], y: profile[k][1], nr: n0[0], ny: n0[1], v: k / (n - 1) });
    rings.push({ r: profile[k + 1][0], y: profile[k + 1][1], nr: n1[0], ny: n1[1], v: (k + 1) / (n - 1) });
  }
  for (const ring of rings) {
    for (let j = 0; j <= segments; j++) {
      const th = (j / segments) * Math.PI * 2, sn = Math.sin(th), cs = Math.cos(th);
      pos.push([sn * ring.r, ring.y, cs * ring.r]);
      nrm.push(norm([sn * ring.nr, ring.ny, cs * ring.nr]));
      uv.push([j / segments, 1 - ring.v]);
    }
  }
  for (const start of edgeStart) {
    for (let j = 0; j < segments; j++) {
      const a = start * (segments + 1) + j, b = a + (segments + 1);
      idx.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  return finish(pos, nrm, uv, idx);
}

/** A ring lying flat (its hole points up). */
export function torusMesh(radius: number, tube: number, segments = 64): Mesh {
  const sides = Math.max(12, Math.round(segments / 3));
  const pos: V3[] = [], nrm: V3[] = [], uv: [number, number][] = [], idx: number[] = [];
  for (let j = 0; j <= segments; j++) {
    const th = (j / segments) * Math.PI * 2;
    for (let i = 0; i <= sides; i++) {
      const ph = (i / sides) * Math.PI * 2;
      const n: V3 = [Math.sin(th) * Math.cos(ph), Math.sin(ph), Math.cos(th) * Math.cos(ph)];
      pos.push([Math.sin(th) * radius + n[0] * tube, n[1] * tube, Math.cos(th) * radius + n[2] * tube]);
      nrm.push(n);
      uv.push([j / segments, i / sides]);
    }
  }
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < sides; i++) {
      const a = j * (sides + 1) + i, b = a + 1, c = a + sides + 1, d = c + 1;
      idx.push(a, c, d, a, d, b);
    }
  }
  return finish(pos, nrm, uv, idx);
}

/** A flat rectangle on the ground plane, facing up, split into `cells` × `cells` quads (for displacement). */
export function gridMesh(size: [number, number], cells = 1): Mesh {
  const pos: V3[] = [], nrm: V3[] = [], uv: [number, number][] = [], idx: number[] = [];
  for (let j = 0; j <= cells; j++) {
    for (let i = 0; i <= cells; i++) {
      pos.push([(i / cells - 0.5) * size[0], 0, (j / cells - 0.5) * size[1]]);
      nrm.push([0, 1, 0]);
      uv.push([i / cells, j / cells]);
    }
  }
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * (cells + 1) + i, b = a + 1, c = a + cells + 1, d = c + 1;
      idx.push(a, c, d, a, d, b);
    }
  }
  return finish(pos, nrm, uv, idx);
}

// ---------------------------------------------------------------- objects

export type MaterialName = "plastic" | "matte" | "metal" | "chrome" | "rubber" | "glossy" | "glass";

const MATERIALS: Record<MaterialName, { metallic: number; roughness: number; transmission?: number }> = {
  // Clear only when path-traced; the real-time renderer draws it as a glossy solid.
  glass: { metallic: 0, roughness: 0.03, transmission: 1 },
  plastic: { metallic: 0, roughness: 0.38 },
  glossy: { metallic: 0, roughness: 0.12 },
  matte: { metallic: 0, roughness: 0.85 },
  rubber: { metallic: 0, roughness: 0.65 },
  metal: { metallic: 1, roughness: 0.32 },
  chrome: { metallic: 1, roughness: 0.06 },
};

export interface InstanceRow {
  /** Position of this copy, meters (added to the object's own position). */
  pos: V3;
  /** Size multiplier. Default 1. */
  scale?: number;
  /** Turn about the vertical axis, degrees. */
  yaw?: number;
  /** Multiplies the base color (linear RGB). Default [1, 1, 1]. */
  tint?: V3;
}

export interface ObjectOptions {
  /** Name shown by `sw inspect` and used in checks. */
  id?: string;
  /** Rest on the ground at [x, z]. This is the default, at [0, 0]. */
  on?: [x: number, z: number];
  /** Or: put the CENTER of the object at [x, y, z]. */
  position?: V3;
  /** Offset in meters from the rest position: [dx, dy, dz]. Animate this for motion. */
  offset?: Signal;
  /** Degrees about [X, Y, Z]. Y is the vertical axis: animate it for a turntable spin. */
  rotate?: Signal;
  /** Size multiplier: a number or [sx, sy, sz]. */
  scale?: Signal;
  /** Base color. Default light grey. */
  color?: ColorInput | { keys: [number, number[], unknown][] };
  /** Surface type. Default "plastic". */
  material?: MaterialName;
  /** Override: 0 (mirror-smooth) to 1 (chalky). */
  roughness?: Signal;
  /** Override: 0 (non-metal) or 1 (metal). */
  metallic?: Signal;
  /** Light the surface gives off, linear RGB (values above 1 glow with bloom). */
  emissive?: Signal;
  /** Explicitly include or exclude this object from direct emitter sampling, e.g. when only a surface hook emits. */
  sampleEmission?: boolean;
  /** 0 (solid) to 1 (clear like glass; `color` tints what is seen through it). Only the path tracer shows it. */
  transmission?: Signal;
  /** Index of refraction for clear materials and highlights: 1.33 water, 1.5 glass (default), 2.4 diamond. */
  ior?: number;
  /**
   * 0 to 1: how much light passes through a thin surface and lights its far side, colored by it —
   * a leaf against the sun, paper, a lampshade. For surfaces without thickness.
   */
  translucency?: Signal;
  /**
   * Light going into the body and coming out elsewhere — wax, fruit, marble, skin: the distance in
   * meters it travels inside between changes of direction (0.002 dense fruit flesh, 0.01 wax or
   * marble, 0.03 milk-glass). Only the path tracer shows it; for closed shapes.
   */
  scatter?: number;
  /**
   * Your own WGSL for this object's surface and/or shape:
   *   fn surface(pt: SurfacePoint, base: Surface) -> Surface      // color, roughness… per pixel
   *   fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f   // move vertices
   *   fn scatter(pos: vec3f, t: f32) -> vec3f                     // move each instance (e.g. onto terrain)
   * Define any of them. Use `normals: "flat"` when displacing.
   */
  shader?: Kernel;
  /** "smooth" uses the mesh's normals; "flat" derives them from the rendered surface (use after displacing). */
  normals?: "smooth" | "flat";
  /** Default true. */
  castShadow?: boolean;
  /** Draw many copies in one go (scattering): one row per copy. */
  instances?: InstanceRow[];
  /**
   * 1 shows the object, 0 hides it (no fade — 3D objects are solid). To make something appear
   * at 2.5 s: `visible: key([0, 0], [2.5, 1, "step"])`.
   */
  visible?: Signal;
  /** `false` exempts the object from `sw check` rules. */
  lint?: boolean;
  /**
   * The point `scale` and `rotate` act about. "center" (default), or "base": the middle of the
   * bottom face — so a bar grows up from the floor with `scale: key([0, [1, 0.01, 1]], [1, [1, 1, 1]])`.
   */
  pivot?: "center" | "base";
}

/** One material's worth of an imported model. */
interface ModelPart { mesh: Mesh; name: string; color: V3; metallic: number; roughness: number; emissive: V3; transmission?: number; ior?: number; shader?: Kernel }

/** A 3D object: plain data. Placement helpers return modified copies. */
export interface Object3D {
  /** Support shape in mesh space for the motion checker. */
  round?: "cylinder" | "sphere";
  readonly type: "object3d";
  /** The geometry (for a model: its overall bounds). */
  readonly mesh: Mesh;
  /** Imported models: one mesh per material, moving as one object. */
  readonly parts?: ModelPart[];
  /** Where the mesh origin rests. */
  readonly position: V3;
  readonly options: ObjectOptions;
  /** simulated(): the buffer a compute kernel writes this object's vertices into. */
  readonly live?: Buf;
  /** With `live`: the most a vertex moves from the mesh, meters (for the path tracer). */
  readonly pad?: number;
}

function scale3(s: Signal | undefined): V3 {
  if (typeof s === "number") return [s, s, s];
  if (Array.isArray(s)) return s.length === 3 ? (s as V3) : [s[0], s[0], s[0]];
  return [1, 1, 1];
}

/** Move a mesh so its origin is the middle of its bottom face. */
function rebase(mesh: Mesh): Mesh {
  const [lo, hi] = mesh.bounds;
  const d: V3 = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  const vertices = mesh.vertices.slice();
  for (let i = 0; i < vertices.length; i += 8) {
    vertices[i] -= d[0];
    vertices[i + 1] -= d[1];
    vertices[i + 2] -= d[2];
  }
  return { vertices, indices: mesh.indices, bounds: [[lo[0] - d[0], 0, lo[2] - d[2]], [hi[0] - d[0], hi[1] - d[1], hi[2] - d[2]]] };
}

function object(mesh: Mesh, options: ObjectOptions): Object3D {
  if (options.pivot === "base") mesh = rebase(mesh);
  const k = scale3(options.scale);
  const [min, max] = mesh.bounds;
  let position: V3;
  if (options.position) {
    position = [options.position[0] - ((min[0] + max[0]) / 2) * k[0], options.position[1] - ((min[1] + max[1]) / 2) * k[1], options.position[2] - ((min[2] + max[2]) / 2) * k[2]];
  } else {
    const [x, z] = options.on ?? [0, 0];
    position = [x - ((min[0] + max[0]) / 2) * k[0], -min[1] * k[1], z - ((min[2] + max[2]) / 2) * k[2]];
  }
  return { type: "object3d", mesh, position, options };
}

/**
 * A box resting on the ground. `size` is [width, height, depth] in meters (or one number for a cube).
 * `radius` rounds its edges; `soft` (0–1) swells its faces like a stuffed cushion (0.3 a firm
 * seat, 0.6–1 a pillow) while keeping it `size` overall.
 */
export function box(options: ObjectOptions & { size?: V3 | number; radius?: number; soft?: number } = {}): Object3D {
  const { size = 1, radius = 0, soft = 0, ...rest } = options;
  return object(boxMesh(typeof size === "number" ? [size, size, size] : size, radius, soft), rest);
}

/** A sphere resting on the ground. */
export function sphere(options: ObjectOptions & { radius?: number } = {}): Object3D {
  const { radius = 0.5, ...rest } = options;
  return { ...object(sphereMesh(radius), rest), round: "sphere" };
}

/** An upright cylinder resting on the ground. */
export function cylinder(options: ObjectOptions & { radius?: number; height?: number } = {}): Object3D {
  const { radius = 0.5, height = 1, ...rest } = options;
  return { ...object(cylinderMesh(radius, height), rest), round: "cylinder" };
}

/** An upright cone resting on the ground. */
export function cone(options: ObjectOptions & { radius?: number; height?: number } = {}): Object3D {
  const { radius = 0.5, height = 1, ...rest } = options;
  return { ...object(cylinderMesh(radius, height, 48, 0), rest), round: "cylinder" };
}

/**
 * A lathe-turned object standing on the ground: vases, bottles, bowls, glasses, lamp shades.
 * `profile` is [radius, height] points going up the outside (and back down the inside if hollow).
 *
 *   lathe({ id: "glass", material: "glass", profile: [[0, 0], [0.04, 0], [0.04, 0.12], [0.035, 0.12], [0.035, 0.008], [0, 0.008]] })
 */
export function lathe(options: ObjectOptions & { profile: [radius: number, height: number][]; segments?: number }): Object3D {
  const { profile, segments, ...rest } = options;
  return { ...object(latheMesh(profile, segments), rest), round: "cylinder" };
}

/** A ring lying flat on the ground. `rotate: [90, 0, 0]` stands it up. */
export function torus(options: ObjectOptions & { radius?: number; tube?: number } = {}): Object3D {
  const { radius = 0.5, tube = 0.15, ...rest } = options;
  return { ...object(torusMesh(radius, tube), rest), round: "cylinder" };
}

/** A flat sheet lying on the ground: `size` is [width (X), depth (Z)]. `cells` subdivides it for `displace`. */
export function sheet(options: ObjectOptions & { size?: [number, number]; cells?: number } = {}): Object3D {
  const { size = [1, 1], cells = 1, ...rest } = options;
  return object(gridMesh(size, cells), rest);
}

/**
 * A 3D model file (.glb or .gltf): geometry and base colors, one draw per material.
 * `height` scales it to that many meters tall — do set it, since files come in any unit.
 * Textures and animations in the file are not used yet.
 *
 *   const chair = model("./media/chair.glb", { id: "chair", height: 0.9, on: [0, 0] });
 */
export function model(src: string, options: ObjectOptions & { height?: number } = {}): Object3D {
  const { height, ...rest } = options;
  const data = readModel(src);
  const [lo, hi] = data.bounds;
  const k = height ? height / Math.max(hi[1] - lo[1], 1e-9) : 1;
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const half: V3 = [((hi[0] - lo[0]) / 2) * k, ((hi[1] - lo[1]) / 2) * k, ((hi[2] - lo[2]) / 2) * k];
  const bounds: Mesh["bounds"] = [[-half[0], -half[1], -half[2]], half];
  const parts: ModelPart[] = data.parts.map((p) => {
    // Re-center on the model's middle and scale to the requested height.
    const v = p.vertices.slice();
    for (let i = 0; i < v.length; i += 8) {
      v[i] = (v[i] - c[0]) * k;
      v[i + 1] = (v[i + 1] - c[1]) * k;
      v[i + 2] = (v[i + 2] - c[2]) * k;
    }
    return { mesh: { vertices: v, indices: p.indices, bounds }, name: p.name, color: p.color.slice(0, 3) as V3, metallic: p.metallic, roughness: p.roughness, emissive: p.emissive.slice(0, 3) as V3 };
  });
  const placed = object({ vertices: [], indices: [], bounds }, rest);
  // With pivot "base" the placeholder mesh was re-based; move the real parts the same way.
  return { ...placed, parts: rest.pivot === "base" ? parts.map((p) => ({ ...p, mesh: { ...rebase(p.mesh), bounds: placed.mesh.bounds } })) : parts };
}

function pullsFocus(focus: unknown): boolean {
  if (isSampled(focus)) return focus.dims === 3;
  const keys = focus && typeof focus === "object" && !Array.isArray(focus) ? (focus as { keys?: unknown[] }).keys : undefined;
  return Array.isArray(keys) && Array.isArray((keys[0] as unknown[])?.[1]);
}

/**
 * A focus pull: the sharp plane travels from one object to another.
 *   camera: orbit({ …, blur: 0.05, focus: focusPull([0, ring], [1.5, ring], [4, mug]) })
 * Each entry is [time, object or point, ease].
 */
export function focusPull(...stops: [time: number, what: Object3D | V3, ease?: string][]): Signal {
  if (stops.length === 0) throw new Error("focusPull(): give at least one [time, object] stop");
  return {
    keys: stops.map(([t, what, ease]) => {
      const point = Array.isArray(what) ? what : (what as Object3D)?.type === "object3d" ? bounds3(what as Object3D).center : null;
      if (!point) throw new Error("focusPull(): each stop is [time, object] or [time, [x, y, z]]");
      return [t + timeOrigin(), point, ease ?? "inOutSine"];
    }),
  } as unknown as Signal;
}

/**
 * How bright to make a light-giving object so that what it lights is well exposed.
 * `emissive` is brightness per unit of surface, so a small lamp must be far brighter than a big
 * panel to light a scene equally. Give the lamp's size and how far its subject is:
 *
 *   sphere({ radius: 0.03, emissive: lightFor("#ffb070", { radius: 0.03, distance: 0.6 }) })   // a small bulb
 *   box({ size: [2, 1, 0.05], emissive: lightFor("#ffffff", { area: 2, distance: 3, level: 0.5 }) })   // a softbox as fill
 *
 * `level` 1 lights the subject about as strongly as the default studio key light.
 */
export function lightFor(color: ColorInput, options: { radius?: number; area?: number; distance: number; level?: number }): V3 {
  const { radius, area, distance, level = 1 } = options;
  if (!(distance > 0) || (radius === undefined && area === undefined)) throw new Error("lightFor(): give `distance` and either `radius` (a ball) or `area` (a panel's surface in m²)");
  // Light arriving at the subject ≈ brightness × the lamp's apparent area ÷ distance².
  const seen = area ?? Math.PI * radius! * radius!;
  const brightness = (3 * level * distance * distance) / seen;
  const c = rgb(color), l = Math.max(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], 1e-3);
  return [(c[0] / l) * brightness, (c[1] / l) * brightness, (c[2] / l) * brightness];
}

function resolutionOf(r: number | undefined): number {
  if (r === undefined) return 1;
  if (!(r >= 0.1 && r <= 1)) throw new Error(`stage(): resolution is a fraction of the video size, 0.1 to 1 (0.5 traces a quarter of the pixels), got ${r}`);
  return r;
}

const tightened = new Map<Mesh, Mesh>();

/** The same mesh with bounds measured from its own vertices. */
function tight(mesh: Mesh): Mesh {
  let out = tightened.get(mesh);
  if (!out) {
    const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.vertices.length; i += 8) {
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], mesh.vertices[i + a]);
        hi[a] = Math.max(hi[a], mesh.vertices[i + a]);
      }
    }
    out = { vertices: mesh.vertices, indices: mesh.indices, bounds: [lo, hi] };
    tightened.set(mesh, out);
  }
  return out;
}

/** Every copy of an instanced object baked into one mesh (for renderers that cannot instance). */
function scattered(mesh: Mesh, rows: InstanceRow[], scale: V3, turn: V3): Mesh {
  const per = mesh.vertices.length / 8;
  if (rows.length * mesh.indices.length > 6_000_000) throw new Error(`stage(): ${rows.length} copies of a ${mesh.indices.length / 3}-triangle mesh is too much geometry to trace; use a simpler mesh or fewer copies`);
  const vertices: number[] = new Array(rows.length * mesh.vertices.length);
  const indices: number[] = new Array(rows.length * mesh.indices.length);
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  rows.forEach((row, r) => {
    const k = row.scale ?? 1, yaw: V3 = [0, row.yaw ?? 0, 0];
    for (let i = 0; i < per; i++) {
      const v = mesh.vertices, o = i * 8, w = (r * per + i) * 8;
      const p = rotate3(rotate3([v[o] * scale[0], v[o + 1] * scale[1], v[o + 2] * scale[2]], turn), yaw);
      const n = rotate3(rotate3([v[o + 4] / (scale[0] || 1), v[o + 5] / (scale[1] || 1), v[o + 6] / (scale[2] || 1)], turn), yaw);
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      for (let a = 0; a < 3; a++) {
        vertices[w + a] = p[a] * k + row.pos[a];
        vertices[w + 4 + a] = n[a] / len;
        lo[a] = Math.min(lo[a], vertices[w + a]);
        hi[a] = Math.max(hi[a], vertices[w + a]);
      }
      vertices[w + 3] = v[o + 3];
      vertices[w + 7] = v[o + 7];
    }
    for (let i = 0; i < mesh.indices.length; i++) indices[r * mesh.indices.length + i] = mesh.indices[i] + r * per;
  });
  return { vertices, indices, bounds: [lo, hi] };
}

function isStatic(s: Signal | undefined): boolean {
  return s === undefined || typeof s === "number" || typeof s === "string" || Array.isArray(s);
}

function rotate3(v: V3, deg: V3): V3 {
  const [rx, ry, rz] = deg.map((d) => (d * Math.PI) / 180);
  let [x, y, z] = v;
  [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];   // roll (Z)
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];   // tilt (X)
  [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];  // turn (Y)
  return [x, y, z];
}

/**
 * Several objects welded into ONE: a trophy from a cone and a ball, a buoy, a lamp. Build and
 * place the pieces first (onTopOf, beside…); the group then moves, turns, scales, hides, is
 * followed by labels and is checked as a single object. Each piece keeps its own color and material.
 *
 *   const stem = cone({ radius: 0.3, height: 0.6, color: "#d4af37", material: "metal" });
 *   const cup  = onTopOf(stem, sphere({ radius: 0.25, color: "#d4af37", material: "metal" }));
 *   const trophy = onTopOf(block, group3d([stem, cup], { id: "trophy", offset: key([2, [0, 3, 0]], [2.8, [0, 0, 0], "outBounce"]) }));
 *
 * Without `on`/`position` the group stays where its pieces were placed. Animate the group, not
 * the pieces: pieces must be still (no keyframes or instances of their own). A piece may keep its
 * own `surface()` shader; inside it, `pt.local` is in the group's coordinates.
 */
export function group3d(pieces: Object3D[], options: ObjectOptions = {}): Object3D {
  if (!Array.isArray(pieces) || pieces.length === 0) throw new Error("group3d(): needs at least one object, e.g. group3d([stem, cup], { id: \"trophy\" })");
  const parts: ModelPart[] = [];
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  pieces.forEach((piece, n) => {
    if (piece?.type !== "object3d") throw new Error("group3d(): every piece must be a 3D object (box(), sphere(), model(), another group3d()…)");
    const o = piece.options, name = o.id ?? `piece ${n + 1}`;
    for (const key of ["offset", "rotate", "scale", "color", "roughness", "metallic", "emissive", "visible"] as const) {
      if (!isStatic(o[key] as Signal | undefined)) throw new Error(`group3d(): ${name} animates \`${key}\`. Pieces of a group must be still — put the animation on the group itself`);
    }
    if (o.instances) throw new Error(`group3d(): ${name} has its own instances, which a group cannot carry. Keep it as a separate object`);
    // A piece keeps its own surface() — wood grain on the legs, fabric on the seat. Shape hooks
    // cannot be kept: the piece's vertices are baked into the group's.
    if (o.shader && /\bfn\s+(displace|scatter)\s*\(/.test(o.shader.code)) throw new Error(`group3d(): ${name} has a \`displace\` or \`scatter\` hook, which cannot work once its shape is baked into a group. Keep it as a separate object, or bake the shape into its mesh`);
    const k = scale3(o.scale), turn = (o.rotate ?? [0, 0, 0]) as V3, shift = (o.offset ?? [0, 0, 0]) as V3;
    const preset = MATERIALS[o.material ?? "plastic"];
    if (!preset) throw new Error(`${name}: unknown material "${o.material}". Materials: ${Object.keys(MATERIALS).join(", ")}`);
    const sources: { mesh: Mesh; color?: V3; metallic?: number; roughness?: number; emissive?: V3; name?: string; transmission?: number; ior?: number; shader?: Kernel }[] = piece.parts ?? [{ mesh: piece.mesh }];
    for (const src of sources) {
      const v = src.mesh.vertices.slice();
      for (let i = 0; i < v.length; i += 8) {
        const p = rotate3([v[i] * k[0], v[i + 1] * k[1], v[i + 2] * k[2]], turn);
        const nrm = rotate3([v[i + 4] / (k[0] || 1), v[i + 5] / (k[1] || 1), v[i + 6] / (k[2] || 1)], turn);
        const len = Math.hypot(nrm[0], nrm[1], nrm[2]) || 1;
        for (let a = 0; a < 3; a++) {
          v[i + a] = p[a] + piece.position[a] + shift[a];
          v[i + 4 + a] = nrm[a] / len;
          lo[a] = Math.min(lo[a], v[i + a]);
          hi[a] = Math.max(hi[a], v[i + a]);
        }
      }
      parts.push({
        mesh: { vertices: v, indices: src.mesh.indices, bounds: [lo, hi] },
        name: src.name ?? name,
        color: o.color !== undefined || !src.color ? (o.color !== undefined ? (rgb(o.color as ColorInput).slice(0, 3) as V3) : [0.6, 0.6, 0.6]) : src.color,
        metallic: (o.metallic as number | undefined) ?? (o.material ? preset.metallic : src.metallic ?? preset.metallic),
        roughness: (o.roughness as number | undefined) ?? (o.material ? preset.roughness : src.roughness ?? preset.roughness),
        emissive: (o.emissive as V3 | undefined) ?? src.emissive ?? [0, 0, 0],
        // Glass stays glass inside a group.
        transmission: (o.transmission as number | undefined) ?? (o.material ? preset.transmission ?? 0 : src.transmission ?? 0),
        ior: o.ior ?? src.ior ?? 1.5,
        shader: o.shader ?? src.shader,
      });
    }
  });
  // Pieces that look alike — same color, material and shader — become one mesh: a part is a draw
  // in the real-time renderer and an object the path tracer tests every ray against.
  const looks = new Map<string, ModelPart>();
  for (const part of parts.splice(0)) {
    const look = JSON.stringify([part.color, part.metallic, part.roughness, part.emissive, part.transmission, part.ior, part.shader?.code ?? ""]);
    const had = looks.get(look);
    if (!had) {
      looks.set(look, part);
      continue;
    }
    const base = had.mesh.vertices.length / 8;
    had.mesh = { ...had.mesh, vertices: had.mesh.vertices.concat(part.mesh.vertices), indices: had.mesh.indices.concat(part.mesh.indices.map((i) => i + base)) };
    had.name = had.name === part.name ? had.name : `${had.name} +`;
  }
  parts.push(...looks.values());
  // Re-center on the middle of everything, like an imported model.
  const c: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const half: V3 = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  const bounds: Mesh["bounds"] = [[-half[0], -half[1], -half[2]], half];
  for (const part of parts) {
    const v = part.mesh.vertices;
    for (let i = 0; i < v.length; i += 8) {
      v[i] -= c[0];
      v[i + 1] -= c[1];
      v[i + 2] -= c[2];
    }
    part.mesh = { ...part.mesh, bounds };
  }
  // Unless told where to go, stay where the pieces were put.
  const where = options.on || options.position ? options : { ...options, position: c };
  const placed = object({ vertices: [], indices: [], bounds }, where);
  const out = { ...placed, options, parts: options.pivot === "base" ? parts.map((p) => ({ ...p, mesh: { ...rebase(p.mesh), bounds: placed.mesh.bounds } })) : parts };
  return out;
}

// ---------------------------------------------------------------- elements

/** What an element promises about itself. */
export interface ElementSpec {
  /** What it is: "chair". Copies without an id are named after it: "chair1", "chair2". */
  name: string;
  /** One line for whoever places it: what it looks like, what its options do. */
  about?: string;
  /** Its real size in meters as it stands: [width (x), height (y), depth (z)]. Front faces +Z. */
  size: V3;
  /** How far the built size may differ from `size`, as a share of it. Default 0.05. */
  tolerance?: number;
}

/** How a copy of an element is placed and moved: the same options as any 3D object's. */
export type Placement = Pick<ObjectOptions, "id" | "on" | "position" | "offset" | "rotate" | "scale" | "visible" | "lint" | "castShadow" | "pivot">;

/** A 3D element: call it to make a copy — `chair({ id: "chair-left", on: [-1, 0], rotate: [0, 30, 0], color: "#335" })`. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Element<P extends object = {}> {
  (options?: Placement & P): Object3D;
  readonly kind: "element";
  readonly elementName: string;
  readonly about?: string;
  readonly size: V3;
}

const PLACEMENT = ["id", "on", "position", "offset", "rotate", "scale", "visible", "lint", "castShadow", "pivot"];

/**
 * A 3D thing made in its own file — a chair, a lamp, a ball — that any film can place, as many
 * times as it likes. Different people, or different agents, can make the elements of one scene
 * at the same time; the scene's script imports them and places copies.
 *
 *   // elements/chair.ts — built in its own space: resting on y = 0, centered on x = z = 0, front toward +Z
 *   export default element({ name: "chair", size: [0.46, 0.9, 0.46], about: "wooden chair; `color` is the seat" },
 *     (o: { color?: string }) => group3d([legs, seat(o.color ?? "#8b5a2b"), back]));
 *
 *   // room.ts
 *   import chair from "./elements/chair.ts";
 *   stage([chair({ id: "chair-left", on: [-0.6, 0] }), chair({ id: "chair-right", on: [0.6, 0], rotate: [0, -20, 0] })]);
 *
 * `build` gets the copy's own options (everything that is not placement) and returns the pieces:
 * one object or a list. Pieces are welded into one object (see group3d): each keeps its color,
 * material and surface() shader; the copy moves, turns, scales and animates as one.
 *
 * `sw check elements/chair.ts` shows the element alone on a turntable with a reference cube, and
 * holds it to its promise: its size, resting on the floor, centered. So does `sw check` on a film,
 * for every copy.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export function element<P extends object = {}>(spec: ElementSpec, build: (options: P) => Object3D | Object3D[]): Element<P> {
  if (!spec || typeof spec.name !== "string" || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(spec.name)) throw new Error(`element(): \`name\` must be a word (letters, digits, - and _), got ${JSON.stringify(spec?.name)}`);
  if (!Array.isArray(spec.size) || spec.size.length !== 3 || !spec.size.every((v) => v > 0)) throw new Error(`element "${spec.name}": \`size\` is its real size in meters, [width, height, depth], all > 0`);
  if (typeof build !== "function") throw new Error(`element "${spec.name}": the second argument is the function that builds it`);
  const defined = scriptStack();
  const tolerance = spec.tolerance ?? 0.05;
  const make = (options: Placement & P = {} as Placement & P): Object3D => {
    const place: Record<string, unknown> = {}, props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(options ?? {})) (PLACEMENT.includes(k) ? place : props)[k] = v;
    const id = (place.id as string | undefined) ?? uid(spec.name);
    const built = build(props as P);
    const pieces = (Array.isArray(built) ? built : [built]).flat() as Object3D[];
    pieces.forEach((p, n) => {
      if (p?.type !== "object3d") throw new Error(`element "${spec.name}": the build function must return 3D objects (box(), sphere(), group3d(), …); piece ${n + 1} is ${p === undefined ? "undefined" : typeof p}`);
    });
    // The promise, measured in the element's own space (before the copy is placed).
    const b = bounds3(group3d(pieces, {}));
    const issues: string[] = [];
    const axes = ["width (x)", "height (y)", "depth (z)"];
    const m = (v: number) => (Math.abs(v) < 1 ? `${(v * 100).toFixed(1)} cm` : `${v.toFixed(2)} m`);
    for (let k = 0; k < 3; k++) {
      const want = spec.size[k], got = b.size[k];
      if (Math.abs(got - want) > tolerance * want + 0.005) {
        const ratio = got / want;
        const hint = ratio > 50 && ratio < 2000 ? " — built in centimeters or millimeters? The stage works in meters" : ratio < 0.02 ? " — far too small: sizes are meters" : "";
        issues.push(`its ${axes[k]} is ${m(got)}, but it declares ${m(want)}${hint}`);
      }
    }
    if (Math.abs(b.min[1]) > 0.01 + 0.02 * b.size[1]) issues.push(`its lowest point is at y = ${m(b.min[1])}; built in its own space it must rest on y = 0`);
    const off = Math.hypot(b.center[0], b.center[2]);
    if (off > 0.01 + 0.05 * Math.max(b.size[0], b.size[2])) issues.push(`its middle is at x = ${m(b.center[0])}, z = ${m(b.center[2])}; built in its own space it must be centered on x = 0, z = 0`);
    registerElement({ id, name: spec.name, about: spec.about, declared: spec.size, actual: b.size, issues, defined, stack: scriptStack() });
    return group3d(pieces, { ...(place as ObjectOptions), id });
  };
  return Object.defineProperties(make, {
    kind: { value: "element", enumerable: true },
    elementName: { value: spec.name, enumerable: true },
    about: { value: spec.about, enumerable: true },
    size: { value: spec.size, enumerable: true },
  }) as unknown as Element<P>;
}

/**
 * A short film of one element alone: on a floor beside a reference cube, turning once in front of
 * the camera (front, +x side, back, −x side, a second each). This is what `sw check` and `sw sheet`
 * show for a file whose default export is an element.
 */
export function turntable(el: Element<object>): object {
  return video({ size: [1280, 720], fps: 30, duration: 4 }, () => {
    // The element turns once (a quarter per second, showing its front, its +x side, its back, its
    // −x side); the camera and the reference cube stay put, so the cube never hides it.
    const still = el({ id: el.elementName });
    const b = bounds3(still);
    const copy = { ...still, options: { ...still.options, rotate: key([0, [0, 0, 0]], [4, [0, -360, 0]]) } };
    const biggest = Math.max(...b.size);
    const ref = biggest >= 0.35 ? 1 : biggest >= 0.035 ? 0.1 : 0.01;
    const cube = beside(copy, box({ id: "reference", size: ref, color: "#9aa3ad", material: "matte", lint: false }), "left", { gap: Math.max(biggest * 0.4, ref * 0.3) });
    const shot = stage([copy, cube], {
      id: "turntable", lighting: "studio", ground: { color: "#d8d4cc" },
      camera: orbit({ target: [copy, cube], azimuth: 0, elevation: 14, fill: 0.62 }),
    });
    const views = ["front (+z)", "+x side", "back", "\u2212x side"];
    const label = (s: string, n: number) => text(s, {
      size: 30, weight: 600, color: "#1f2328", at: [48, 662], anchor: "bottom-left",
      opacity: key([0, n === 0 ? 1 : 0], [n, 1, "step"], [n + 1, n === 3 ? 1 : 0, "step"]),
    });
    const size = (v: V3) => v.map((x) => (x < 1 ? `${Math.round(x * 100)} cm` : `${x.toFixed(2)} m`)).join(" \u00d7 ");
    // The heading wraps when `about` is long: the second line goes below however tall it is.
    const heading = `${el.elementName}${el.about ? ` \u2014 ${el.about}` : ""}`;
    const headingHeight = measure(heading, { size: 30, weight: 700, maxWidth: 1180 }).height;
    const words = vector([
      text(heading, { size: 30, weight: 700, color: "#1f2328", at: [48, 44], maxWidth: 1180, lint: false }),
      // (A caption for checking, not for viewers: kept out of the reading-time rule.)
      text(`declared ${size(el.size)} \u00b7 built ${size(b.size)} \u00b7 grey cube: ${ref >= 1 ? "1 m" : ref >= 0.1 ? "10 cm" : "1 cm"}`, { size: 22, color: "#444b55", at: [48, 44 + headingHeight + 10], lint: false }),
      ...views.map(label),
    ], { id: "turntable.labels" });
    // (stage.ts cannot use over() from the standard library, which imports it: composite here.)
    return image(`var shot: texture_2d<f32>;
var words: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let s = sample(shot, uv);
    let w = sample(words, uv);
    let under = vec3f(0.70, 0.70, 0.68) * (1.0 - s.a) + s.rgb;
    return vec4f(under * (1.0 - w.a) + w.rgb, 1.0);
}`, { id: "turntable.out", bind: { shot, words } });
  });
}

// The engine renders a file's default export: an element becomes its turntable film.
(globalThis as unknown as { __swFilmOf: (x: unknown) => unknown }).__swFilmOf = (x: unknown) =>
  typeof x === "function" && (x as { kind?: string }).kind === "element" ? turntable(x as Element<object>) : x;

/**
 * Entrance preset: rise out of the floor. Spread it into any object:
 *   box({ size: [1, 2, 1], ...growUp(0.5) })
 * It hides the object until `start`, so no thin slab sits on the floor beforehand.
 */
export function growUp(start = 0, duration = 0.9): Pick<ObjectOptions, "pivot" | "scale" | "visible"> {
  return {
    pivot: "base",
    visible: { keys: [[timeOrigin(), 0, "linear"], [timeOrigin() + Math.max(start, 0.0001), 1, "step"]] } as Signal,
    scale: { keys: [[timeOrigin() + start, [1, 0.01, 1], "linear"], [timeOrigin() + start + duration, [1, 1, 1], "outCubic"]] } as Signal,
  };
}

/**
 * Entrance preset: appear at `start`, fall `height` meters and settle with a bounce.
 *   onTopOf(block, group3d([stem, cup], { id: "trophy", ...dropIn(2.4) }))
 */
export function dropIn(start = 0, options: { height?: number; duration?: number } = {}): Pick<ObjectOptions, "offset" | "visible"> {
  const { height = 2.5, duration = 0.8 } = options;
  return {
    visible: { keys: [[timeOrigin(), 0, "linear"], [timeOrigin() + Math.max(start, 0.0001), 1, "step"]] } as Signal,
    offset: { keys: [[timeOrigin() + start, [0, height, 0], "linear"], [timeOrigin() + start + duration, [0, 0, 0], "outBounce"]] } as Signal,
  };
}

/** An object from your own mesh (see customMesh()). */
export function shape(mesh: Mesh, options: ObjectOptions = {}): Object3D {
  return object(mesh, options);
}

/**
 * An object whose vertices a compute kernel writes every frame: cloth, soft bodies, a liquid's
 * surface — anything a simulation shapes.
 *
 * `vertices` is a buffer with one element per vertex, laid out like every stage mesh:
 *
 *   struct MeshVertex { pos_u: vec4f, normal_v: vec4f }   // xyz = position, w = u · xyz = normal, w = v
 *   var<storage, read_write> verts: array<MeshVertex>;
 *
 * Positions are world meters (the object's `offset`, `rotate` and `scale` still apply on top).
 * `mesh` supplies the triangles — vertex k of the buffer is vertex k of the mesh — and the rest
 * shape, which the camera frames and `sw inspect` reports. If the motion leaves that box, give
 * `bounds: [[minX, minY, minZ], [maxX, maxY, maxZ]]`. If the kernel does not write normals, use
 * `normals: "flat"`.
 *
 *   const mesh = gridMesh([2, 2], 63);                       // 64 × 64 vertices
 *   const verts = buffer(64 * 64);
 *   compute(solver, { bind: { verts } });
 *   stage([simulated(verts, mesh, { id: "cloth", color: "#c0392b" })]);
 */
export function simulated(vertices: Buf, mesh: Mesh, options: ObjectOptions & { bounds?: [V3, V3]; reach?: number } = {}): Object3D {
  if (vertices?.kind !== "buffer") throw new Error("simulated(): the first argument is the buffer() the simulation writes vertices into");
  if (vertices.count !== mesh.vertices.length / 8) {
    throw new Error(`simulated(): the buffer has ${vertices.count} elements but the mesh has ${mesh.vertices.length / 8} vertices; they must match one to one`);
  }
  const { bounds, reach, ...rest } = options;
  // Where a simulation ends up is its own business: the placement rules of `sw check` are off unless asked for.
  // `reach`: the most a vertex moves from the mesh (the path tracer needs it; default: the whole box).
  return { type: "object3d", mesh: bounds ? { ...mesh, bounds } : mesh, position: [0, 0, 0], options: { lint: false, ...rest }, live: vertices, ...(reach !== undefined ? { pad: reach } : {}) };
}

/** Where an object sits at rest: its box in meters. */
export function bounds3(obj: Object3D): { min: V3; max: V3; center: V3; size: V3 } {
  const k = scale3(obj.options.scale);
  const [a, b] = obj.mesh.bounds;
  const min: V3 = [obj.position[0] + a[0] * k[0], obj.position[1] + a[1] * k[1], obj.position[2] + a[2] * k[2]];
  const max: V3 = [obj.position[0] + b[0] * k[0], obj.position[1] + b[1] * k[1], obj.position[2] + b[2] * k[2]];
  return { min, max, center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

function moved(obj: Object3D, by: V3): Object3D {
  return { ...obj, position: [obj.position[0] + by[0], obj.position[1] + by[1], obj.position[2] + by[2]] };
}

/** Rest `obj` on top of `ref`, centered (or shifted by `at: [dx, dz]`). */
export function onTopOf(ref: Object3D, obj: Object3D, options: { gap?: number; at?: [number, number] } = {}): Object3D {
  const r = bounds3(ref), o = bounds3(obj);
  const [dx, dz] = options.at ?? [0, 0];
  return moved(obj, [r.center[0] + dx - o.center[0], r.max[1] + (options.gap ?? 0) - o.min[1], r.center[2] + dz - o.center[2]]);
}

/**
 * Put `obj` next to `ref` on the same floor level: "right" (+X), "left" (−X), "front" (+Z,
 * toward the default camera) or "back" (−Z), with a gap in meters.
 */
export function beside(ref: Object3D, obj: Object3D, side: "right" | "left" | "front" | "back", options: { gap?: number } = {}): Object3D {
  const r = bounds3(ref), o = bounds3(obj), gap = options.gap ?? 0.2;
  const by: V3 = [r.center[0] - o.center[0], r.min[1] - o.min[1], r.center[2] - o.center[2]];
  if (side === "right") by[0] = r.max[0] + gap - o.min[0];
  if (side === "left") by[0] = r.min[0] - gap - o.max[0];
  if (side === "front") by[2] = r.max[2] + gap - o.min[2];
  if (side === "back") by[2] = r.min[2] - gap - o.max[2];
  return moved(obj, by);
}

// ---------------------------------------------------------------- camera and light

export interface Camera {
  /**
   * What to look at: an object, several objects (frames them all), or a point. Default: everything.
   * A point may be keyframed to pan or travel: `target: key([0, [0, 1, 0]], [5, [0, 1, -6]])` — then give `distance`.
   */
  target?: Object3D | Object3D[] | V3 | { keys: unknown[] } | Sampled;
  /** Times (seconds) where the picture cuts to another camera. Set by `cameras()`. */
  cuts?: number[];
  /** What each shot is about (set by `cameras()` from chase/trackside/onboard): checked to be in frame. */
  shots?: { start: number; subject: string | null; rides?: boolean }[];
  /** Horizontal orbit, degrees. 0 = from the front (+Z); 90 = from the right (+X); 180 = from behind. */
  azimuth?: Signal;
  /** Vertical orbit, degrees. 0 = eye level; 90 = straight down. */
  elevation?: Signal;
  /** Meters from the target. Leave out to derive it from `fill`. */
  distance?: Signal;
  /**
   * How much of the frame the target's box spans (0.1–1), in whichever direction is tighter:
   * 0.5 = half the frame height for a tall target, half the width for a wide one.
   * Used when `distance` is not given. Default 0.6.
   */
  fill?: number;
  /** Vertical field of view, degrees. Smaller = more telephoto. Default 35. */
  fov?: Signal;
  /**
   * Depth of field (path tracer only): how blurred the far background is, as a share of the
   * frame height. 0 = everything sharp (default); 0.01 is subtle; 0.04 is a strong portrait look.
   */
  blur?: Signal;
  /** Or a physical lens: the f-number (2.8, 1.4…) on a 24 mm tall sensor. Scenes are in meters, so small objects need `blur` instead. */
  aperture?: Signal;
  /** Active gate height after cropping, in millimeters. */
  sensorHeightMm?: Signal;
  /** Regular polygon iris, 3–64 blades. Circular when omitted. */
  apertureBlades?: Signal;
  /**
   * What is sharp: an object, a distance in meters from the camera, or a focus pull between
   * objects — `focus: focusPull([0, ring], [4, mug])`. Default: the target.
   */
  focus?: Object3D | Signal;
}

/** An orbit camera: a target, two angles and a distance (or `fill`). All angles and distances can be keyframed. */
export function orbit(camera: Camera = {}): Camera {
  return camera;
}

export type LightingName = "studio" | "soft" | "sunset" | "night";

interface Light { sunAz: number; sunEl: number; sun: V3; sky: V3; ground: V3; env: number; envIntensity: number }

const LIGHTING: Record<LightingName, Light> = {
  studio: { sunAz: -40, sunEl: 52, sun: [3.0, 2.92, 2.8], sky: [0.34, 0.36, 0.4], ground: [0.12, 0.115, 0.11], env: 0, envIntensity: 1 },
  soft: { sunAz: -30, sunEl: 60, sun: [1.7, 1.68, 1.65], sky: [0.62, 0.64, 0.68], ground: [0.3, 0.29, 0.28], env: 0, envIntensity: 0.75 },
  sunset: { sunAz: -65, sunEl: 12, sun: [4.2, 2.3, 1.0], sky: [0.2, 0.26, 0.5], ground: [0.2, 0.12, 0.08], env: 1, envIntensity: 1 },
  night: { sunAz: 35, sunEl: 42, sun: [0.45, 0.55, 0.9], sky: [0.02, 0.03, 0.07], ground: [0.01, 0.012, 0.02], env: 1, envIntensity: 0.6 },
};

export interface StageOptions {
  primaryPasses?: boolean;
  /** Refracted sunlight on diffuse surfaces. Radius is the receiver grid pitch in meters. */
  caustics?: { radius: number; photons?: number };
  /** Spectral response per channel, keyed by ascending wavelengths in nm. */
  sensorResponse?: import("scenewright/scene").SensorResponse;
  /** Diagnostic surface evaluation before lighting and tonemapping. */
  pass?: "normals" | "albedo" | "roughness" | "metallic" | "depth" | "uv" | "curvature" | "emission" | "properties";
  id?: string;
  /** Default: a three-quarter view that frames every object. */
  camera?: Camera;
  /** Lighting preset. Default "studio" (soft key light, softbox reflections). */
  lighting?: LightingName;
  /** Override the main light: direction it comes FROM (degrees) and strength. `size` (degrees, path tracer) softens its shadows. */
  sun?: { azimuth?: number; elevation?: number; intensity?: number; color?: ColorInput; size?: number; spectrum?: import("scenewright/scene").Spectrum };
  /**
   * "realtime" (default): the fast renderer. "pathtrace": the reference renderer — the same
   * scene with real light transport: soft shadows, light bouncing between objects, reflections
   * of other objects, glass, emissive objects that light the scene, depth of field, motion blur,
   * fog. Seconds per frame instead of milliseconds.
   */
  render?: "realtime" | "pathtrace";
  /** Path tracer: light paths per pixel. More = less grain, slower. Default 64. */
  samples?: number;
  /**
   * Path tracer: "final" (default) traces every frame from nothing — the reference. "fast"
   * takes a few samples per frame and reuses what earlier frames found (and remembers bounced
   * light in the scene), for a render many times quicker. What it gives away: light that
   * changes quickly lags by a fraction of a second, bounced light is slightly softer, and a
   * frame depends on the frames before it. `sw render --fast` forces it for a whole film.
   */
  quality?: "final" | "fast";
  /**
   * Path tracer: trace at this fraction of the video's resolution and scale the picture up.
   * 0.5 traces a quarter of the pixels (four times faster, slightly softer). Default 1.
   */
  resolution?: number;
  /** Path tracer: how many times light may bounce. Default 6. */
  bounces?: number;
  /** Path tracer: motion blur. The share of each frame the shutter is open: 0 = none (default), 0.5 = film-like. */
  shutter?: number;
  /** Top-to-bottom delay in frame intervals. 0 (global shutter) to 1. */
  rollingReadout?: number;
  /** Number of separately timed scan groups for a rolling shutter (32). */
  readoutBands?: number;
  /** Path tracer: remove the remaining grain. Default true; `{ strength }` above 1 smooths more. */
  denoise?: boolean | { strength?: number };
  /**
   * Path tracer: spend samples where the grain is. Every pixel gets a quarter of `samples`; only
   * pixels still visibly grainy (glass, reflections, edges, fog) get the rest. Default true —
   * so `samples` is the most a pixel gets, and a clean floor or wall costs a quarter of it.
   * `{ threshold }` is the grain, as a share of brightness, above which a pixel keeps sampling (default 0.05).
   */
  adaptive?: boolean | { threshold?: number };
  /** Path tracer: air you can see — haze, mist, light shafts. */
  fog?: FogOptions;
  /** Path tracer: show the lighting environment behind the objects instead of leaving the picture transparent there. */
  backdrop?: boolean;
  /** Path tracer: the brightest a single bounced-light sample may be (stops white specks). Default 8; 0 = no limit. */
  clamp?: number;
  /**
   * The floor at y = 0. `true` (default): invisible, only catches shadows — the stage stays
   * transparent so it composites over anything. An object: a visible floor. `false`: none.
   */
  ground?: boolean | { color?: ColorInput; roughness?: number; material?: MaterialName };
  /** Override the light that comes from everywhere else: sky color (from above), ground color (bounce from below), strength. */
  ambient?: { sky?: ColorInput; ground?: ColorInput; intensity?: number };
  /**
   * Light the objects with a panorama instead of the preset's sky or studio: every surface is
   * lit by, and mirrors, what is around it. Make one with environment(). The main light is off
   * unless you also give `sun`. Best path-traced, where the panorama also casts the soft shadows.
   */
  environment?: Environment;
  /**
   * A sheet of pictures that surface() hooks read with \`scene_image(rect, uv)\`, where rect is a
   * picture's place on the sheet as vec4f(x, y, width, height) in 0–1.
   */
  images?: Tex;
  /** Default true. */
  shadows?: boolean;
  /**
   * Light bleeding around very bright surfaces (emissive above 1, hard highlights). On by default
   * when any object sets `emissive`; pass `true` when a `surface` hook sets it instead.
   */
  glow?: boolean | { threshold?: number; radius?: number; strength?: number };
  /** Smooth edges. Default 4. */
  msaa?: 1 | 4;
  /** Filmic tone mapping so bright highlights roll off instead of clipping. Default true. */
  tonemap?: boolean;
  exposure?: Signal;
}

/** A panorama prepared for lighting a stage: see environment(). */
export interface Environment {
  /** The panorama: equirectangular (longitude across, latitude down, +Z in the middle), scene-linear. */
  map: Tex;
  /** The same, blurred to what a matte surface facing each direction receives. */
  soft: Tex;
  /** Area-weighted CDF built from this map for sampling directions. */
  cdf?: Tex;
  intensity: number;
}

/**
 * Prepare a panorama for lighting a stage: `stage(objects, { environment: environment(pano) })`.
 * `pano` is any equirectangular texture, twice as wide as tall — a picture() of a 360° photo,
 * or what splatPanorama() sees from inside a splat capture.
 */
export function environment(pano: Tex, options: { intensity?: number; id?: string } = {}): Environment {
  const id = options.id ?? uid("environment");
  // Shrink (box filter), then gather over the hemisphere around each direction, weighted by cosine.
  const small = image(
    `var src: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let size = vec2i(textureDimensions(src));
    let pixel = vec2i(uv * sw.physical);
    let dst = vec2i(sw.physical);
    let corner = pixel * size / dst;
    let block = max((pixel + vec2i(1)) * size / dst - corner, vec2i(1));
    var sum = vec3f(0.0);
    for (var y = 0; y < block.y; y++) { for (var x = 0; x < block.x; x++) { sum += texel(src, corner + vec2i(x, y)).rgb; } }
    return vec4f(sum / f32(block.x * block.y), 1.0);
}`,
    { id: `${id}.small`, size: [64, 32], bind: { src: pano } },
  );
  const soft = image(
    `var src: texture_2d<f32>;
fn dir_of(uv: vec2f) -> vec3f {
    let lon = (uv.x - 0.5) * 6.2831853;
    let lat = uv.y * 3.14159265;
    return vec3f(sin(lon) * sin(lat), cos(lat), cos(lon) * sin(lat));
}
fn image(uv: vec2f) -> vec4f {
    let n = dir_of(uv);
    var sum = vec3f(0.0);
    var weight = 0.0;
    let size = vec2i(textureDimensions(src));
    for (var y = 0; y < size.y; y++) {
        for (var x = 0; x < size.x; x++) {
            let at = (vec2f(f32(x), f32(y)) + 0.5) / vec2f(size);
            // Each texel of a panorama covers less sky toward the poles.
            let w = max(dot(n, dir_of(at)), 0.0) * sin(at.y * 3.14159265);
            sum += texel(src, vec2i(x, y)).rgb * w;
            weight += w;
        }
    }
    return vec4f(sum / max(weight, 1e-6), 1.0);
}`,
    { id: `${id}.soft`, size: [64, 32], bind: { src: small } },
  );
  // Direction importance sampling, independent of the source representation.
  // Store inclusive row-conditional and marginal CDFs. The trace kernel reads
  // these same rounded values when computing the PDF of each sampled cell.
  const rows = image(
    `var src: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let size = vec2i(textureDimensions(src));
    let cell = vec2i(uv * vec2f(size));
    var total = 0.0;
    var partial = 0.0;
    for (var x = 0; x < size.x; x++) {
        total += max(luma(texel(src, vec2i(x, cell.y)).rgb), 1e-6);
        if (x == cell.x) { partial = total; }
    }
    return vec4f(partial / total, total / f32(size.x) * sin(uv.y * 3.14159265), 0.0, 1.0);
}`, { id: `${id}.rows`, size: [64, 32], bind: { src: small } },
  );
  const cdf = image(
    `var src: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let size = vec2i(textureDimensions(src));
    let cell = vec2i(uv * vec2f(size));
    var total = 0.0;
    var partial = 0.0;
    for (var y = 0; y < size.y; y++) {
        total += max(texel(src, vec2i(0, y)).g, 1e-6);
        if (y == cell.y) { partial = total; }
    }
    return vec4f(texel(src, cell).r, partial / total, 0.0, 1.0);
}`, { id: `${id}.cdf`, size: [64, 32], bind: { src: rows } },
  );
  return { map: pano, soft, cdf, intensity: options.intensity ?? 1 };
}

/** Project the same directional radiance seen by reflection rays behind uncovered
 * pixels. Includes the shadow-catcher's transparent area, before tone mapping. */
export function environmentView(map: Tex, options: {
  id: string; azimuth: Signal; elevation: Signal; fov: Signal;
  intensity: number; foreground?: Tex; exposure?: Signal;
}): Tex {
  const front = options.foreground;
  return image(`struct Params { az: f32, el: f32, fov: f32, gain: f32, exposure: f32 }
var pano: texture_2d<f32>;
${front ? "var foreground: texture_2d<f32>;" : ""}
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let a = radians(p.az);
    let e = radians(p.el);
    let forward = -vec3f(sin(a) * cos(e), sin(e), cos(a) * cos(e));
    let right = vec3f(cos(a), 0.0, -sin(a));
    let up = cross(right, forward);
    let plane = vec2f((2.0 * uv.x - 1.0) * sw.resolution.x / sw.resolution.y, 1.0 - 2.0 * uv.y) * tan(0.5 * radians(p.fov));
    let d = normalize(forward + right * plane.x + up * plane.y);
    let edge = 0.5 / f32(textureDimensions(pano).y);
    let at = vec2f(atan2(d.x, d.z) / 6.2831853 + 0.5, clamp(acos(clamp(d.y, -1.0, 1.0)) / 3.14159265, edge, 1.0 - edge));
    let incoming = textureSampleLevel(pano, repeat_sampler, at, 0.0).rgb * p.gain;
    ${front ? `let shot = sample(foreground, uv);
    return vec4f(shot.rgb + (1.0 - shot.a) * incoming, 1.0);` : "return vec4f(aces(incoming * p.exposure), 1.0);"}
}`, {
    id: options.id, bind: { pano: map, ...(front ? { foreground: front } : {}) },
    params: { az: options.azimuth, el: options.elevation, fov: options.fov, gain: options.intensity, exposure: options.exposure ?? 1 },
  });
}

// The WGSL every stage kernel shares. Hooks: `surface` and `displace` (see ObjectOptions.shader).
const STAGE_WGSL = /* wgsl */ `
// Layout note: every vec3 comes first and is followed by another vec3 (or the vec2 pad), and
// vertex data is stored as vec4s. A vec3 with a scalar packed into its padding becomes a
// "packed" vector on Metal, which cannot be multiplied by a matrix.
struct Params {
    position: vec3f, offset: vec3f, rotate: vec3f, scale: vec3f, base_color: vec3f, emissive: vec3f,
    cam_target: vec3f, sun_dir: vec3f, sun_color: vec3f, sky_color: vec3f, ground_color: vec3f, shadow_center: vec3f,
    pad: vec2f,
    object_id: f32, metallic: f32, roughness: f32, opacity: f32, shadow_only: f32, flat_normals: f32, translucency: f32,
    cam_azimuth: f32, cam_elevation: f32, cam_distance: f32, cam_fov: f32, cam_near: f32, cam_far: f32,
    env: f32, env_intensity: f32, shadow_radius: f32, shadow_strength: f32, floor_radius: f32, visible: f32,
}
/// Readable in every hook: where this object's origin is in the world (position + offset), and the camera.
var<private> object_origin: vec3f;
/// The object's turn: local directions to the scene's (\`object_turn * g\` takes a gradient found in pt.local to the space normals are in).
var<private> object_turn: mat3x3f;
var<private> camera_eye: vec3f;
/// xyz = position, w = u;  xyz = normal, w = v.
struct MeshVertex { pos_u: vec4f, normal_v: vec4f }
var<storage, read> stage_verts: array<MeshVertex>;
var<storage, read> stage_indices: array<u32>;

/// What your surface() hook receives about the point being shaded.
${SURFACE_WGSL.replace(/SURFACE_IMAGES/g, "stage_images")}

//IMAGES var stage_images: texture_2d<f32>;
/// A picture from the stage's sheet of pictures (\`images\`): \`rect\` is where it lies on the sheet, \`uv\` repeats.
fn scene_image(rect: vec4f, uv: vec2f) -> vec4f {
//IMAGES    let size = vec2f(textureDimensions(stage_images)) * rect.zw;
//IMAGES    let at = rect.xy + clamp(fract(uv), 0.5 / size, 1.0 - 0.5 / size) * rect.zw;
//IMAGES    if (true) { return textureSampleLevel(stage_images, linear_sampler, at, 0.0); }
    return vec4f(1.0);
}

struct StageV {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) @interpolate(perspective, centroid) uv: vec2f,
    @location(3) local: vec3f,
    @location(4) tint: vec3f,
//INSTANCED    @location(5) @interpolate(flat) origin_yaw: vec4f,
}

fn stage_rotation(deg: vec3f) -> mat3x3f {
    let r = radians(deg);
    let cx = cos(r.x); let sx = sin(r.x); let cy = cos(r.y); let sy = sin(r.y); let cz = cos(r.z); let sz = sin(r.z);
    let rx = mat3x3f(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
    let ry = mat3x3f(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
    let rz = mat3x3f(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
    return ry * rx * rz;   // tilt (X) and roll (Z) first, then turn about the vertical axis
}

fn stage_eye(p: Params) -> vec3f {
    let az = radians(p.cam_azimuth);
    let el = radians(p.cam_elevation);
    return p.cam_target + p.cam_distance * vec3f(sin(az) * cos(el), sin(el), cos(az) * cos(el));
}

fn stage_look_at(eye: vec3f, target_point: vec3f, up_hint: vec3f) -> mat4x4f {
    let f = normalize(target_point - eye);
    let r = normalize(cross(f, up_hint));
    let u = cross(r, f);
    return mat4x4f(
        vec4f(r.x, u.x, -f.x, 0.0), vec4f(r.y, u.y, -f.y, 0.0), vec4f(r.z, u.z, -f.z, 0.0),
        vec4f(-dot(r, eye), -dot(u, eye), dot(f, eye), 1.0));
}

fn stage_view_proj(p: Params) -> mat4x4f {
    let eye = stage_eye(p);
    // Looking straight down or up, "up" on screen is the direction the camera came from.
    let az = radians(p.cam_azimuth);
    var up = vec3f(0.0, 1.0, 0.0);
    if (abs(p.cam_elevation) > 89.0) { up = vec3f(-sin(az), 0.0, -cos(az)) * sign(p.cam_elevation); }
    let view = stage_look_at(eye, p.cam_target, up);
    let f = 1.0 / tan(radians(p.cam_fov) * 0.5);
    let aspect = sw.resolution.x / sw.resolution.y;
    let n = p.cam_near; let fr = p.cam_far;
    let proj = mat4x4f(
        vec4f(f / aspect, 0.0, 0.0, 0.0), vec4f(0.0, f, 0.0, 0.0),
        vec4f(0.0, 0.0, fr / (n - fr), -1.0), vec4f(0.0, 0.0, n * fr / (n - fr), 0.0));
    return proj * view;
}

fn stage_light_view_proj(p: Params) -> mat4x4f {
    let l = normalize(p.sun_dir);
    let r = p.shadow_radius;
    var up = vec3f(0.0, 1.0, 0.0);
    if (abs(l.y) > 0.98) { up = vec3f(0.0, 0.0, 1.0); }
    let view = stage_look_at(p.shadow_center + l * r * 2.0, p.shadow_center, up);
    let n = 0.01; let fr = r * 4.0;
    let proj = mat4x4f(
        vec4f(1.0 / r, 0.0, 0.0, 0.0), vec4f(0.0, 1.0 / r, 0.0, 0.0),
        vec4f(0.0, 0.0, 1.0 / (n - fr), 0.0), vec4f(0.0, 0.0, n / (n - fr), 1.0));
    return proj * view;
}

/// World-space vertex with every hook applied; \`position\` is left for the caller to project.
fn stage_point(instance: u32, vertex: u32, t: f32, p: Params) -> StageV {
    object_origin = p.position + p.offset;
    object_turn = stage_rotation(p.rotate);
    camera_eye = stage_eye(p);
    var v: StageV;
    v.tint = vec3f(1.0);
    var size = p.scale;
    // Scatter runs in the parent's frame. The displacement and surface
    // hooks see the resulting instance, as do rays hitting the same copy.
//INSTANCED    let inst = stage_instances[instance];
//INSTANCED    object_origin = p.position + scatter(inst.pos_scale.xyz, t) + p.offset;
//INSTANCED    object_turn = stage_rotation(p.rotate + vec3f(0.0, inst.tint_yaw.w, 0.0));
//INSTANCED    size *= inst.pos_scale.w;
//INSTANCED    v.origin_yaw = vec4f(object_origin, inst.tint_yaw.w);
//INSTANCED    v.tint = inst.tint_yaw.xyz;
    let mv = stage_verts[stage_indices[vertex]];
    v.uv = vec2f(mv.pos_u.w, mv.normal_v.w);
    v.local = displace(mv.pos_u.xyz, mv.normal_v.xyz, v.uv, t);
    v.world = object_turn * (v.local * size) + object_origin;
    let safe_size = select(size, vec3f(1e-6), abs(size) < vec3f(1e-6));
    v.normal = normalize(object_turn * (mv.normal_v.xyz / safe_size));
    return v;
}

fn stage_softbox(dir: vec3f, center: vec3f, half_angle: f32, softness: f32) -> f32 {
    let d = acos(clamp(dot(normalize(dir), normalize(center)), -1.0, 1.0));
    return 1.0 - smoothstep(half_angle - softness, half_angle + softness, d);
}

//ENVMAP var stage_envmap: texture_2d<f32>;
//ENVMAP var stage_envsoft: texture_2d<f32>;
fn stage_pano(d: vec3f) -> vec2f {
    return vec2f(atan2(d.x, d.z) / 6.2831853 + 0.5, clamp(acos(clamp(d.y, -1.0, 1.0)) / 3.14159265, 0.01, 0.99));
}
/// Light arriving from direction \`dir\`, blurred by roughness. env 0 = photo studio, 1 = open sky.
fn stage_env(dir: vec3f, roughness: f32, p: Params) -> vec3f {
    let d = normalize(dir);
//ENVMAP    let sharp = textureSampleLevel(stage_envmap, repeat_sampler, stage_pano(d), 0.0).rgb;
//ENVMAP    let blurred = textureSampleLevel(stage_envsoft, repeat_sampler, stage_pano(d), 0.0).rgb;
//ENVMAP    if (true) { return mix(sharp, blurred, clamp(roughness * 1.5, 0.0, 1.0)) * p.env_intensity; }
    let up = d.y * 0.5 + 0.5;
    var c = mix(p.ground_color, p.sky_color, smoothstep(0.35, 0.65, up));
    if (p.env < 0.5) {
        let soft = 0.06 + roughness * 0.7;
        c = c * 0.6;
        c += vec3f(2.6, 2.55, 2.45) * stage_softbox(d, vec3f(-0.55, 0.62, 0.55), 0.42, soft);
        c += vec3f(0.9, 0.95, 1.05) * stage_softbox(d, vec3f(0.75, 0.3, 0.45), 0.3, soft);
        c += vec3f(1.3, 1.3, 1.3) * stage_softbox(d, vec3f(0.0, 1.0, -0.15), 0.3, soft);
    } else {
        let horizon = 1.0 - abs(d.y);
        c += p.sun_color * 0.08 * pow(horizon, 6.0);
        let s = max(dot(d, normalize(p.sun_dir)), 0.0);
        c += p.sun_color * pow(s, mix(900.0, 6.0, clamp(roughness * 1.6, 0.0, 1.0))) * mix(4.0, 0.25, clamp(roughness * 1.6, 0.0, 1.0));
    }
    return c * p.env_intensity;
}

//SHADOWS var stage_shadow_map: texture_depth_2d;
fn stage_shadow(world: vec3f, normal: vec3f, p: Params) -> f32 {
    var lit = 1.0;
//SHADOWS    let l = normalize(p.sun_dir);
//SHADOWS    let map_size = f32(textureDimensions(stage_shadow_map).x);
//SHADOWS    let texel = p.shadow_radius * 2.0 / map_size;
//SHADOWS    let q = stage_light_view_proj(p) * vec4f(world + normal * texel * 2.5, 1.0);
//SHADOWS    let uv = vec2f(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5);
//SHADOWS    if (all(uv > vec2f(0.0)) && all(uv < vec2f(1.0)) && q.z < 1.0) {
//SHADOWS        var sum = 0.0;
//SHADOWS        for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
//SHADOWS            sum += textureSampleCompareLevel(stage_shadow_map, shadow_sampler, uv + vec2f(f32(x), f32(y)) * 1.2 / map_size, q.z - 0.0015);
//SHADOWS        } }
//SHADOWS        lit = sum / 9.0;
//SHADOWS    }
    return lit;
}

fn stage_shade(v: StageV, t: f32, p: Params) -> vec4f {
    let eye = stage_eye(p);
    let view = normalize(eye - v.world);
    object_origin = p.position + p.offset;
    var turn = p.rotate;
//INSTANCED    object_origin = v.origin_yaw.xyz;
//INSTANCED    turn.y += v.origin_yaw.w;
    object_turn = stage_rotation(turn);
    camera_eye = eye;
    var base = sw_base(p.base_color * v.tint, p.metallic, p.roughness, p.emissive * v.tint, normalize(v.normal), p.opacity, 0.0, 1.5, p.translucency, 0.0);
    let dx = dpdx(v.world);
    let dy = dpdy(v.world);
    let du = dpdx(v.uv);
    let dv = dpdy(v.uv);
    base.tangent = sw_uv_tangent(base.normal, dx, dy, du, dv);
    let s = surface(SurfacePoint(v.world, v.local, base.normal, v.uv, t, view,
        dx, dy, dpdx(v.local), dpdy(v.local), du, dv, max(length(dx), length(dy))), base);
    var n = normalize(s.normal);
    if (p.flat_normals > 0.5) { n = normalize(cross(dpdx(v.world), dpdy(v.world))); }
    if (dot(n, view) < 0.0) { n = -n; }
    let lit = stage_shadow(v.world, n, p);

    if (p.shadow_only > 0.5 && p.shadow_only < 1.5) {
        // An invisible floor: only the shadow shows, fading out toward the edge of the lit area.
        let reach = 1.0 - smoothstep(p.shadow_radius * 0.75, p.shadow_radius * 1.0, distance(v.world, p.shadow_center));
        return vec4f(0.0, 0.0, 0.0, (1.0 - lit) * p.shadow_strength * reach);
    }

    let l = normalize(p.sun_dir);
    let h = normalize(l + view);
    let ndl = max(dot(n, l), 0.0);
    let ndv = max(dot(n, view), 0.001);
    let ndh = max(dot(n, h), 0.0);
    let vdh = max(dot(view, h), 0.0);
    let rough = clamp(s.roughness, 0.03, 1.0);
    let a2 = rough * rough * rough * rough;
    let metal = sw_metal_reflectance(s, 1.0);
    let f0 = mix(vec3f(0.04), metal, s.metallic);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - vdh, 5.0);
    let dd = ndh * ndh * (a2 - 1.0) + 1.0;
    var ndf = a2 / (3.14159265 * dd * dd);
    if (abs(s.anisotropy) > 1e-5) {
        let basis = sw_spec_frame(n, s.tangent);
        ndf = sw_spec_ndf(transpose(basis)*h, sw_spec_axes(rough*rough, s.anisotropy));
    }
    let vis = 0.5 / max(ndl * sqrt(ndv * ndv * (1.0 - a2) + a2) + ndv * sqrt(ndl * ndl * (1.0 - a2) + a2), 0.0001);
    let diffuse = (1.0 - fresnel) * (1.0 - s.metallic) * s.color / 3.14159265;
    var color = (diffuse * (1.0 - s.translucency) + ndf * vis * fresnel) * p.sun_color * ndl * lit;
    // A thin surface seen from its shaded side glows with the sun that falls on the other.
    color += s.translucency * (1.0 - s.metallic) * s.color / 3.14159265 * p.sun_color * max(dot(-n, l), 0.0) * lit;

    // Light from everywhere else: a sky/ground gradient for diffuse, the environment for reflections.
    var ambient = mix(p.ground_color, p.sky_color, n.y * 0.5 + 0.5);
//ENVMAP    ambient = textureSampleLevel(stage_envsoft, repeat_sampler, stage_pano(n), 0.0).rgb * p.env_intensity;
    color += ambient * s.occlusion * s.color * (1.0 - s.metallic) * mix(0.75, 1.0, lit);
    let fr = f0 + (max(vec3f(1.0 - rough), f0) - f0) * pow(1.0 - ndv, 5.0);
    color += stage_env(reflect(-view, n), rough, p) * fr * mix(0.6, 1.0, lit);
    // Preview the independent dielectric layer with the same GGX lobe.
    if (s.coat > 0.0 && s.coatIor > 1.0) {
        let k = clamp(s.coat, 0.0, 1.0);
        let r = (s.coatIor - 1.0) / (s.coatIor + 1.0);
        let cv = r * r + (1.0 - r * r) * pow(max(1.0 - ndv, 0.0), 5.0);
        let ch = r * r + (1.0 - r * r) * pow(max(1.0 - vdh, 0.0), 5.0);
        let cr = clamp(s.coatRoughness, 0.05, 1.0);
        let ca = cr * cr * cr * cr;
        let cd = ndh * ndh * (ca - 1.0) + 1.0;
        let cj = 0.5 / max(ndl * sqrt(ndv * ndv * (1.0 - ca) + ca) + ndv * sqrt(ndl * ndl * (1.0 - ca) + ca), 0.0001);
        color *= mix(1.0, (1.0 - cv) * (1.0 - cv), k);
        color += k * (ch * ca * cj / (3.14159265 * cd * cd) * p.sun_color * ndl * lit + stage_env(reflect(-view, n), cr, p) * cv);
    }
    color += s.emissive;
    if (p.shadow_only > 1.5) {
        // A visible floor has no edge: it dissolves into whatever is behind the stage.
        let fade = 1.0 - smoothstep(p.floor_radius * 2.2, p.floor_radius * 5.5, distance(v.world.xz, p.shadow_center.xz));
        return vec4f(color, fade);   // the floor is blended by its alpha
    }
    return vec4f(color, s.opacity);
}
`;

const STAGE_BLUR = `struct Params { step: vec2f }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    var sum = vec3f(0.0);
    var total = 0.0;
    for (var i = -6; i <= 6; i++) {
        let w = exp(-f32(i * i) / 14.0);
        sum += sample(src, uv + p.step * f32(i)).rgb * w;
        total += w;
    }
    return vec4f(sum / total, 1.0);
}`;

const DEFAULT_SURFACE = "fn surface(pt: SurfacePoint, base: Surface) -> Surface { return base; }\n";
const DEFAULT_DISPLACE = "fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f { return local; }\n";
const DEFAULT_SCATTER = "fn scatter(pos: vec3f, t: f32) -> vec3f { return pos; }\n";
const INSTANCE_DECL = "struct MeshInstance { pos_scale: vec4f, tint_yaw: vec4f }\nvar<storage, read> stage_instances: array<MeshInstance>;\n";

const TAILS = {
  color: "fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> StageV { var o = stage_point(instance, vertex, t, p); o.position = stage_view_proj(p) * vec4f(o.world, 1.0); if (p.visible < 0.5) { o.position = vec4f(2.0, 2.0, 2.0, 1.0); } return o; }\nfn fragment(v: StageV, t: f32, p: Params) -> vec4f { return stage_shade(v, t, p); }\n",
  shadow: "fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> StageV { var o = stage_point(instance, vertex, t, p); o.position = stage_light_view_proj(p) * vec4f(o.world, 1.0); if (p.visible < 0.5) { o.position = vec4f(2.0, 2.0, 2.0, 1.0); } return o; }\n",
  id: "fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> StageV { var o = stage_point(instance, vertex, t, p); o.position = stage_view_proj(p) * vec4f(o.world, 1.0); if (p.visible < 0.5) { o.position = vec4f(2.0, 2.0, 2.0, 1.0); } return o; }\nfn fragment(v: StageV, t: f32, p: Params) -> vec4f { return vec4f(p.object_id, 0.0, 0.0, 1.0); }\n",
  depth: "fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> StageV { var o = stage_point(instance, vertex, t, p); o.position = stage_view_proj(p) * vec4f(o.world, 1.0); if (p.visible < 0.5) { o.position = vec4f(2.0, 2.0, 2.0, 1.0); } return o; }\n",
};

/** Assemble one kernel: the object's own WGSL first (so its error lines are its own), then the library. */
function stageKernel(pass: keyof typeof TAILS, user: Kernel | undefined, instanced: boolean, shadows: boolean, envmap = false, images = false, diagnostic?: StageOptions["pass"]): Kernel {
  const code = user?.code ?? "";
  let lib = STAGE_WGSL;
  if (diagnostic) {
    const channels = {
      properties: "vec3f(s.roughness, s.metallic, distance(eye, v.world))",
      normals: "0.5 + 0.5 * n", albedo: "s.color", roughness: "vec3f(s.roughness)", metallic: "vec3f(s.metallic)",
      depth: "vec3f(1.0 / (1.0 + distance(eye, v.world)))", uv: "vec3f(fract(v.uv), 0.0)",
      curvature: "vec3f(1.0 - exp(-0.05 * length(fwidth(n)) / max(1e-6, length(fwidth(v.world)))))", emission: "s.emissive",
    };
    if (!Object.hasOwn(channels, diagnostic)) throw new Error("Unknown surface pass " + diagnostic);
    lib = lib.replace("    let lit = stage_shadow(v.world, n, p);", `    if (true) { return vec4f(${channels[diagnostic]}, 1.0); }
    let lit = stage_shadow(v.world, n, p);`);
  }
  if (instanced) lib = lib.replace(/\/\/INSTANCED/g, "");
  if (envmap && pass === "color") lib = lib.replace(/\/\/ENVMAP/g, "");
  if (shadows && pass === "color") lib = lib.replace(/\/\/SHADOWS/g, "");
  if (images && pass === "color") lib = lib.replace(/\/\/IMAGES/g, "");
  const hooks = (/\bfn\s+surface\s*\(/.test(code) ? "" : DEFAULT_SURFACE) + (/\bfn\s+displace\s*\(/.test(code) ? "" : DEFAULT_DISPLACE)
    + (/\bfn\s+scatter\s*\(/.test(code) ? "" : DEFAULT_SCATTER);
  return { ...(user ?? {}), code: `${code}\n${instanced ? INSTANCE_DECL : ""}${hooks}${lib}${TAILS[pass]}` };
}

/** A scale given as one number (or keyframes of numbers) → the [x, y, z] form the kernel takes. */
function vec3Signal(s: Signal): Signal {
  if (typeof s === "number") return [s, s, s];
  if (Array.isArray(s)) return s.length === 3 ? s : [s[0], s[0], s[0]];
  if (isSampled(s)) {
    if (s.dims !== 3) throw new Error("a sampled scale must give [x, y, z] (3 numbers per sample)");
    return s;
  }
  return { ...s, keys: s.keys.map(([t, v, e]) => [t, typeof v === "number" ? [v, v, v] : v, e]) } as Signal;
}

function colorOf(c: ObjectOptions["color"], fallback: V3): Signal {
  if (c === undefined) return fallback;
  if (typeof c === "string" || Array.isArray(c)) return rgb(c as ColorInput);
  return c as Signal;
}

/** Every value a number signal takes at its keys (or its one constant value). */
function signalValues(s: Signal): number[] {
  if (typeof s === "number") return [s];
  const keys = (s as unknown as { keys?: [number, unknown][] }).keys;
  if (!keys) return [0];
  return keys.map((k) => Number(k[1])).filter((v) => Number.isFinite(v)).slice(0, 12);
}

function sunDirection(az: number, el: number): V3 {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}

/** Read-only access to the buffers and signals already used by a stage.
 * Positions stored in vertices are in draw space. Apply position + offset,
 * rotation and scale from params to reach world space. A static mesh may
 * already be transformed, in which case these params are identity. */
export interface StageBindings {
  ids: Tex;
  camera: { target: Signal; azimuth: Signal; elevation: Signal; fov: Signal; distance: Signal };
  pieces: {
    name: string; index: number; label: string; instanced: boolean;
    params: Record<string, Signal>; bind: Record<string, Buf>; count: number; copies: number; isGround: boolean;
  }[];
}
interface DepthInfo extends StageBindings {
  id: string; near: number; far: number; made?: Tex;
  images?: Tex;
  diagnostics?: Map<string, Tex>;
  pieces: (StageBindings["pieces"][number] & { shader?: Kernel })[];
}
const depths = new Map<string, DepthInfo>();

/** The same geometry, ID texture and camera as stage(), with no additional draw. */
export function stageBindings(shot: Tex): StageBindings {
  const info = depths.get(shot.id);
  if (!info) throw new Error("stageBindings(): pass the texture that stage() returned");
  return info;
}

/** Rasterize a surface attribute from the original geometry and material
 * bindings. Like object IDs this uses one center sample and omits the floor.
 * For camera-space depth in meters, including the floor, use stageDepth. */
export function stagePass(shot: Tex, name: Exclude<StageOptions["pass"], undefined | "depth">): Tex {
  const info = depths.get(shot.id);
  if (!info) throw new Error("stagePass(): pass the texture that stage() returned");
  const cache = info.diagnostics ??= new Map<string, Tex>();
  const cached = cache.get(name);
  if (cached) return cached;
  let first: Tex | undefined;
  for (const p of info.pieces) {
    if (p.isGround) continue;
    const bind = info.images ? { ...p.bind, stage_images: info.images } : p.bind;
    const made = draw(stageKernel("color", p.shader, p.instanced, false, false, !!info.images, name), {
      id: `${p.label}.pass-${name}`, vertices: p.count, instances: p.copies,
      params: p.params, bind, blend: "opaque",
      ...(first ? { into: first } : { depth: true, msaa: 1 as const, clear: [0, 0, 0, 0] as [number, number, number, number] }),
    });
    first ??= made;
  }
  if (!first) throw new Error("stagePass(): no visible geometry");
  cache.set(name, first);
  return first;
}

/**
 * How far away the nearest surface of a stage is at every pixel, floor included: r = meters
 * from the camera along its view direction (a very large number where there is nothing).
 * For compositing a stage into something else that has depth — see inSplats(). Works for both
 * renderers; pass the texture stage() returned.
 */
export function stageDepth(shot: Tex, options: { floorLift?: number } = {}): Tex {
  const info = depths.get(shot.id);
  if (!info) throw new Error("stageDepth(): pass the texture that stage() returned");
  if (info.made) return info.made;
  let target: Tex | null = null;
  for (const p of info.pieces) {
    // `floorLift` raises the floor in this picture only: what lies within that height of the
    // ground then counts as the ground, not as something in front of it.
    const params = p.isGround && options.floorLift ? { ...p.params, offset: [0, options.floorLift, 0] } : p.params;
    const made = draw(stageKernel("depth", p.shader, p.instanced, false), {
      id: target ? `${p.label}.depth` : `${info.id}.zbuffer`, vertices: p.count, instances: p.copies, params, bind: p.bind,
      ...(target ? { into: target } : { depth: true, color: false, msaa: 1 as const }),
    });
    target = target ?? made;
  }
  info.made = image(
    `struct Params { near: f32, far: f32 }
var zbuffer: texture_depth_2d;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let d = textureLoad(zbuffer, vec2i(uv * vec2f(textureDimensions(zbuffer))), 0);
    if (d >= 1.0) { return vec4f(1e9, 0.0, 0.0, 0.0); }
    return vec4f(p.far * p.near / (p.far - d * (p.far - p.near)), 0.0, 0.0, 1.0);
}`,
    { id: `${info.id}.depth`, bind: { zbuffer: depthOf(target!) }, params: { near: info.near, far: info.far } },
  );
  return info.made;
}

/**
 * Render 3D objects to a texture.
 *
 *   const product = box({ id: "product", size: [1, 1.6, 1], radius: 0.08, color: "#ff5a36", rotate: key([0, [0, 0, 0]], [6, [0, 360, 0]]) });
 *   const ball = beside(product, sphere({ id: "ball", radius: 0.4, material: "chrome" }), "right");
 *   const picture = stage([product, ball], { camera: orbit({ target: product, azimuth: 30, elevation: 15, fill: 0.5 }) });
 *
 * The result is transparent where there is nothing, so `over(background, picture)` composites
 * it onto any 2D picture, with its shadows.
 */
export function stage(objects: Object3D[], options: StageOptions = {}): Tex {
  if (!Array.isArray(objects) || objects.length === 0) throw new Error("stage(): needs at least one object, e.g. stage([box({ size: 1 })])");
  for (const o of objects) {
    if (o?.type !== "object3d") throw new Error("stage(): every item must be a 3D object (box(), sphere(), cylinder(), cone(), torus(), sheet(), shape())");
  }
  const { size } = videoInfo();
  // The override layer's values, by object id. Changed objects are copies: the camera's target
  // and focus are pointed at the copies.
  const copies = new Map<Object3D, Object3D>();
  objects = objects.map((o) => {
    const opt = o.options;
    if (opt.id === undefined) return o;
    const own = { offset: opt.offset, rotate: opt.rotate, scale: opt.scale, color: opt.color, material: opt.material, roughness: opt.roughness, metallic: opt.metallic, emissive: opt.emissive, visible: opt.visible };
    const merged = overridable(opt.id, "object", own);
    if (merged === own) return o;
    const copy = { ...o, options: { ...opt, ...merged } as ObjectOptions };
    copies.set(o, copy);
    return copy;
  });
  if (copies.size > 0 && options.camera) {
    const swap = (x: unknown) => copies.get(x as Object3D) ?? x;
    const cam = options.camera;
    const target = Array.isArray(cam.target) && typeof cam.target[0] !== "number" ? (cam.target as unknown[]).map(swap) : swap(cam.target);
    options = { ...options, camera: { ...cam, target: target as Camera["target"], ...(cam.focus !== undefined ? { focus: swap(cam.focus) as Camera["focus"] } : {}) } };
  }
  if (options.id !== undefined) {
    const cam = options.camera ?? {};
    const own = {
      camera: { azimuth: cam.azimuth, elevation: cam.elevation, distance: cam.distance, fov: cam.fov, fill: cam.fill, ...(Array.isArray(cam.target) && typeof cam.target[0] === "number" ? { target: cam.target } : {}) },
      lighting: options.lighting, exposure: options.exposure, samples: options.samples,
    };
    const merged = overridable(options.id, "stage", own);
    if (merged !== own) options = { ...options, lighting: merged.lighting, exposure: merged.exposure, samples: merged.samples, camera: { ...cam, ...(merged.camera as object) } as Camera };
  }
  const id = options.id ?? uid("stage");
  const light = { ...LIGHTING[options.lighting ?? "studio"] };
  if (!LIGHTING[options.lighting ?? "studio"]) throw new Error(`stage(): unknown lighting "${options.lighting}". Presets: ${Object.keys(LIGHTING).join(", ")}`);
  if (options.sun) {
    light.sunAz = options.sun.azimuth ?? light.sunAz;
    light.sunEl = options.sun.elevation ?? light.sunEl;
    const base = options.sun.color ? rgb(options.sun.color).map((v) => v * 3) as V3 : light.sun;
    const k = options.sun.intensity ?? 1;
    light.sun = [base[0] * k, base[1] * k, base[2] * k];
  }

  const envmap = options.environment;
  if (envmap) {
    // The panorama is the light. A sun is added only if asked for.
    if (!options.sun) light.sun = [0, 0, 0];
    light.env = 1;
    light.envIntensity = envmap.intensity;
  }
  if (options.ambient) {
    const k = options.ambient.intensity ?? 1;
    if (options.ambient.sky) light.sky = rgb(options.ambient.sky) as V3;
    if (options.ambient.ground) light.ground = rgb(options.ambient.ground) as V3;
    light.sky = light.sky.map((v) => v * k) as V3;
    light.ground = light.ground.map((v) => v * k) as V3;
    light.envIntensity *= k;
  }

  // Scene extent, from where things rest.
  const boxes = objects.map(bounds3);
  const min: V3 = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]))) as V3;
  const max: V3 = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]))) as V3;
  const center: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(0.05, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);

  // Shadows cover what casts them, so a huge non-casting sea or backdrop does not blur them.
  const casters = objects.filter((o) => o.options.castShadow !== false).map(bounds3);
  let shadowCenter = center, shadowRadius = radius;
  if (casters.length > 0 && casters.length < objects.length) {
    const lo = [0, 1, 2].map((k) => Math.min(...casters.map((b) => b.min[k]))), hi = [0, 1, 2].map((k) => Math.max(...casters.map((b) => b.max[k])));
    shadowCenter = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    shadowRadius = Math.max(0.05, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
  }

  // Camera.
  const cam = options.camera ?? {};
  let target = center, targetRadius = radius;
  let targetBox: [V3, V3] | null = [min, max];
  // A keyframed point: the camera's target travels.
  let targetSignal: Signal | null = null;
  const targetKeys = cam.target && !Array.isArray(cam.target) && (cam.target as { keys?: unknown }).keys;
  if (isSampled(cam.target)) {
    // A sampled point (from sampled(), cameras(), chase()…): the camera's target travels.
    if (cam.target.dims !== 3) throw new Error("stage(): a sampled camera.target must give points [x, y, z]");
    if (cam.distance === undefined) throw new Error("stage(): with a moving camera.target, also give `distance`; `fill` cannot frame a moving point");
    target = firstSample(cam.target) as V3;
    targetSignal = cam.target as unknown as Signal;
    targetBox = null;
  } else if (Array.isArray(targetKeys)) {
    const first = (targetKeys[0] as unknown[])?.[1];
    if (!Array.isArray(first) || first.length !== 3) throw new Error("stage(): a keyframed camera.target must move between points: key([0, [x, y, z]], [5, [x, y, z]])");
    if (cam.distance === undefined) throw new Error("stage(): with a keyframed camera.target, also give `distance` (meters from the target to the camera); `fill` cannot frame a moving point");
    target = first as V3;
    targetSignal = cam.target as unknown as Signal;
    targetBox = null;
  } else if (Array.isArray(cam.target) && typeof cam.target[0] === "number") {
    target = cam.target as V3;
    targetBox = null;
  } else if (cam.target) {
    const list = (Array.isArray(cam.target) ? cam.target : [cam.target]) as Object3D[];
    for (const t of list) {
      if (t?.type !== "object3d") throw new Error("stage(): camera.target must be an object, an array of objects, or a point [x, y, z]");
      if (!objects.includes(t)) {
        const name = t.options.id ? `"${t.options.id}"` : "an object";
        const twin = t.options.id !== undefined && objects.some((o) => o.options.id === t.options.id);
        throw new Error(twin
          ? `stage(): the camera targets ${name}, but not the copy that is in the stage. onTopOf() and beside() return a new, placed object — target that one (the variable you put in the stage's list)`
          : `stage(): the camera targets ${name}, which is not in this stage's list of objects`);
      }
    }
    const bs = list.map(bounds3);
    const lo = [0, 1, 2].map((k) => Math.min(...bs.map((b) => b.min[k]))), hi = [0, 1, 2].map((k) => Math.max(...bs.map((b) => b.max[k])));
    target = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    targetRadius = Math.max(0.05, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
    targetBox = [lo as V3, hi as V3];
  }
  const fov = cam.fov ?? 35;
  const fov0 = typeof fov === "number" ? fov : isSampled(fov) ? firstSample(fov)[0] : Number((fov as unknown as { keys: [number, number][] }).keys?.[0]?.[1] ?? 35);
  const fill = cam.fill ?? 0.6;
  if (!(fill > 0.02 && fill <= 2)) throw new Error(`stage(): camera.fill is the fraction of the frame the target spans (about 0.2–1), got ${fill}`);
  const aspect = size[0] / size[1];
  // The distance at which the target's box, as it appears on screen, spans `fill` of the frame in
  // whichever direction is tighter. With keyframed angles, the widest view decides.
  const tanV = Math.tan((fov0 * Math.PI) / 360), tanH = tanV * aspect;
  let autoDistance = targetRadius / (fill * tanV * Math.min(1, aspect));
  if (targetBox) {
    autoDistance = 0;
    for (const az of signalValues(cam.azimuth ?? 25)) {
      for (const el of signalValues(cam.elevation ?? 15)) {
        const a = (az * Math.PI) / 180, e = (Math.min(Math.max(el, -89), 89) * Math.PI) / 180;
        const back: V3 = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];   // from the target toward the eye
        const right: V3 = [Math.cos(a), 0, -Math.sin(a)];
        const up: V3 = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)];
        const corners = Array.from({ length: 8 }, (_, c) => {
          const d: V3 = [0, 1, 2].map((k) => ((c >> k) & 1 ? targetBox![1][k] : targetBox![0][k]) - target[k]) as V3;
          return [d[0] * right[0] + d[1] * right[1] + d[2] * right[2], d[0] * up[0] + d[1] * up[1] + d[2] * up[2], d[0] * back[0] + d[1] * back[1] + d[2] * back[2]];
        });
        // Fraction of the frame the box spans from `distance` (∞ if a corner is behind the camera).
        const span = (distance: number) => {
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (const [x, y, toward] of corners) {
            const depth = distance - toward;
            if (depth < 0.05) return Infinity;
            x0 = Math.min(x0, x / (depth * tanH)); x1 = Math.max(x1, x / (depth * tanH));
            y0 = Math.min(y0, y / (depth * tanV)); y1 = Math.max(y1, y / (depth * tanV));
          }
          return Math.max(x1 - x0, y1 - y0) / 2;
        };
        let near = 0, farther = Math.max(targetRadius, 0.1);
        while (span(farther) > fill && farther < 1e6) farther *= 2;
        for (let i = 0; i < 40; i++) {
          const mid = (near + farther) / 2;
          if (span(mid) > fill) near = mid; else farther = mid;
        }
        autoDistance = Math.max(autoDistance, farther);
      }
    }
  }
  const far = Math.max(200, (autoDistance + radius) * 20);

  // The floor.
  const groundOpt = options.ground ?? true;
  const shadows = options.shadows ?? true;
  const all: { obj: Object3D; shadowOnly: boolean; isGround: boolean }[] = objects.map((obj) => ({ obj, shadowOnly: false, isGround: false }));
  if (groundOpt) {
    const extent = Math.max(40, radius * 30);
    const visible = typeof groundOpt === "object";
    const g = sheet({
      id: `${id}-ground`, size: [extent, extent], lint: false, castShadow: false,
      ...(visible ? { color: groundOpt.color ?? "#8a8a8a", material: groundOpt.material ?? "matte", roughness: groundOpt.roughness } : {}),
    });
    all.push({ obj: g, shadowOnly: !visible, isGround: true });
  }

  const sunDir = sunDirection(light.sunAz, light.sunEl);
  const shared = {
    cam_target: (targetSignal ?? target) as Signal, cam_azimuth: cam.azimuth ?? 25, cam_elevation: cam.elevation ?? 15, cam_distance: cam.distance ?? autoDistance,
    cam_fov: fov, cam_near: 0.05, cam_far: far,
    sun_dir: sunDir, sun_color: light.sun, sky_color: light.sky, ground_color: light.ground, env: light.env, env_intensity: light.envIntensity,
    shadow_center: shadowCenter, shadow_radius: shadowRadius * 1.9 + 0.5, shadow_strength: 0.55, pad: [0, 0],
    floor_radius: radius * 1.9 + 0.5 + Math.hypot(center[0] - shadowCenter[0], center[2] - shadowCenter[2]),
  };

  // One vertex buffer, one index buffer and one parameter set per object (per material, for models).
  const prepared = all.flatMap(({ obj, shadowOnly, isGround }, i) => {
    const o = obj.options;
    const name = o.id ?? `${id}-object${i + 1}`;
    const preset = MATERIALS[o.material ?? "plastic"];
    if (!preset) throw new Error(`${name}: unknown material "${o.material}". Materials: ${Object.keys(MATERIALS).join(", ")}`);
    const rows = o.instances;
    const instances = rows
      ? buffer(rows.length, { id: `${name}.instances`, data: rows.map((r) => [...r.pos, r.scale ?? 1, ...(r.tint ?? [1, 1, 1]), r.yaw ?? 0]) })
      : null;
    const pieces: { mesh: Mesh; label: string; color?: V3; metallic?: number; roughness?: number; emissive?: V3; transmission?: number; ior?: number; shader?: Kernel }[] =
      obj.parts ? obj.parts.map((p, n) => ({ ...p, label: `${name}.${n + 1}` })) : [{ mesh: obj.mesh, label: name }];
    return pieces.map((piece, n) => {
      const verts = obj.live ?? buffer(piece.mesh.vertices.length / 8, { id: `${piece.label}.vertices`, data: piece.mesh.vertices });
      const indices = buffer(piece.mesh.indices.length, { id: `${piece.label}.indices`, data: piece.mesh.indices });
      const params = {
        position: obj.position, offset: o.offset ?? [0, 0, 0], rotate: o.rotate ?? [0, 0, 0],
        scale: vec3Signal(o.scale ?? 1), object_id: isGround ? 0 : i + 1,
        // A model keeps its file's materials unless the script overrides them.
        base_color: o.color !== undefined || !piece.color ? colorOf(o.color, [0.6, 0.6, 0.6]) : piece.color,
        metallic: o.metallic ?? (o.material ? preset.metallic : piece.metallic ?? preset.metallic),
        roughness: o.roughness ?? (o.material ? preset.roughness : piece.roughness ?? preset.roughness),
        emissive: o.emissive ?? piece.emissive ?? [0, 0, 0], opacity: 1, translucency: o.translucency ?? 0, visible: o.visible ?? 1, shadow_only: shadowOnly ? 1 : isGround ? 2 : 0, flat_normals: o.normals === "flat" ? 1 : 0,
        ...shared,
      };
      const bind = { stage_verts: verts, stage_indices: indices, ...(instances ? { stage_instances: instances } : {}) };
      // A part's own surface hook (from a group), else the object's.
      const shader = piece.shader ?? o.shader;
      return { obj, name, shader, label: piece.label, mesh: piece.mesh, glass: { transmission: piece.transmission, ior: piece.ior }, first: n === 0, params, bind, count: piece.mesh.indices.length, copies: rows?.length ?? 1, instanced: !!rows, shadowOnly, isGround, index: i + 1 };
    });
  });

  // The reference renderer draws the same objects by tracing light (see trace.ts).
  const traced = options.render === "pathtrace" && renderTier() !== "realtime";
  let root: Tex | null = null;
  let tracedResult: TraceResult | null = null;
  if (traced) {
    const solid = prepared.filter((p) => !p.isGround);
    // How many separate things the tracer would walk if every copy of every instanced object stood on its own.
    const standing = solid.reduce((n, p) => n + (p.instanced ? p.obj.options.instances!.length : 1), 0);
    const items: TraceItem[] = solid.flatMap((p): TraceItem[] => {
      const o = p.obj.options;

      const preset = MATERIALS[o.material ?? "plastic"];
      const glows = (e: Signal) => (Array.isArray(e) ? e.some((v) => Number(v) > 0) : typeof e === "number" ? e > 0 : true);
      const base = {
        index: p.index, metallic: p.params.metallic, roughness: p.params.roughness,
        transmission: o.transmission ?? (o.material ? preset.transmission : p.glass.transmission) ?? p.glass.transmission ?? preset.transmission ?? 0,
        ior: o.ior ?? p.glass.ior ?? 1.5, translucency: o.translucency ?? 0, scatter: o.scatter ?? 0, visible: p.params.visible, castShadow: o.castShadow !== false, shader: p.shader?.code,
      };
      if (!p.instanced) {
        // A part of a model or group carries the whole thing's box: trace it with its own.
        const mesh = p.obj.parts ? tight(p.mesh) : p.mesh;
        return [{
          ...base, name: p.label, mesh, position: p.obj.position, light: o.sampleEmission ?? glows(p.params.emissive as Signal),
          offset: p.params.offset, rotate: p.params.rotate, scale: p.params.scale, color: p.params.base_color, emissive: p.params.emissive,
          // A mesh GPU code rewrites every frame: the tracer rebuilds its triangles from the buffer.
          ...(p.obj.live ? { live: p.obj.live, pad: p.obj.pad ?? Math.max(...p.mesh.bounds[1].map((v, k) => v - p.mesh.bounds[0][k])) } : {}),
        }];
      }
      if ((o.shader && /\bfn\s+(?:displace|scatter)\s*\(/.test(o.shader.code)) || !isStatic(o.rotate) || !isStatic(o.scale)) throw new Error(`${p.name}: the path tracer can trace plain \`instances\` (no displace/scatter hooks, no animated rotate or scale on the object). Render this stage in real time, or scatter fewer separate objects`);
      const rows = o.instances!, turn = (o.rotate ?? [0, 0, 0]) as V3, size = scale3(o.scale);
      const upright = Math.abs(turn[0]) < 1e-9 && Math.abs(turn[2]) < 1e-9;
      const plain = (v: Signal) => Array.isArray(v) && v.every((x) => typeof x === "number");
      // With ray-tracing hardware every copy can stand on its own (and move with its object's offset).
      const roomy = hardwareRays();
      if ((standing <= 256 || roomy) && upright && plain(p.params.base_color) && plain(p.params.emissive) && (plain(p.params.offset) || roomy)) {
        // Real instancing: every copy is its own row with its own place, turn, size and tint,
        // and all of them share one mesh and one hierarchy. Each copy's box rejects most rays.
        const color = p.params.base_color as number[], glow = p.params.emissive as number[];
        const moving = !plain(p.params.offset);
        const shift = moving ? [0, 0, 0] : (p.params.offset as number[]);
        return rows.map((r, k) => {
          const tint = r.tint ?? [1, 1, 1], grow = r.scale ?? 1;
          return {
            ...base, name: `${p.label}#${k + 1}`, mesh: p.mesh,
            position: [p.obj.position[0] + r.pos[0] + shift[0], p.obj.position[1] + r.pos[1] + shift[1], p.obj.position[2] + r.pos[2] + shift[2]] as V3,
            offset: moving ? p.params.offset : [0, 0, 0], rotate: [0, turn[1] + (r.yaw ?? 0), 0], scale: [size[0] * grow, size[1] * grow, size[2] * grow],
            color: [color[0] * tint[0], color[1] * tint[1], color[2] * tint[2]], emissive: [glow[0] * tint[0], glow[1] * tint[1], glow[2] * tint[2]],
            light: o.sampleEmission ?? glows(glow),
          };
        });
      }
      if (p.shader) throw new Error(p.name + ": this device cannot bake instanced surface fields. Use fewer instances or hardware rays.");
      // Too many copies to walk one by one: bake them all into a single mesh (slower per ray, but bounded).
      return [{
        ...base, name: p.label, mesh: scattered(p.mesh, rows, size, turn), position: p.obj.position, light: o.sampleEmission ?? glows(p.params.emissive as Signal),
        offset: p.params.offset, rotate: [0, 0, 0], scale: [1, 1, 1], color: p.params.base_color, emissive: p.params.emissive,
      }];
    });
    if (options.shutter !== undefined && !(options.shutter >= 0 && options.shutter <= 1)) throw new Error(`stage(): shutter is the share of a frame the shutter is open, 0 to 1 (0.5 is film-like), got ${options.shutter}`);
    const visibleFloor = typeof groundOpt === "object";
    const focus = cam.focus;
    const focusObject = focus && typeof focus === "object" && (focus as Object3D).type === "object3d" ? (focus as Object3D) : null;
    const result = pathtrace({
      primaryPasses: options.primaryPasses,
      caustics: options.caustics,
      sensorResponse: options.sensorResponse, sunSpectrum: options.sun?.spectrum,
      id, size, items, shared, fps: videoInfo().fps, resolution: resolutionOf(options.resolution),
      floor: {
        // 1: shadow catcher · 2: a visible floor · 3: shadow catcher under a panorama (see trace.ts)
        mode: !groundOpt ? 0 : visibleFloor ? 2 : envmap ? 3 : 1,
        color: visibleFloor ? (rgb(groundOpt.color ?? "#8a8a8a").slice(0, 3) as V3) : [0.35, 0.35, 0.35],
        roughness: visibleFloor ? groundOpt.roughness ?? MATERIALS[groundOpt.material ?? "matte"].roughness : 0.9,
        metallic: visibleFloor ? MATERIALS[groundOpt.material ?? "matte"].metallic : 0,
        radius: shared.floor_radius, center: shadowCenter,
      },
      sceneCenter: center, sceneRadius: radius,
      samples: options.samples ?? 64, bounces: options.bounces ?? 6, shutter: options.shutter ?? 0, sunSize: options.sun?.size ?? 1.5,
      rollingReadout: options.rollingReadout ?? 0, readoutBands: options.readoutBands ?? 32,
      lens: {
        blur: cam.blur ?? 0, fnumber: cam.aperture ?? 0,
        sensorHeightMm: cam.sensorHeightMm ?? 24, blades: cam.apertureBlades ?? 0,
        // A focus pull is keyframes of points; a plain number or keyframed numbers is a distance.
        focusPoint: focusObject ? bounds3(focusObject).center : pullsFocus(focus) ? (focus as Signal) : shared.cam_target,
        focusDistance: focusObject || focus === undefined || pullsFocus(focus) ? 0 : (focus as Signal),
      },
      fog: options.fog, clamp: options.clamp ?? 8, backdrop: options.backdrop ?? false, environment: envmap ? { map: envmap.map, soft: envmap.soft, cdf: envmap.cdf } : undefined, images: options.images,
      denoise: options.denoise === false ? false : { strength: (typeof options.denoise === "object" ? options.denoise.strength : undefined) ?? 1 },
      fast: (renderQuality() || options.quality) === "fast",
      cuts: cam.cuts ?? [],
      adaptive: options.adaptive === false ? false : { threshold: (typeof options.adaptive === "object" ? options.adaptive.threshold : undefined) ?? 0.05 },
    });
    root = result.color;
    tracedResult = result;
  }

  // 1. Shadow map: depth only, seen from the light.
  let shadowMap: Tex | null = null;
  if (shadows && !traced && light.sun.some((v) => v > 0)) {
    for (const p of prepared) {
      if (p.isGround || p.obj.options.castShadow === false) continue;
      const made = draw(stageKernel("shadow", p.shader, p.instanced, false), {
        id: shadowMap ? `${p.label}.shadow` : `${id}.shadowmap`, vertices: p.count, instances: p.copies, params: p.params, bind: p.bind,
        ...(shadowMap ? { into: shadowMap } : { size: [2048, 2048] as [number, number], depth: true, color: false, msaa: 1 as const }),
      });
      shadowMap = shadowMap ?? made;
    }
  }

  // 2. The picture: solid things first, the shadow-catching floor last.
  const order = traced ? [] : [...prepared.filter((p) => !p.isGround), ...prepared.filter((p) => p.isGround)];
  for (const p of order) {
    const bind = { ...p.bind, ...(shadowMap ? { stage_shadow_map: depthOf(shadowMap) } : {}), ...(envmap ? { stage_envmap: envmap.map, stage_envsoft: envmap.soft } : {}), ...(options.images ? { stage_images: options.images } : {}) };
    const made = draw(stageKernel("color", p.shader, p.instanced, !!shadowMap, !!envmap, !!options.images, options.pass), {
      id: root ? `${p.label}.draw` : `${id}.color`, vertices: p.count, instances: p.copies, params: p.params, bind,
      blend: p.isGround ? "alpha" : "opaque", depthWrite: !p.isGround,
      ...(root ? { into: root } : { depth: true, msaa: options.msaa ?? 4, clear: [0, 0, 0, 0] as [number, number, number, number] }),
    });
    root = root ?? made;
  }

  if (envmap && options.backdrop && !options.pass) {
    root = environmentView(envmap.map, { id: `${id}.backdrop`, azimuth: shared.cam_azimuth, elevation: shared.cam_elevation, fov, intensity: light.envIntensity, foreground: root! });
  }

  // 3. Object ids, for inspection only: nothing composites this, so it costs nothing in a render.
  let ids: Tex | null = null;
  for (const p of prepared.filter((q) => !q.isGround)) {
    const made = draw(stageKernel("id", p.shader, p.instanced, false), {
      id: ids ? `${p.label}.id` : `${id}.ids`, vertices: p.count, instances: p.copies, params: p.params, bind: p.bind, blend: "opaque",
      ...(ids ? { into: ids } : { depth: true, msaa: 1 as const, clear: [0, 0, 0, 0] as [number, number, number, number] }),
    });
    ids = ids ?? made;
  }

  registerStage({
    id: root!.id,
    output: options.tonemap === false ? root!.id : id,
    camera: { target: shared.cam_target, azimuth: shared.cam_azimuth, elevation: shared.cam_elevation, distance: shared.cam_distance, fov, near: 0.05, far, cuts: cam.cuts ?? [], shots: cam.shots ?? [] },
    id_node: ids?.id,
    objects: prepared.filter((p) => !p.isGround && p.first).map((p) => ({
      id: p.name, index: p.index, bounds: p.obj.mesh.bounds, position: p.obj.position, round: p.obj.round,
      offset: p.params.offset, rotate: p.params.rotate, scale: p.params.scale, visible: p.params.visible, lint: (p.obj.options.lint ?? true) && !p.instanced,
    })),
  });

  // What stageDepth() needs to draw this stage's depth on request.
  const depthInfo: DepthInfo = {
    id, near: 0.05, far, ids: ids!, images: options.images,
    camera: { target: shared.cam_target, azimuth: shared.cam_azimuth, elevation: shared.cam_elevation, distance: shared.cam_distance, fov },
    pieces: prepared.map((p) => ({ name: p.name, index: p.index, label: p.label, shader: p.shader, instanced: p.instanced, params: p.params, bind: p.bind, count: p.count, copies: p.copies, isGround: p.isGround })),
  };
  depths.set(root!.id, depthInfo);
  depths.set(id, depthInfo);

  if (options.tonemap === false) {
    if (tracedResult) remember(root!, tracedResult);
    return root!;
  }

  // Glow: what is brighter than white, blurred at two sizes and added back before tone mapping.
  const lit = (e: unknown) => Array.isArray(e) ? e.some((v) => Number(v) > 0) : e !== undefined;
  const glowOpt = options.glow ?? objects.some((o) => lit(o.options.emissive) || (o.parts ?? []).some((p) => lit(p.emissive)));
  let glow: Tex | null = null;
  if (glowOpt) {
    const g = typeof glowOpt === "object" ? glowOpt : {};
    const radius = g.radius ?? 36;
    const bright = image(
      `struct Params { threshold: f32 }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = sample(src, uv).rgb;
    let peak = max(c.r, max(c.g, c.b));
    return vec4f(c * smoothstep(p.threshold, p.threshold * 1.6 + 0.001, peak), 1.0);
}`,
      { id: `${id}.bright`, bind: { src: root! }, scale: 0.5, params: { threshold: g.threshold ?? 1 } },
    );
    const soften = (src: Tex, name: string, r: number, scale: number) => {
      const h = image(STAGE_BLUR, { id: `${id}.${name}.h`, bind: { src }, scale, params: { step: [r / 6 / size[0], 0] } });
      return image(STAGE_BLUR, { id: `${id}.${name}`, bind: { src: h }, scale, params: { step: [0, r / 6 / size[1]] } });
    };
    const tight = soften(bright, "glow-tight", radius * 0.35, 0.5);
    const wide = soften(tight, "glow-wide", radius * 1.6, 0.25);
    glow = image(
      `struct Params { strength: f32 }
var tight: texture_2d<f32>;
var wide: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    return vec4f((sample(tight, uv).rgb * 0.6 + sample(wide, uv).rgb * 0.8) * p.strength, 1.0);
}`,
      { id: `${id}.glow`, bind: { tight, wide }, scale: 0.5, params: { strength: g.strength ?? 0.7 } },
    );
  }

  const final = image(
    `struct Params { exposure: f32 }
var src: texture_2d<f32>;
${glow ? "var glow: texture_2d<f32>;" : ""}
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = sample(src, uv);
    var rgb = c.rgb;
    var a = c.a;
${glow ? "    let g = sample(glow, uv).rgb;\n    rgb += g;\n    a = clamp(a + max(g.r, max(g.g, g.b)), 0.0, 1.0);   // the halo reaches past the object's edge" : ""}
    // Tone-map the color only; keep coverage so the stage still composites over anything.
    let straight = rgb / max(a, 0.0001);
    return vec4f(aces(straight * p.exposure) * a, a);
}`,
    { id, bind: { src: root!, ...(glow ? { glow } : {}) }, params: { exposure: options.exposure ?? 1 } },
  );
  if (tracedResult) remember(final, tracedResult);
  return final;
}

// ---------------------------------------------------------------- painting with copies

/** One place to put a copy: a point on the ground (or a seat), and an optional turn in degrees. */
export interface Spot {
  pos: V3;
  yaw?: number;
}

/**
 * Spots on a jittered grid over a rectangle of the ground: corners [x0, z0] and [x1, z1],
 * `spacing` meters apart, each moved up to `jitter` (0–1) of the spacing, at height `y`.
 * Turned to face `face` (a point) if given, else at random.
 */
export function area(corners: [[x0: number, z0: number], [x1: number, z1: number]], options: { spacing?: number; jitter?: number; y?: number; seed?: number; face?: [x: number, z: number] } = {}): Spot[] {
  const [[x0, z0], [x1, z1]] = corners;
  const step = options.spacing ?? 2, jitter = options.jitter ?? 0.35, y = options.y ?? 0;
  const rand = random(options.seed ?? 1);
  const out: Spot[] = [];
  for (let x = Math.min(x0, x1) + step / 2; x < Math.max(x0, x1); x += step) {
    for (let z = Math.min(z0, z1) + step / 2; z < Math.max(z0, z1); z += step) {
      const px = x + (rand() - 0.5) * 2 * jitter * step, pz = z + (rand() - 0.5) * 2 * jitter * step;
      const yaw = options.face ? (Math.atan2(options.face[0] - px, options.face[1] - pz) * 180) / Math.PI : rand() * 360;
      out.push({ pos: [px, y, pz], yaw });
    }
  }
  return out;
}

/** A small, fast, seeded random number generator (mulberry32): the same seed, the same film. */
export function random(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fill spots with copies of a few objects, so a stand, a paddock or a street is full without
 * looking stamped. Every copy picks a variant (by `weight`), a color from `tints` (multiplying
 * the variant's own), a turn within `yawJitter` degrees of its spot's, and a size within
 * `scaleJitter`. Returns ordinary objects (one per variant and group), drawn as instances: tens
 * of thousands of copies stay cheap in both renderers (the path tracer with ray-tracing hardware).
 *
 * - `bob`: copies rise and fall by `height` meters, `rate` times a second, in `groups` groups out
 *   of step with each other — a crowd that is alive without moving as one.
 * - `lod`: `far` variants (simpler, one per variant, in the same order) stand in at spots the
 *   camera never comes nearer than `near` meters to; `eyeAt(t)` is the camera's position over
 *   time (the result of `cameras()` has it).
 *
 *   paint(area([[-40, 60], [40, 90]], { spacing: 1.2, face: [0, 0] }), [person({ shirt: "#c33" }), person({ shirt: "#36c" })],
 *         { id: "crowd", tints: ["#ffffff", "#c8d0ff", "#ffd8c0"], bob: { height: 0.06, rate: 1.3 } })
 */
export function paint(
  spots: Spot[],
  variants: (Object3D | { object: Object3D; weight: number })[],
  options: {
    id?: string; seed?: number; tints?: ColorInput[]; yawJitter?: number; scaleJitter?: number;
    bob?: { height: number; rate?: number; groups?: number };
    lod?: { near: number; far: Object3D[]; eyeAt: (t: number) => V3 };
  } = {},
): Object3D[] {
  if (!Array.isArray(spots) || spots.length === 0) throw new Error("paint(): no spots to fill (area() and stands() make them)");
  if (!Array.isArray(variants) || variants.length === 0) throw new Error("paint(): give at least one object to copy");
  const list = variants.map((v) => ("object" in v ? v : { object: v, weight: 1 }));
  for (const v of list) {
    if (v.object?.type !== "object3d") throw new Error("paint(): every variant must be a 3D object (an element copy, box(), group3d()…)");
    if (v.object.options.instances) throw new Error("paint(): a variant that is already instanced cannot be painted again");
  }
  if (options.lod && options.lod.far.length !== list.length) throw new Error(`paint(): lod.far needs one simpler object per variant (${list.length}), got ${options.lod.far.length}`);
  const id = options.id ?? uid("paint");
  const rand = random(options.seed ?? 7);
  const tints = (options.tints ?? ["#ffffff"]).map((c) => rgb(c).slice(0, 3) as V3);
  const total = list.reduce((n, v) => n + v.weight, 0);
  const groups = options.bob ? Math.max(1, Math.min(8, options.bob.groups ?? 4)) : 1;
  // How close the camera ever comes to each spot. Its path is sampled once, four times a second.
  const path: V3[] = [];
  if (options.lod) {
    const { duration } = videoInfo();
    for (let t = 0; t <= duration + 1e-9; t += 0.25) path.push(options.lod.eyeAt(t));
  }
  const nearest = (p: V3): number => {
    let best = Infinity;
    for (const e of path) best = Math.min(best, (e[0] - p[0]) ** 2 + (e[1] - p[1]) ** 2 + (e[2] - p[2]) ** 2);
    return Math.sqrt(best);
  };
  // Bucket the copies by (variant, near/far, group).
  const buckets = new Map<string, InstanceRow[]>();
  for (const spot of spots) {
    let pick = rand() * total, k = 0;
    while (k < list.length - 1 && pick >= list[k].weight) pick -= list[k++].weight;
    const far = options.lod ? nearest(spot.pos) > options.lod.near : false;
    const g = Math.floor(rand() * groups);
    const key = `${k}:${far ? 1 : 0}:${g}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push({
      pos: spot.pos,
      yaw: (spot.yaw ?? 0) + (rand() - 0.5) * 2 * (options.yawJitter ?? 12),
      scale: 1 + (rand() - 0.5) * 2 * (options.scaleJitter ?? 0.06),
      tint: tints[Math.floor(rand() * tints.length)],
    });
  }
  const out: Object3D[] = [];
  for (const [key, rows] of buckets) {
    const [k, far, g] = key.split(":").map(Number);
    const source = far ? options.lod!.far[k] : list[k].object;
    const rate = options.bob?.rate ?? 1.2;
    const offset: Signal | undefined = options.bob
      ? sampledBob(options.bob.height, rate, g / groups)
      : undefined;
    out.push({
      ...source,
      // (Copies sit at their spots; the variant's own placement is not added on top.)
      position: [0, source.position[1], 0] as V3,
      options: { ...source.options, id: `${id}.${k}${far ? "f" : ""}${groups > 1 ? `-${g}` : ""}`, instances: rows, lint: false, ...(offset ? { offset } : {}) },
    });
  }
  return out;
}

/** A gentle up-and-down, `phase` (0–1) of a cycle out of step: as keyframes that loop. */
function sampledBob(height: number, rate: number, phase: number): Signal {
  const period = 1 / rate, n = 8;
  const keys: [number, V3, string][] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * period;
    keys.push([t, [0, height * 0.5 * (1 - Math.cos(2 * Math.PI * (i / n + phase))), 0], "inOutSine"]);
  }
  return { keys, loop: "repeat" } as unknown as Signal;
}

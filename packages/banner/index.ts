/**
 * banner: a flag that waves in the wind, as one 3D object.
 *
 * A position-based cloth solver (see examples/flag.ts for the same code with commentary): each
 * frame the points move under gravity and wind, then pairs of neighbours are pulled back to their
 * rest distance, then velocities are read off what moved. Its left edge is pinned.
 */
import { buffer, compute, gridMesh, repeat, simulate, simulated, uid, wgsl, type ColorInput, type Kernel, type Object3D, type Signal } from "scenewright/std";

export interface BannerOptions {
  /** Name of the object (and prefix of its nodes). */
  id?: string;
  /** [width, height] in meters. Default [3, 2]. */
  size?: [number, number];
  /** Where the pinned edge's top corner is, meters. Default [0, 3.4, 0]. */
  top?: [number, number, number];
  /** Wind speed along +X, meters per second: a number or keyframes. Default 10. */
  wind?: Signal;
  /** Points per side: more is finer and slower. Default 64. */
  detail?: number;
  color?: ColorInput;
  /** Your own `fn surface(pt: SurfacePoint, base: Surface) -> Surface` to paint the cloth (pt.uv runs 0–1 across and down). */
  shader?: Kernel;
}

/** A waving flag for stage(): `stage([banner({ wind: key([0, 2], [1, 11]) }), pole])`. */
export function banner(options: BannerOptions = {}): Object3D {
  const id = options.id ?? uid("banner");
  const size = options.size ?? [3, 2];
  const top = options.top ?? [0, 3.4, 0];
  const n = options.detail ?? 64;
  if (!(Number.isInteger(n) && n >= 8 && n <= 256)) throw new Error(`banner(): detail is the number of points per side, 8 to 256, got ${n}`);

  const HEAD = `
  struct Point { pos: vec4f, vel: vec4f, old: vec4f, normal: vec4f }     // pos.w: 1 = free, 0 = pinned
  const N = ${n}u;
  const REST = vec2f(${size[0] / (n - 1)}, ${size[1] / (n - 1)});
  const TOP = vec3f(${top[0]}, ${top[1]}, ${top[2]});
  fn at(x: i32, y: i32) -> u32 { return u32(y) * N + u32(x); }
  `;

  const move = wgsl`${HEAD}
  struct Params { wind: f32 }
  var<storage, read_write> points: array<Point>;
  fn init(i: u32) {
      let g = vec2f(f32(i % N), f32(i / N));
      points[i].pos = vec4f(TOP.x + g.x * REST.x, TOP.y - g.y * REST.y, TOP.z, select(1.0, 0.0, g.x == 0.0));
      points[i].old = points[i].pos;
  }
  fn step(i: u32, t: f32, p: Params) {
      var q = points[i];
      q.old = q.pos;
      if (q.pos.w > 0.0) {
          // Air pushes on cloth only as far as the cloth faces it: that is what makes a flag wave.
          let gust = 0.75 + 0.25 * sin(t * 2.3 - q.pos.x * 1.7) + 0.35 * (noise2(vec2f(t * 1.9, q.pos.y * 2.0)) - 0.5);
          let air = vec3f(1.0, 0.05, 0.25 * sin(t * 1.3)) * p.wind * gust - q.vel.xyz;
          let force = q.normal.xyz * dot(air, q.normal.xyz) * 3.0 + vec3f(0.0, -9.8, 0.0);
          q.vel = vec4f((q.vel.xyz + force * sw.dt) * 0.998, 0.0);
          q.pos = vec4f(q.pos.xyz + q.vel.xyz * sw.dt, 1.0);
      }
      points[i] = q;
  }`;

  // One relaxation pass. Points are paired off along one direction (a point is in exactly one
  // pair per pass, so nothing is written twice) and each pair is pulled to its rest distance.
  // Twelve passes — 6 directions × 2 ways of pairing — cover every link of the weave.
  const relax = wgsl`${HEAD}
  struct Params { dir: vec2f, phase: f32, stiff: f32 }
  var<storage, read> src: array<Point>;
  var<storage, read_write> dst: array<Point>;
  fn step(i: u32, t: f32, p: Params) {
      var q = src[i];
      let at_ = vec2i(i32(i % N), i32(i / N));
      let o = vec2i(p.dir);
      let reach = max(abs(o.x), abs(o.y));
      let along = select(at_.y, at_.x, o.x != 0) / reach;
      let leads = (along + i32(p.phase)) % 2 == 0;           // the pair's first point, or its second
      let n = at_ + select(-o, o, leads);
      if (q.pos.w > 0.0 && n.x >= 0 && n.y >= 0 && n.x < i32(N) && n.y < i32(N)) {
          let other = src[at(n.x, n.y)];
          let d = q.pos.xyz - other.pos.xyz;
          let len = max(length(d), 1e-6);
          // A pinned partner does not give way, so this point takes the whole correction.
          let share = select(0.5, 1.0, other.pos.w == 0.0);
          q.pos = vec4f(q.pos.xyz - d / len * (len - length(p.dir * REST)) * share * p.stiff, 1.0);
      }
      dst[i] = q;
  }`;

  // Velocities from what moved, and the mesh the stage draws.
  const finish = wgsl`${HEAD}
  struct MeshVertex { pos_u: vec4f, normal_v: vec4f }
  var<storage, read_write> points: array<Point>;
  var<storage, read_write> verts: array<MeshVertex>;
  fn step(i: u32) {
      var q = points[i];
      if (sw.dt > 0.0) { q.vel = vec4f((q.pos.xyz - q.old.xyz) / sw.dt, 0.0); }
      points[i].vel = q.vel;
      let x = i32(i % N); let y = i32(i / N);
      let a = points[at(min(x + 1, i32(N) - 1), y)].pos.xyz - points[at(max(x - 1, 0), y)].pos.xyz;
      let b = points[at(x, min(y + 1, i32(N) - 1))].pos.xyz - points[at(x, max(y - 1, 0))].pos.xyz;
      let n = normalize(cross(b, a));
      points[i].normal = vec4f(n, 0.0);
      verts[i] = MeshVertex(vec4f(q.pos.xyz, f32(x) / f32(N - 1u)), vec4f(n, f32(y) / f32(N - 1u)));
  }`;

  const points = buffer(n * n, { id: `${id}.points` });
  const spare = buffer(n * n, { id: `${id}.spare` });
  const verts = buffer(n * n, { id: `${id}.vertices` });
  simulate({ substeps: 12 }, () => {
    compute(move, { id: `${id}.move`, bind: { points }, params: { wind: options.wind ?? 10 } });
    repeat(2, () => {
      const links: [number, number, number][] = [[1, 0, 1], [0, 1, 1], [1, 1, 1], [1, -1, 1], [2, 0, 0.25], [0, 2, 0.25]];
      links.forEach(([dx, dy, stiff], k) => {
        for (const phase of [0, 1]) {
          const [src, dst] = (k * 2 + phase) % 2 === 0 ? [points, spare] : [spare, points];
          compute(relax, { bind: { src, dst }, params: { dir: [dx, dy], phase, stiff } });
        }
      });
    });
    compute(finish, { id: `${id}.finish`, bind: { points, verts }, init: "step" });
  });
  const reach = Math.hypot(size[0], size[1]);
  return simulated(verts, gridMesh(size, n - 1), {
    id, color: options.color ?? "#c8102e", material: "matte", shader: options.shader,
    bounds: [[top[0], top[1] - reach, top[2] - reach * 0.5], [top[0] + size[0] * 1.05, top[1] + 0.1, top[2] + reach * 0.5]],
  });
}

// Drape: a square cloth that falls under gravity and settles over a sphere and the floor.
//
// Position-based dynamics. Each frame runs `substeps` rounds. A round does four things, in order:
//   1. move:    gravity and damping; remember each point's old position.
//   2. relax:   pull every linked pair of points back toward its rest distance. Points are
//               paired off along each link direction, so each point is written by exactly one
//               invocation per pass; passes alternate between two buffers (ping-pong).
//   3. collide: push points out of the sphere and above the floor (y = 0).
//   4. finish:  velocity from how far each point moved, normals, and the mesh vertices.
// Nothing is pinned: the cloth falls and stays where the sphere and floor leave it.
import { buffer, compute, gridMesh, key, repeat, simulate, simulated, wgsl, type Kernel, type MaterialName, type Object3D, type ColorInput, type Signal } from "scenewright/std";

/** The sphere the cloth collides with. `center` is its middle in meters, `radius` in meters. */
export interface DrapeBall {
  center: [number, number, number];
  radius: number;
}

export interface DrapeOptions {
  /** Name shown by `sw inspect` and used in reports. Default "drape". */
  id?: string;
  /** Side length of the square cloth, meters. Default 1.6. */
  size?: number;
  /** Points per side (the mesh has points × points vertices). Default 64. Minimum 8. */
  points?: number;
  /** Height of the cloth above the floor when it starts flat, meters. Default 1.8. */
  height?: number;
  /** The sphere to drape over. Must be the same sphere you draw. */
  ball: DrapeBall;
  /** Base color. Default "#ffffff". */
  color?: ColorInput;
  /** Surface type. Default "matte". */
  material?: MaterialName;
  /** Your WGSL surface hook, e.g. a pattern: `fn surface(pt: SurfacePoint, base: Surface) -> Surface`. */
  shader?: Kernel;
  /** Solver rounds per frame. Default 8. */
  substeps?: number;
  /** Relaxation sweeps per round. More = stiffer cloth. Default 3. */
  iterations?: number;
  /** Fraction of velocity kept each round (0–1). Default 0.9995. */
  damping?: number;
  /** Roughness override, 0 (mirror) to 1 (chalky). */
  roughness?: Signal;
}

// Distance the cloth keeps from the sphere and the floor, so the surface does not z-fight them.
const SKIN = 0.006;

/**
 * A square cloth drawn as one stage object, simulated from the moment the scene starts.
 * It starts flat in the air at `height`, falls, lands on `ball` and on the floor (y = 0), and
 * settles. Nothing is pinned. Place the sphere yourself with the same `center` and `radius`.
 *
 * Call this inside the build function of `video()` (it creates its own buffers and simulation).
 * It gives a `simulated` object: pass it to `stage()` like any other.
 *
 * @example
 * const cloth = drape({ id: "cloth", ball: { center: [0, 0.5, 0], radius: 0.5 }, color: "#c8102e" });
 * const shot = stage([ball, cloth], { ground: { color: "#d9d3c7" } });
 */
export function drape(options: DrapeOptions): Object3D {
  const id = options.id ?? "drape";
  const n = Math.max(8, Math.round(options.points ?? 64));
  const size = options.size ?? 1.6;
  const height = options.height ?? 1.8;
  const substeps = options.substeps ?? 8;
  const iterations = options.iterations ?? 3;
  const damping = options.damping ?? 0.9995;
  const spacing = size / (n - 1);
  const { center, radius } = options.ball;
  const f = (x: number) => x.toFixed(6);

  // Shared by every kernel: the point layout and grid helpers.
  const HEAD = `
struct Point { pos: vec4f, old: vec4f, vel: vec4f, normal: vec4f }   // pos.w = 1: every point is free
const N = ${n}u;
const SPACING: f32 = ${f(spacing)};
const HEIGHT: f32 = ${f(height)};
fn at(x: i32, y: i32) -> u32 { return u32(y) * N + u32(x); }
`;

  // Start: a flat square, centered, at `height`. Each round: gravity, damping, remember old positions.
  const move = wgsl`${HEAD}
var<storage, read_write> points: array<Point>;
fn init(i: u32) {
    let g = vec2f(f32(i % N), f32(i / N));
    let xz = (g - vec2f(f32(N - 1u) * 0.5)) * SPACING;
    let p = vec4f(xz.x, HEIGHT, xz.y, 1.0);
    points[i] = Point(p, p, vec4f(0.0), vec4f(0.0, 1.0, 0.0, 0.0));
}
fn step(i: u32) {
    var q = points[i];
    q.old = q.pos;
    let v = (q.vel.xyz + vec3f(0.0, -9.8, 0.0) * sw.dt) * ${f(damping)};
    q.vel = vec4f(v, 0.0);
    q.pos = vec4f(q.pos.xyz + v * sw.dt, q.pos.w);
    points[i] = q;
}`;

  // One relaxation pass. Points are paired off along the link direction `dir` (each point is in
  // exactly one pair per pass) and each pair is pulled to its rest distance. Reads src, writes dst.
  const relax = wgsl`${HEAD}
struct Params { dir: vec2f, phase: f32, stiff: f32 }
var<storage, read> src: array<Point>;
var<storage, read_write> dst: array<Point>;
fn step(i: u32, t: f32, p: Params) {
    var q = src[i];
    let c = vec2i(i32(i % N), i32(i / N));
    let o = vec2i(p.dir);
    let reach = max(abs(o.x), abs(o.y));
    let along = select(c.y, c.x, o.x != 0) / reach;
    let leads = (along + i32(p.phase)) % 2 == 0;
    let m = c + select(-o, o, leads);
    if (m.x >= 0 && m.y >= 0 && m.x < i32(N) && m.y < i32(N)) {
        let other = src[at(m.x, m.y)];
        let d = q.pos.xyz - other.pos.xyz;
        let len = max(length(d), 1e-6);
        // Both points of a pair take half of the correction, so the pair ends up at rest length.
        q.pos = vec4f(q.pos.xyz - d / len * (len - length(p.dir * SPACING)) * 0.5 * p.stiff, q.pos.w);
    }
    dst[i] = q;
}`;

  // The sphere and the floor. Each point is moved only by its own invocation.
  const collide = wgsl`${HEAD}
struct Params { ball: vec4f }                 // xyz center, w radius
var<storage, read_write> points: array<Point>;
fn step(i: u32, t: f32, p: Params) {
    var q = points[i];
    let d = q.pos.xyz - p.ball.xyz;
    let dist = length(d);
    let r = p.ball.w + ${f(SKIN)};
    if (dist < r) {
        let dir = select(vec3f(0.0, 1.0, 0.0), d / max(dist, 1e-6), dist > 1e-6);
        q.pos = vec4f(p.ball.xyz + dir * r, q.pos.w);
    }
    if (q.pos.y < ${f(SKIN)}) {
        q.pos = vec4f(q.pos.x, ${f(SKIN)}, q.pos.z, q.pos.w);
    }
    points[i] = q;
}`;

  // Velocity from how far each point moved this round, normals from its neighbors, and the mesh.
  const finish = wgsl`${HEAD}
struct MeshVertex { pos_u: vec4f, normal_v: vec4f }
var<storage, read_write> points: array<Point>;
var<storage, read_write> verts: array<MeshVertex>;
fn step(i: u32) {
    let q = points[i];
    if (sw.dt > 0.0) { points[i].vel = vec4f((q.pos.xyz - q.old.xyz) / sw.dt, 0.0); }
    let x = i32(i % N); let y = i32(i / N);
    let a = points[at(min(x + 1, i32(N) - 1), y)].pos.xyz - points[at(max(x - 1, 0), y)].pos.xyz;
    let b = points[at(x, min(y + 1, i32(N) - 1))].pos.xyz - points[at(x, max(y - 1, 0))].pos.xyz;
    let nrm = normalize(cross(b, a));
    points[i].normal = vec4f(nrm, 0.0);
    let u = f32(x) / f32(N - 1u);
    let v = f32(y) / f32(N - 1u);
    verts[i] = MeshVertex(vec4f(q.pos.xyz, u), vec4f(nrm, v));
}`;

  const points = buffer(n * n, { id: `${id}.points` });
  const spare = buffer(n * n, { id: `${id}.spare` });
  const verts = buffer(n * n, { id: `${id}.vertices` });

  // Links: [dx, dy, stiffness]. Structural links keep the cloth from stretching, the diagonals
  // stop it shearing, and the two-apart links resist bending (softer, so it can fold).
  const links: [number, number, number][] = [[1, 0, 1], [0, 1, 1], [1, 1, 0.6], [1, -1, 0.6], [2, 0, 0.15], [0, 2, 0.15]];

  simulate({ substeps }, () => {
    compute(move, { id: `${id}.move`, bind: { points } });
    repeat(iterations, () => {
      for (const [dx, dy, stiff] of links) {
        for (const phase of [0, 1]) {
          const [src, dst] = phase === 0 ? [points, spare] : [spare, points];
          compute(relax, { bind: { src, dst }, params: { dir: [dx, dy], phase, stiff } });
        }
      }
    });
    compute(collide, { id: `${id}.collide`, bind: { points }, params: { ball: [center[0], center[1], center[2], radius] } });
    compute(finish, { id: `${id}.finish`, bind: { points, verts }, init: "step" });
  });

  const half = size / 2 + 0.05;
  return simulated(verts, gridMesh([size, size], n - 1), {
    id,
    color: options.color ?? "#ffffff",
    material: options.material ?? "matte",
    ...(options.roughness !== undefined ? { roughness: options.roughness } : {}),
    shader: options.shader,
    bounds: [[-half, 0, -half], [half, height + 0.1, half]],
  });
}

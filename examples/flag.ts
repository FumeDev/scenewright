// A flag in the wind: a cloth solver in ~60 lines of WGSL, drawn by the 3D stage.
// Position-based dynamics: move the points, then pull every pair of neighbors back toward its
// rest distance a few times, then read the velocities off what moved.
import { buffer, compute, cylinder, gridMesh, key, orbit, over, repeat, simulate, simulated, solid, stage, video, wgsl, rgb } from "scenewright/std";

const N = 64;                 // points per side
const SIZE = [3, 2];          // meters

const HEAD = `
struct Point { pos: vec4f, vel: vec4f, old: vec4f, normal: vec4f }     // pos.w: 1 = free, 0 = pinned
const N = ${N}u;
const REST = vec2f(${SIZE[0] / (N - 1)}, ${SIZE[1] / (N - 1)});
fn at(x: i32, y: i32) -> u32 { return u32(y) * N + u32(x); }
`;

const move = wgsl`${HEAD}
struct Params { wind: f32 }
var<storage, read_write> points: array<Point>;
fn init(i: u32) {
    let g = vec2f(f32(i % N), f32(i / N));
    points[i].pos = vec4f(g.x * REST.x, 3.4 - g.y * REST.y, 0.0, select(1.0, 0.0, g.x == 0.0));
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

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const points = buffer(N * N, { id: "points" });
  const spare = buffer(N * N, { id: "points.spare" });
  const verts = buffer(N * N, { id: "flag.vertices" });
  simulate({ substeps: 12 }, () => {
    compute(move, { id: "move", bind: { points }, params: { wind: key([0, 2], [1, 11, "outCubic"], [4.4, 11], [5.6, 3, "inOutCubic"]) } });
    repeat(2, () => {
      // Along the weave, across it (shear), and two apart (bending, softer).
      const links: [number, number, number][] = [[1, 0, 1], [0, 1, 1], [1, 1, 1], [1, -1, 1], [2, 0, 0.25], [0, 2, 0.25]];
      links.forEach(([dx, dy, stiff], n) => {
        for (const phase of [0, 1]) {
          const [src, dst] = (n * 2 + phase) % 2 === 0 ? [points, spare] : [spare, points];
          compute(relax, { bind: { src, dst }, params: { dir: [dx, dy], phase, stiff } });
        }
      });
    });
    compute(finish, { id: "finish", bind: { points, verts }, init: "step" });
  });

  const flag = simulated(verts, gridMesh(SIZE as [number, number], N - 1), {
    id: "flag", color: "#c8102e", material: "matte", bounds: [[0, 1.2, -1.2], [3.2, 3.5, 1.2]],
    shader: wgsl`fn surface(pt: SurfacePoint, base: Surface) -> Surface {
        var s = base;
        // A white cross, in the cloth's own coordinates, so it bends with it.
        if (abs(pt.uv.x - 0.36) < 0.07 || abs(pt.uv.y - 0.5) < 0.105) { s.color = vec3f(0.9); }
        return s;
    }`,
  });
  const pole = cylinder({ id: "pole", radius: 0.035, height: 3.6, on: [-0.04, 0], material: "metal", color: "#b8bcc4" });
  const shot = stage([flag, pole], {
    lighting: "sunset", sun: { azimuth: -30, elevation: 38, intensity: 1.1 },
    camera: orbit({ target: [1.4, 2.2, 0], distance: 7.5, azimuth: key([0, 12], [6, 28]), elevation: 6 }),
  });
  return over(solid(rgb("#9cc3e6")), shot);
});

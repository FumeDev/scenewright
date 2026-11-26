/**
 * Scenewright Gaussian splats: captured places as a renderable, light-giving part of a scene.
 *
 * A splat capture is a few hundred thousand to a few million soft, colored ellipsoids. Like the
 * rest of the standard library, drawing them is ordinary code on core nodes:
 *
 *   derive()  one compute kernel gives every splat its distance from the camera, then a sorting
 *             network (log² n passes of a compare-and-swap kernel) orders them far to near
 *   draw()    one instanced quad per splat, each a projected Gaussian, blended back to front
 *
 * On top of that: splatPanorama() looks around from a point inside the capture, which is what
 * lets a stage be lit by it, and inSplats() puts 3D objects into the capture — lit by it,
 * hidden behind what is in front of them, casting shadows onto its floor.
 *
 * Space: the stage's — meters, +Y up. Captures come in their trainer's own space (often Y down
 * and arbitrary scale): place them with `rotate`, `scale` and `position`.
 */
import {
  buffer, compute, dataFile, derive, draw, image, repeat, rgb, uid, videoInfo,
  type Buf, type ColorInput, type Signal, type Tex,
} from "scenewright";
import { bounds3, environment, stage, stageDepth, type Camera, type Object3D, type StageOptions } from "scenewright/stage";

type V3 = [number, number, number];

/** A set of splats on the GPU, and where it has been put. */
export interface SplatCloud {
  readonly id: string;
  /** One `Splat` per element (see dataFile("…", "splats") for the layout). */
  readonly splats: Buf;
  readonly count: number;
  /** Box around the splat centers, in the capture's own space. */
  readonly bounds: [V3, V3];
  readonly position: V3;
  /** Degrees about [X, Y, Z]. */
  readonly rotate: V3;
  readonly scale: number;
}

export interface PlaceOptions {
  id?: string;
  /** Where the capture's origin goes, meters. */
  position?: V3;
  /** Degrees about [X, Y, Z]. Captures from COLMAP-based trainers are Y-down: `rotate: [180, 0, 0]`. */
  rotate?: V3;
  /** Size multiplier, to bring the capture to meters. */
  scale?: number;
}

/**
 * Load a Gaussian splat capture: the .ply a 3D Gaussian Splatting trainer writes, or a .splat
 * file. The path is relative to the calling script. Only the base color of each splat is used
 * (no view-dependent color).
 */
export function loadSplats(src: string, options: PlaceOptions = {}): SplatCloud {
  const file = dataFile(src, "splats");
  const id = options.id ?? uid("splats");
  const b = file.bounds ?? [[-1, -1, -1], [1, 1, 1]];
  return {
    id, splats: buffer(file.count, { id: `${id}.data`, file }), count: file.count, bounds: [b[0] as V3, b[1] as V3],
    position: options.position ?? [0, 0, 0], rotate: options.rotate ?? [0, 0, 0], scale: options.scale ?? 1,
  };
}

export interface SplatRow {
  /** Center, meters. */
  at: V3;
  /** Radius along each of its own axes (one standard deviation), meters: a number for a ball, [x, y, z] for an ellipsoid. A flat disc is [r, r, tiny]. */
  size: number | V3;
  /** Degrees about [X, Y, Z], turning the ellipsoid's axes. */
  turn?: V3;
  color: ColorInput;
  /** 0–1. Default 1. */
  opacity?: number;
}

/** Splats written by the script itself: procedural clouds, stylized scenes, tests. */
export function splatCloud(rows: SplatRow[], options: PlaceOptions = {}): SplatCloud {
  if (rows.length === 0) throw new Error("splatCloud(): needs at least one splat");
  const id = options.id ?? uid("splats");
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  const data = rows.map((r) => {
    const s = typeof r.size === "number" ? [r.size, r.size, r.size] : r.size;
    const m = rotation(r.turn ?? [0, 0, 0]).map((row) => row.map((v, j) => v * s[j]));
    const cov = (i: number, j: number) => m[i][0] * m[j][0] + m[i][1] * m[j][1] + m[i][2] * m[j][2];
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], r.at[k]);
      hi[k] = Math.max(hi[k], r.at[k]);
    }
    return [...r.at, r.opacity ?? 1, cov(0, 0), cov(0, 1), cov(0, 2), 0, cov(1, 1), cov(1, 2), cov(2, 2), 0, ...rgb(r.color), 0];
  });
  return {
    id, splats: buffer(rows.length, { id: `${id}.data`, data }), count: rows.length, bounds: [lo, hi],
    position: options.position ?? [0, 0, 0], rotate: options.rotate ?? [0, 0, 0], scale: options.scale ?? 1,
  };
}

/** The stage's rotation order (turn about Y after tilting about X and rolling about Z), as rows. */
function rotation(deg: V3): number[][] {
  const [x, y, z] = deg.map((d) => (d * Math.PI) / 180);
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  const rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]], ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]];
  const mul = (a: number[][], b: number[][]) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
  return mul(ry, mul(rx, rz));
}

// ---------------------------------------------------------------- WGSL

// Layout note (as in the stage library): vec3 fields first, then a vec2 pad, then scalars.
const SPLAT_WGSL = /* wgsl */ `
struct Splat { pos_opacity: vec4f, cov_a: vec4f, cov_b: vec4f, color: vec4f }
struct SortKey { depth: f32, id: u32 }
struct Params {
    cam_target: vec3f, eye: vec3f, forward: vec3f, up: vec3f, m_position: vec3f, m_rotate: vec3f,
    pad: vec2f,
    cam_azimuth: f32, cam_elevation: f32, cam_distance: f32, cam_fov: f32, fixed_view: f32,
    m_scale: f32, count: f32, radial: f32, near: f32,
}

fn splat_rotation(deg: vec3f) -> mat3x3f {
    let r = radians(deg);
    let cx = cos(r.x); let sx = sin(r.x); let cy = cos(r.y); let sy = sin(r.y); let cz = cos(r.z); let sz = sin(r.z);
    let rx = mat3x3f(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
    let ry = mat3x3f(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
    let rz = mat3x3f(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
    return ry * rx * rz;
}

/// The camera: where it is, and its right, up and forward directions (columns).
struct SplatView { eye: vec3f, axes: mat3x3f }
fn splat_view(p: Params) -> SplatView {
    var eye = p.eye;
    var f = normalize(p.forward);
    var hint = p.up;
    if (p.fixed_view < 0.5) {
        // The stage's orbit camera, exactly.
        let az = radians(p.cam_azimuth);
        let el = radians(p.cam_elevation);
        eye = p.cam_target + p.cam_distance * vec3f(sin(az) * cos(el), sin(el), cos(az) * cos(el));
        f = normalize(p.cam_target - eye);
        hint = vec3f(0.0, 1.0, 0.0);
        if (abs(p.cam_elevation) > 89.0) { hint = vec3f(-sin(az), 0.0, -cos(az)) * sign(p.cam_elevation); }
    }
    let r = normalize(cross(f, hint));
    return SplatView(eye, mat3x3f(r, cross(r, f), f));
}

fn splat_world(local: vec3f, p: Params) -> vec3f {
    return splat_rotation(p.m_rotate) * (local * p.m_scale) + p.m_position;
}
`;

const KEYS = SPLAT_WGSL + `
var<storage, read> splats: array<Splat>;
var<storage, read_write> order: array<SortKey>;
/// Every splat's sorting key: the far ones first. What cannot be seen goes to the very end.
fn step(i: u32, p: Params) {
    var key = SortKey(1e30, 0xffffffffu);
    if (i < u32(p.count)) {
        let view = splat_view(p);
        let d = splat_world(splats[i].pos_opacity.xyz, p) - view.eye;
        var depth = dot(d, view.axes[2]);
        if (p.radial > 0.5) { depth = length(d); }
        if (depth > p.near) { key = SortKey(-depth, i); }
    }
    order[i] = key;
}
`;

// One pass of a bitonic sorting network. Elements are paired off (i with i ^ reach); the lower
// one of each pair reads both and swaps them if they are out of order, so no element is touched
// by two invocations. After all passes the keys ascend.
const SORT_PASS = `
struct SortKey { depth: f32, id: u32 }
struct Pass { block: u32, reach: u32 }
var<storage, read_write> order: array<SortKey>;
var<storage, read> passes: array<Pass>;
fn step(i: u32) {
    let s = passes[sw.iteration];
    let other = i ^ s.reach;
    if (other <= i) { return; }
    let a = order[i];
    let b = order[other];
    let rising = (i & s.block) == 0u;
    if ((rising && a.depth > b.depth) || (!rising && a.depth < b.depth)) {
        order[i] = b;
        order[other] = a;
    }
}
`;

const DRAW = SPLAT_WGSL + `
var<storage, read> splats: array<Splat>;
var<storage, read> order: array<SortKey>;
//FRONT var splat_limit: texture_2d<f32>;

struct SplatV {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
    @location(1) color: vec3f,
    @location(2) opacity: f32,
    @location(3) depth: f32,
}

fn vertex(instance: u32, vertex: u32, p: Params) -> SplatV {
    var out = SplatV(vec4f(2.0, 2.0, 2.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0, 0.0);
    let key = order[instance];
    if (key.id == 0xffffffffu) { return out; }
    let s = splats[key.id];
    let view = splat_view(p);
    let d = splat_world(s.pos_opacity.xyz, p) - view.eye;
    let v = vec3f(dot(d, view.axes[0]), dot(d, view.axes[1]), dot(d, view.axes[2]));
    if (v.z < p.near) { return out; }

    // The Gaussian as it lands on the screen: its covariance through the camera's projection.
    let tan_half = tan(radians(p.cam_fov) * 0.5);
    let aspect = sw.resolution.x / sw.resolution.y;
    let focal = sw.resolution.y / (2.0 * tan_half);
    let rot = splat_rotation(p.m_rotate);
    // The projection is taken as straight near the splat's center. Far outside the picture that
    // stops being true and the footprint would balloon over everything: hold it at the edge's.
    let edge = 1.3 * vec2f(tan_half * aspect, tan_half);
    let slope = clamp(v.xy / v.z, -edge, edge);
    let t0 = (view.axes[0] - view.axes[2] * slope.x) * (focal / v.z);
    let t1 = (view.axes[1] - view.axes[2] * slope.y) * (focal / v.z);
    let l0 = t0 * rot;     // the same directions in the capture's own space (rot is orthonormal)
    let l1 = t1 * rot;
    let cov = mat3x3f(s.cov_a.xyz, vec3f(s.cov_a.y, s.cov_b.xy), vec3f(s.cov_a.z, s.cov_b.y, s.cov_b.z));
    let k = p.m_scale * p.m_scale;
    // A little blur (0.3 px) keeps splats smaller than a pixel from flickering.
    let a = dot(l0, cov * l0) * k + 0.3;
    let b = dot(l0, cov * l1) * k;
    let c = dot(l1, cov * l1) * k + 0.3;
    let mid = (a + c) * 0.5;
    let spread = sqrt(max(mid * mid - (a * c - b * b), 0.0));
    let major = mid + spread;
    let minor = max(mid - spread, 0.05);
    var axis = vec2f(1.0, 0.0);
    if (abs(b) > 1e-6) { axis = normalize(vec2f(b, major - a)); } else if (c > a) { axis = vec2f(0.0, 1.0); }
    let corner = quad_corner(vertex);
    // The quad reaches to where the splat has faded below what the fragment keeps (3.3 standard
    // deviations), and no further than a few screens.
    let reach = min(3.3 * sqrt(vec2f(major, minor)), vec2f(4096.0));
    let px = axis * corner.x * reach.x + vec2f(-axis.y, axis.x) * corner.y * reach.y;
    let ndc = vec2f(v.x / (v.z * tan_half * aspect), v.y / (v.z * tan_half)) + px * 2.0 / sw.resolution;
    out.position = vec4f(ndc, 0.5, 1.0);
    out.uv = corner * 3.3;
    out.color = s.color.rgb;
    out.opacity = s.pos_opacity.w;
    out.depth = v.z;
    return out;
}

fn fragment(v: SplatV) -> vec4f {
    let a = v.opacity * exp(-0.5 * dot(v.uv, v.uv));
    if (a < 0.004) { discard; }
//FRONT    if (v.depth >= textureLoad(splat_limit, vec2i(v.position.xy), 0).r) { discard; }
    return vec4f(v.color, a);
}
`;

// Six square views from one point → one panorama (longitude across, latitude down, +Z in the middle).
const PANORAMA = `
struct Params { boost: f32 }
var face0: texture_2d<f32>;
var face1: texture_2d<f32>;
var face2: texture_2d<f32>;
var face3: texture_2d<f32>;
var face4: texture_2d<f32>;
var face5: texture_2d<f32>;
fn look(tex: texture_2d<f32>, d: vec3f, f: vec3f, hint: vec3f) -> vec3f {
    let r = normalize(cross(f, hint));
    let u = cross(r, f);
    let at = vec2f(dot(d, r), dot(d, u)) / dot(d, f);
    let c = textureSampleLevel(tex, linear_sampler, vec2f(at.x * 0.5 + 0.5, 0.5 - at.y * 0.5), 0.0);
    return c.rgb;
}
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let lon = (uv.x - 0.5) * 6.2831853;
    let lat = uv.y * 3.14159265;
    let d = vec3f(sin(lon) * sin(lat), cos(lat), cos(lon) * sin(lat));
    let m = abs(d);
    var c = vec3f(0.0);
    let y = vec3f(0.0, 1.0, 0.0);
    if (m.x >= m.y && m.x >= m.z) {
        if (d.x > 0.0) { c = look(face0, d, vec3f(1.0, 0.0, 0.0), y); } else { c = look(face1, d, vec3f(-1.0, 0.0, 0.0), y); }
    } else if (m.y >= m.z) {
        if (d.y > 0.0) { c = look(face2, d, vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, -1.0)); } else { c = look(face3, d, vec3f(0.0, -1.0, 0.0), vec3f(0.0, 0.0, 1.0)); }
    } else {
        if (d.z > 0.0) { c = look(face4, d, vec3f(0.0, 0.0, 1.0), y); } else { c = look(face5, d, vec3f(0.0, 0.0, -1.0), y); }
    }
    // A capture stores what a display shows, so a window and a white wall are both "1".
    // Give back some of the range the brightest areas had, so they act as the lights they are.
    let peak = max(c.r, max(c.g, c.b));
    return vec4f(c * (1.0 + (p.boost - 1.0) * smoothstep(0.6, 1.0, peak)), 1.0);
}
`;

// objects over everything, with what stands in front of them put back on top.
const INSERT = `
var everything: texture_2d<f32>;
var front: texture_2d<f32>;
var objects: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let all = sample(everything, uv);
    let f = sample(front, uv);
    let o = sample(objects, uv);
    return (1.0 - o.a) * all + o.a * f + (1.0 - f.a) * o;
}
`;

// ---------------------------------------------------------------- nodes

interface View {
  cam_target: Signal; cam_azimuth: Signal; cam_elevation: Signal; cam_distance: Signal; cam_fov: Signal;
  eye: V3; forward: V3; up: V3; fixed_view: number; radial: number;
}

function orbitView(camera: Camera, what: string): View {
  const target = camera?.target;
  const point = Array.isArray(target) ? typeof target[0] === "number" : !!target && Array.isArray((target as { keys?: unknown }).keys);
  if (!point || camera.distance === undefined) {
    throw new Error(`${what}: the camera must be explicit — give \`target: [x, y, z]\` (a point) and \`distance\` (meters). A capture has no objects for the camera to frame by itself`);
  }
  return {
    cam_target: target as unknown as Signal, cam_azimuth: camera.azimuth ?? 25, cam_elevation: camera.elevation ?? 15, cam_distance: camera.distance,
    cam_fov: camera.fov ?? 35, eye: [0, 0, 0], forward: [0, 0, -1], up: [0, 1, 0], fixed_view: 0, radial: 0,
  };
}

function paramsOf(cloud: SplatCloud, view: View): Record<string, Signal> {
  return { ...view, m_position: cloud.position, m_rotate: cloud.rotate, m_scale: cloud.scale, count: cloud.count, near: 0.05, pad: [0, 0] };
}

const orders = new Map<string, Buf>();

/** The cloud's splats in drawing order for one view: far to near. Views with the same order share it. */
function sorted(cloud: SplatCloud, view: View, id: string): Buf {
  // Distance along the view for a camera; distance from the point for a look-around (any direction).
  const key = `${cloud.id}|${JSON.stringify(view.radial ? [view.eye] : view)}`;
  const had = orders.get(key);
  if (had) return had;
  let size = 1, bits = 0;
  while (size < cloud.count) {
    size *= 2;
    bits += 1;
  }
  const order = buffer(size, { id: `${id}.order` });
  const passes: [number, number][] = [];
  for (let block = 2; block <= size; block *= 2) {
    for (let reach = block / 2; reach >= 1; reach /= 2) passes.push([block, reach]);
  }
  derive(() => {
    compute(KEYS, { id: `${id}.keys`, bind: { splats: cloud.splats, order }, count: size, params: paramsOf(cloud, view) });
    if (passes.length > 0) {
      const table = buffer(passes.length, { id: `${id}.passes`, data: passes });
      repeat(passes.length, () => compute(SORT_PASS, { id: `${id}.sort`, bind: { order, passes: table }, count: size }));
    }
  });
  void bits;
  orders.set(key, order);
  return order;
}

export interface SplatOptions {
  id?: string;
  /** The stage's camera type. Needs `target: [x, y, z]` and `distance`. */
  camera: Camera;
  /** Only draw what is nearer than this depth picture (from stageDepth()): the layer in front of some objects. */
  inFrontOf?: Tex;
}

/**
 * Draw a splat capture as the camera sees it. The result is premultiplied and transparent
 * where the capture has nothing, like every other picture: `over(sky, splats(room, { camera }))`.
 */
export function splats(cloud: SplatCloud, options: SplatOptions): Tex {
  const id = options.id ?? uid("splatview");
  const view = orbitView(options.camera, "splats()");
  const order = sorted(cloud, view, id);
  return draw(options.inFrontOf ? DRAW.replace(/\/\/FRONT/g, "") : DRAW, {
    id, instances: cloud.count, blend: "alpha", clear: [0, 0, 0, 0], params: paramsOf(cloud, view),
    bind: { splats: cloud.splats, order, ...(options.inFrontOf ? { splat_limit: options.inFrontOf } : {}) },
  });
}

/**
 * What the capture looks like in every direction from the point `at`: a panorama, twice as
 * wide as tall. This is what lights objects placed there: `environment(splatPanorama(room, { at }))`.
 * `boost` (default 3) multiplies the brightest areas — windows, lamps — because a capture stores
 * display colors, in which a lamp is no brighter than a white wall; 1 leaves colors as they are.
 */
export function splatPanorama(cloud: SplatCloud, options: { at: V3; id?: string; face?: number; boost?: number }): Tex {
  const id = options.id ?? uid("panorama");
  const face = options.face ?? 384;
  const looks: [V3, V3][] = [
    [[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, -1]], [[0, -1, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]],
  ];
  const base: View = { cam_target: [0, 0, 0], cam_azimuth: 0, cam_elevation: 0, cam_distance: 1, cam_fov: 90, eye: options.at, forward: [0, 0, 1], up: [0, 1, 0], fixed_view: 1, radial: 1 };
  // One order serves all six views: far to near from the point is right in every direction.
  const order = sorted(cloud, base, id);
  const faces = looks.map(([forward, up], n) => draw(DRAW, {
    id: `${id}.face${n}`, size: [face, face], instances: cloud.count, blend: "alpha", clear: [0, 0, 0, 1],
    params: paramsOf(cloud, { ...base, forward, up }), bind: { splats: cloud.splats, order },
  }));
  return image(PANORAMA, {
    id, size: [face * 4, face * 2], params: { boost: options.boost ?? 3 },
    bind: { face0: faces[0], face1: faces[1], face2: faces[2], face3: faces[3], face4: faces[4], face5: faces[5] },
  });
}

export interface InSplatsOptions extends StageOptions {
  /** Needs `target: [x, y, z]` and `distance`. */
  camera: Camera;
  /** The point the objects are lit from. Default: the middle of the objects. */
  lightAt?: V3;
  /** See splatPanorama(). Default 3. */
  boost?: number;
  /** Strength of the capture's light on the objects. Default 1. */
  intensity?: number;
  /**
   * How uneven the capture's floor is, meters (default 0.06). Splats within this height of
   * y = 0 are the floor that shadows fall on; anything higher stands in front of them.
   */
  floorTolerance?: number;
}

/**
 * Put 3D objects into a splat capture. They are lit by the capture as seen from where they
 * stand, mirror it if they are shiny, are hidden by whatever in the capture is nearer to the
 * camera, and their shadows fall on the floor at y = 0 (place the capture so its floor is there).
 * Every stage option works; `render: "pathtrace"` gives the soft shadows and true reflections.
 *
 *   const room = loadSplats("./room.ply", { rotate: [180, 0, 0] });
 *   const camera = orbit({ target: [0, 0.6, 0], distance: 5, azimuth: key([0, -20], [6, 30]) });
 *   return inSplats(room, [sphere({ radius: 0.5, material: "chrome" })], { camera, render: "pathtrace" });
 */
export function inSplats(cloud: SplatCloud, objects: Object3D[], options: InSplatsOptions): Tex {
  const { lightAt, boost, intensity, floorTolerance, id: given, ...rest } = options;
  const id = given ?? uid("insplats");
  orbitView(options.camera, "inSplats()");
  let at = lightAt;
  if (!at) {
    const boxes = objects.map(bounds3);
    at = [0, 1, 2].map((k) => (Math.min(...boxes.map((b) => b.min[k])) + Math.max(...boxes.map((b) => b.max[k]))) / 2) as V3;
  }
  const light = environment(splatPanorama(cloud, { at, boost, id: `${id}.panorama` }), { intensity, id: `${id}.light` });
  const shot = stage(objects, { ...rest, environment: light, id: `${id}.objects` });
  const everything = splats(cloud, { camera: options.camera, id: `${id}.splats` });
  const front = splats(cloud, { camera: options.camera, inFrontOf: stageDepth(shot, { floorLift: floorTolerance ?? 0.06 }), id: `${id}.front` });
  void videoInfo;
  return image(INSERT, { id, bind: { everything, front, objects: shot } });
}

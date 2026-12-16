/**
 * Build a native scene inside a film, or return s.operations() from an .ops.ts
 * file for sw do. Both routes use the same scene evaluator, cameras and meshes.
 */
import { buffer, image, readText, scriptStack, type Anchor, type Buf, type ImageOptions,
  type Kernel, type Keyframes, type Sampled, type Signal, type Tex } from "scenewright";
import { program, type Displacement, type Expression, type Operation, type Part, type Scalar,
  type SensorResponse, type Shape, type Shot, type Spectrum, type TextureSet, type Track,
  type V3, type Vector, type WorldPhysics } from "scenewright/scene";
import { stageBindings, stageDepth, stagePass, type StageBindings, type StageOptions } from "scenewright/stage";
import { nativeLayer, type View } from "scenewright/world";

export { material, dominoChain } from "scenewright/scene";
export type { Operation, V3, Track, SurfaceOptions } from "scenewright/scene";
export type { View } from "scenewright/world";

declare const __sw: {
  inspectScene(ops: string, from: string): string;
  motionScene?(ops: string, from: string): number;
  motionPoint(snapshot: number, path: string, t: number, local: V3, screen: boolean): V3;
};

type V2 = [number, number];
type Animated<T> = Track<T> | Keyframes | Sampled;
type Color = string | Track<V3> | Keyframes;
export interface Finish {
  base?: string; color?: Color; roughness?: Animated<number>; metallic?: Animated<number>;
  emissive?: Animated<V3>; sampleEmission?: boolean; transmission?: Animated<number>;
  translucency?: Animated<number>; scatter?: number; ior?: number;
  coat?: { weight?: number; roughness?: number; ior?: number };
  image?: string; imageMap?: "box" | "uv"; imageSize?: number | V2; imageBump?: number;
  textures?: TextureSet; displacement?: Displacement;
  mix?: { a: string; b: string; weight: Scalar; mode?: "parameters" | "lobes" };
  channels?: Record<string, Expression | { spectrum: Spectrum }>;
  heightStep?: number; shader?: string;
}

type Place = { gap?: number } & (
  | { on: string; at?: V2 }
  | { beside: string; side: "left" | "right" | "front" | "back"; at?: [number] }
);

/** Named objects form a hierarchy via slash-separated paths. Position and
 * rotation are measured about the parent's origin in meters and degrees. */
export interface Pose extends Pick<Part, "constraints" | "contacts" | "drivers" | "physics" |
  "cloth" | "rig" | "rigBind" | "joint" | "skin" | "deform"> {
  position?: Animated<V3>; place?: Place; rotation?: Animated<V3>; scale?: Animated<number | V3>;
  visible?: Animated<number>; castShadow?: boolean; check?: boolean; tags?: string[]; note?: string;
  material?: string | Finish; color?: Color;
  instances?: { pos: V3; scale?: number; yaw?: number; tint?: V3 }[];
}
type Target = string | string[] | Animated<V3>;
export interface Camera {
  target?: Target; azimuth?: Animated<number>; elevation?: Animated<number>; distance?: Animated<number>;
  fill?: number; fov?: Animated<number>; position?: V3; lookAt?: Target; travel?: Animated<V3>;
  frameFill?: number; zoomRate?: number; damping?: number; targetOffset?: V3;
  focus?: string | Animated<number>; blur?: number; aperture?: number; apertureBlades?: number;
  sensorMm?: V2; focalLengthMm?: Animated<number>; shutterSeconds?: number;
  rollingReadoutSeconds?: number; readoutBands?: number; iso?: number; cuts?: number[];
}
export interface Lights {
  lighting?: "studio" | "soft" | "sunset" | "night";
  sun?: { azimuth?: number; elevation?: number; intensity?: number; size?: number; color?: string; spectrum?: Spectrum };
  ambient?: { sky?: string; ground?: string; intensity?: number };
  environment?: { image?: string; shader?: string; field?: Vector; rotation?: number; intensity?: number; width?: number; backdrop?: boolean };
  ground?: boolean | { color?: string; roughness?: number; material?: string };
  background?: string; physics?: WorldPhysics;
  fog?: StageOptions["fog"];
  volume?: { scattering?: number; absorption?: number; anisotropy?: number; radius?: number; center?: V3; shader?: string; field?: Scalar };
}
export interface Settings {
  size?: V2; duration?: number; fps?: number; engine?: "pathtrace" | "realtime";
  camera?: string; shots?: Shot[]; samples?: number; bounces?: number; shutter?: number;
  exposure?: number; motionSubsteps?: number; denoiseStrength?: number; adaptiveThreshold?: number;
  indirectClamp?: number; caustics?: { radius: number; photons?: number }; textureBudgetMiB?: number;
  sensorResponse?: SensorResponse;
  lens?: { vignette?: number; grain?: number; bloom?: number; distortion?: number; dispersion?: number; balance?: V3 };
}

export interface SceneReport {
  extent: { min: V3; max: V3; size: V3 } | null;
  objects: Record<string, { kind: string; center: V3 | null; size: V3 | null; min: V3 | null;
    max: V3 | null; origin: V3; position: V3; moves: boolean; restsOn: string | null; tags: string[] }>;
  cameras: Record<string, { target: V3; eye: V3; distance: number; azimuth: number; elevation: number; fov: number; active: boolean }>;
  issues: { level: string; about: string; message: string }[];
  physics: { until: number; steps: number; notes: string[] } | null;
}

type Body = Pose & { shape?: Shape; definition?: string; params?: Record<string, unknown> };
type Edit = Operation | Operation[];
export interface StudioOptions { world?: Lights; render?: Settings; materials?: Record<string, Finish> }

/** No active video is needed until render() or frame(). */
export function studio(options: StudioOptions = {}): Studio {
  const s = new Studio();
  if (options.world) s.world(options.world);
  if (options.render) s.settings(options.render);
  for (const [name, finish] of Object.entries(options.materials ?? {})) s.material(name, finish);
  return s;
}

/** Typed native geometry, cameras and lighting. Object helpers return paths. */
export class Studio {
  private readonly ops: Operation[] = [];
  private snapshot?: number;

  private samplePoint(path: string, time: number, local: V3, screen: boolean): V3 {
    if (!__sw.motionScene) throw Error("Use pointAt or screenAt inside a rehearse sample with sw verify film.ts");
    this.snapshot ??= __sw.motionScene(JSON.stringify(this.operations()), scriptStack()[0]?.file ?? "");
    return __sw.motionPoint(this.snapshot, path, time, local, screen);
  }
  /** In a rehearse sample, follow a local point through native object animation, constraints
   * and parents. Seconds and metres. Measures its coordinate frame, excluding mesh deformation. */
  pointAt(path: string, time: number, local: V3 = [0,0,0]): V3 {
    return this.samplePoint(path, time, local, false);
  }
  /** In a rehearse sample, project a local point to [xPx,yPx,depthMetres] in the default
   * studio shot. Top-left origin. Excludes occlusion, lens effects and view overrides. */
  screenAt(path: string, time: number, local: V3 = [0,0,0]): V3 {
    return this.samplePoint(path, time, local, true);
  }

  /** Incorporate ordinary scene operations, including generated mechanisms. */
  use(...edits: Edit[]): this {
    for (const edit of edits) {
      for (const op of Array.isArray(edit) ? edit : [edit]) {
        if (!op || typeof op.op !== "string") throw new TypeError("studio.use() needs scene operations with an op field");
        this.snapshot = undefined;
        this.ops.push(op);
      }
    }
    return this;
  }
  /** Read the operation array written by sw direct ... -o edits.json. */
  edits(file: string): this {
    const ops = JSON.parse(readText(file));
    if (!Array.isArray(ops)) throw new TypeError(file + " must contain an operation array. Use sw direct ... -o edits.json");
    return this.use(ops);
  }
  operations(): Operation[] { return program(this.ops); }
  /** Native placement, bounds, camera framing and issues at rest. */
  inspect(): SceneReport {
    return JSON.parse(__sw.inspectScene(JSON.stringify(this.operations()), scriptStack()[0]?.file ?? ""));
  }

  world(options: Lights): this { return this.use({ op: "world", ...options }); }
  settings(options: Settings): this { return this.use({ op: "render", ...options }); }
  material(name: string, finish: Finish): string {
    this.use({ op: "material", name, ...finish });
    return name;
  }
  camera(name: string, camera: Camera): string {
    this.use({ op: "camera", name, ...camera });
    return name;
  }
  /** Return the exact path for use in camera targets, constraints and effects. */
  add(path: string, body: Body): string {
    this.use({ op: "add", path, ...body });
    return path;
  }
  set(path: string, body: Body): this { return this.use({ op: "set", path, ...body }); }
  group(path: string, pose: Pose = {}): string {
    return this.add(path, pose.place ? pose : { position: [0, 0, 0], ...pose });
  }
  box(path: string, { size, radius, soft, ...pose }: Pose & { size: V3; radius?: number; soft?: number }): string {
    return this.add(path, { ...pose, shape: { kind: "box", size, radius, soft } });
  }
  sphere(path: string, { radius, ...pose }: Pose & { radius: number }): string {
    return this.add(path, { ...pose, shape: { kind: "sphere", radius } });
  }
  cylinder(path: string, { radius, height, topRadius, ...pose }: Pose & { radius: number; height: number; topRadius?: number }): string {
    return this.add(path, { ...pose, shape: { kind: "cylinder", radius, height, topRadius } });
  }
  cone(path: string, { radius, height, ...pose }: Pose & { radius: number; height: number }): string {
    return this.add(path, { ...pose, shape: { kind: "cone", radius, height } });
  }
  torus(path: string, { radius, tube, ...pose }: Pose & { radius: number; tube: number }): string {
    return this.add(path, { ...pose, shape: { kind: "torus", radius, tube } });
  }
  plane(path: string, { size, ...pose }: Pose & { size: V2 }): string {
    return this.add(path, { ...pose, shape: { kind: "plane", size } });
  }
  lathe(path: string, { profile, ...pose }: Pose & { profile: V2[] }): string {
    return this.add(path, { ...pose, shape: { kind: "lathe", profile } });
  }
  tube(path: string, { points, radius, straight, sides, ...pose }: Pose & { points: V3[]; radius: number | number[]; straight?: boolean; sides?: number }): string {
    return this.add(path, { ...pose, shape: { kind: "tube", path: points, radius, straight, sides } });
  }
  sweep(path: string, { points, profile, up, caps, ...pose }: Pose & { points: V3[]; profile: V2[]; up?: V3; caps?: boolean }): string {
    return this.add(path, { ...pose, shape: { kind: "sweep", path: points, profile, up, caps } });
  }
  mesh(path: string, { positions, triangles, uvs, flat, ...pose }: Pose & { positions: V3[]; triangles: V3[]; uvs?: V2[]; flat?: boolean }): string {
    return this.add(path, { ...pose, shape: { kind: "mesh", positions, triangles, uvs, flat } });
  }
  model(path: string, { src, height, ...pose }: Pose & { src: string; height?: number }): string {
    return this.add(path, { ...pose, shape: { kind: "model", src, height } });
  }

  /** A film layer with live camera, geometry, masks and optional extra passes. */
  frame(view: View = {}): NativeFrame { return frame(this.ops, view); }
  render(view: View = {}): Tex { return this.frame(view).beauty; }
}

/** Render a .scene.json file or operations, with the same interface as s.frame(). */
export function frame(source: string | Operation[], view: View = {}): NativeFrame {
  return new NativeFrame(nativeLayer(typeof source === "string" ? source : program(source), view));
}

type Layer = ReturnType<typeof nativeLayer>;
type Attribute = Parameters<typeof stagePass>[1];
/** Use the actual scene inside custom WGSL, or follow a shape with a vector label. */
export class NativeFrame {
  private readonly layer: Layer;
  private readonly bindings: StageBindings;
  private readonly byPath = new Map<string, number>();
  private cameraData?: Buf;
  private transforms?: Buf;
  private result?: Tex;

  constructor(layer: Layer) {
    this.layer = layer;
    this.bindings = stageBindings(layer.stage);
    layer.objects.forEach((o, i) => this.byPath.set(o.path, i + 1));
  }
  get beauty(): Tex { return this.result ??= this.layer.finish(this.layer.picture); }
  /** Before lens distortion, in the same image coordinates as the auxiliary passes. */
  get picture(): Tex { return this.layer.picture; }
  get camera() { return this.bindings.camera; }
  get ids(): Tex { return this.bindings.ids; }
  get depth(): Tex { return stageDepth(this.layer.stage); }
  pass(name: Attribute): Tex { return stagePass(this.layer.stage, name); }
  /** The draw's ID, 1-based. Zero is background. Use a shape path. */
  id(path: string): number {
    const index = this.byPath.get(path.replace(/^\//, ""));
    if (index === undefined) throw new Error("No visible shape at " + path + ". Give a shape path, including any parent groups");
    return index;
  }
  /** Pins a vector item to a moving shape. */
  follow(path: string, at: Anchor = "top") {
    return { stage: this.layer.stage, object: this.layer.objects[this.id(path) - 1].name, at };
  }
  /** One part per material of a model, otherwise one. Vertices are pairs of
   * vec4f(x,y,z,u), vec4f(nx,ny,nz,v). Triangle indices are packed u32.
   * Params transform these draw-space vertices into world space. */
  geometry(path: string) {
    const index = this.id(path);
    return this.bindings.pieces.filter(p => p.index === index).map(p => ({
      vertices: p.bind.stage_verts, indices: p.bind.stage_indices, triangles: p.count / 3,
      instances: p.instanced ? p.bind.stage_instances : undefined, count: p.copies,
      position: p.params.position, offset: p.params.offset, rotation: p.params.rotate, scale: p.params.scale,
    }));
  }
  /** A white premultiplied silhouette, including occlusion by other shapes. */
  mask(path: string): Tex {
    return image(`var ids: texture_2d<f32>;
struct Params { index: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let id = textureLoad(ids, vec2i(uv * vec2f(textureDimensions(ids))), 0).r;
    return vec4f(select(0.0, 1.0, id == p.index));
}`, { bind: { ids: this.ids }, params: { index: this.id(path) } });
  }

  private bodies(): Buf {
    if (this.transforms) return this.transforms;
    const parts = new Map(this.bindings.pieces.map(p => [p.index, p.params]));
    const live = this.layer.objects.map(({ matrix: m, size }, i) => {
      const p = parts.get(i + 1)!;
      // Static shapes may be baked into vertex coordinates by the stage.
      // Keep that affine map for points authored in the original local space.
      return {
        origin: p.position, offset: p.offset, angles: p.rotate, stretch: p.scale, extent: size,
        shift: m ? [m[3], m[7], m[11]] : [0, 0, 0],
        basis_x: m ? [m[0], m[4], m[8]] : [1, 0, 0],
        basis_y: m ? [m[1], m[5], m[9]] : [0, 1, 0],
        basis_z: m ? [m[2], m[6], m[10]] : [0, 0, 1],
      };
    });
    return this.transforms = buffer(live.length, { live });
  }

  /** Compose a WGSL image() kernel with the native scene. Inputs are bound
   * on demand. sw_color(uv), sw_id(uv), sw_depth(uv) and sw_point(uv) read
   * the picture, shape ID, forward meters and world position. sw_eye(),
   * sw_ray(uv) and sw_project(world) share the camera. sw_center(id),
   * sw_size(id) and sw_world(id, local) use the shape origin, dimensions
   * and local-to-world map. Use a nonzero u32 ID. */
  effect(kernel: Kernel | string, options: ImageOptions = {}): Tex {
    const k = typeof kernel === "string" ? { code: kernel } : kernel;
    const bind = { ...options.bind };
    let code = k.code + "\n";
    const use = (name: string, node: Buf | Tex, source: string) => {
      if (name in bind) throw new Error("Reserved native frame binding " + name);
      bind[name] = node;
      code += source + "\n";
    };
    if (/\bsw_color\b/.test(k.code)) use("sw_picture", this.picture, COLOR);
    if (/\bsw_id\b/.test(k.code)) use("sw_ids", this.ids, IDS);
    if (/\bsw_(depth|point)\b/.test(k.code)) use("sw_z", this.depth, DEPTH);
    if (/\bsw_(point|eye|ray|project)\b/.test(k.code)) {
      const { target, ...camera } = this.camera;
      this.cameraData ??= buffer(1, { live: [{ aim: target, ...camera }] });
      use("sw_camera", this.cameraData, VIEW);
      if (/\bsw_point\b/.test(k.code)) code += POINT;
    }
    if (/\bsw_(world|center|size)\b/.test(k.code)) use("sw_bodies", this.bodies(), BODIES);
    return this.layer.finish(image({ ...k, code }, { ...options, bind }));
  }
}

const COLOR = `var sw_picture: texture_2d<f32>;
fn sw_color(uv: vec2f) -> vec4f { return sample(sw_picture, uv); }`;

const IDS = `var sw_ids: texture_2d<f32>;
fn sw_id(uv: vec2f) -> u32 {
    return u32(textureLoad(sw_ids, vec2i(uv * vec2f(textureDimensions(sw_ids))), 0).r);
}`;

const DEPTH = `var sw_z: texture_2d<f32>;
fn sw_depth(uv: vec2f) -> f32 {
    return textureLoad(sw_z, vec2i(uv * vec2f(textureDimensions(sw_z))), 0).r;
}`;

// The same Y-up orbit, vertical field of view and top-down UVs as stage().
const VIEW = `struct SwCamera { aim: vec3f, azimuth: f32, elevation: f32, distance: f32, fov: f32 }
var<storage, read> sw_camera: array<SwCamera>;
fn sw_axes() -> mat3x3f {
    let c = sw_camera[0];
    let a = radians(c.azimuth);
    let e = radians(c.elevation);
    let forward = -vec3f(sin(a) * cos(e), sin(e), cos(a) * cos(e));
    let right = vec3f(cos(a), 0.0, -sin(a));
    return mat3x3f(right, cross(right, forward), forward);
}
fn sw_eye() -> vec3f { return sw_camera[0].aim - sw_axes()[2] * sw_camera[0].distance; }
fn sw_span() -> vec2f {
    return vec2f(sw.resolution.x / sw.resolution.y, -1.0) * (2.0 * tan(radians(sw_camera[0].fov) * 0.5));
}
fn sw_project(world: vec3f) -> vec3f {
    let p = transpose(sw_axes()) * (world - sw_eye());
    return vec3f(0.5 + p.xy / (sw_span() * p.z), p.z);
}
fn sw_slope(uv: vec2f) -> vec3f { return sw_axes() * vec3f((uv - 0.5) * sw_span(), 1.0); }
fn sw_ray(uv: vec2f) -> vec3f { return normalize(sw_slope(uv)); }`;

const POINT = `fn sw_point(uv: vec2f) -> vec3f { return sw_eye() + sw_slope(uv) * sw_depth(uv); }\n`;

// Keep the same rotation convention as stage_rotation. One row per named
// shape, independent of the number of material submeshes that make it up.
const BODIES = `struct SwBody {
    origin: vec3f, offset: vec3f, angles: vec3f, stretch: vec3f, extent: vec3f,
    shift: vec3f, basis_x: vec3f, basis_y: vec3f, basis_z: vec3f,
}
var<storage, read> sw_bodies: array<SwBody>;
fn sw_world(index: u32, local: vec3f) -> vec3f {
    let b = sw_bodies[index - 1u];
    let p = (b.shift + mat3x3f(b.basis_x, b.basis_y, b.basis_z) * local) * b.stretch;
    let c = cos(radians(b.angles));
    let s = sin(radians(b.angles));
    let rz = vec3f(p.x*c.z - p.y*s.z, p.y*c.z + p.x*s.z, p.z);
    let rx = vec3f(rz.x, rz.y*c.x - rz.z*s.x, rz.z*c.x + rz.y*s.x);
    return b.origin + b.offset + vec3f(rx.x*c.y + rx.z*s.y, rx.y, rx.z*c.y - rx.x*s.y);
}
fn sw_center(index: u32) -> vec3f { return sw_world(index, vec3f(0.0)); }
fn sw_size(index: u32) -> vec3f { return sw_bodies[index - 1u].extent; }`;

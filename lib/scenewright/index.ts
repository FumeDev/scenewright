/**
 * Scenewright core API.
 *
 * A script builds a graph of nodes and default-exports `video(...)`. The script runs once;
 * the engine then evaluates the graph natively for every frame.
 *
 * Seven node kinds make up the whole substrate:
 *   buffer   typed GPU storage, shaped by the kernels that bind it
 *   image    a WGSL kernel run once per pixel        → texture
 *   compute  a WGSL kernel run once per element      → mutates buffers (stateful, deterministic)
 *   draw     a WGSL kernel that rasterizes instances → texture
 *   vector   text and shapes                          → texture
 *   clip     a video file                             → texture
 *   picture  an image file                            → texture
 *
 * Everything else (compositing, layout, scenes, transitions, blur, bloom, presets) is library
 * code in "scenewright/std", written with these. Read it, copy it, replace it.
 *
 * Conventions: textures hold premultiplied, scene-linear RGBA. Times are seconds. Positions are
 * video pixels with the origin at the top-left and y pointing down.
 */

/** Native scripts print diagnostics on stderr. Browser hosts use their own console. */
declare global {
  interface Console {
    log(...args: unknown[]): void;
    info(...args: unknown[]): void;
    debug(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
    table(value: unknown): void;
    dir(value: unknown): void;
    assert(condition?: boolean,...args: unknown[]): void;
  }
  var console: Console;
}

declare const __sw: {
  measure(text: string, style: string): number[];
  words(text: string, style: string): string;
  pathBounds(d: string): number[];
  media(path: string, from: string, what: string): string;
  read(path: string, from: string): string;
  font(path: string, from: string): string;
  log(message: string): void;
  bvh(meshes: string): string;
  option(name: string): string;
  overrides(): string;
};

// ---------------------------------------------------------------- time scopes

let origin = 0;
let windowNow: [number, number] | null = null;

/**
 * Run `build` in a shifted time frame: inside it, time 0 means `start` seconds into the
 * enclosing frame. Keyframe times, clip starts and kernel `t` all become local. With `duration`,
 * every texture node created inside only runs (and is only visible) during that span.
 *
 * `scene()` and `sequence()` in "scenewright/std" are built on this.
 */
export function timeScope<T>(scope: { start: number; duration?: number }, build: () => T): T {
  const saved: [number, [number, number] | null] = [origin, windowNow];
  origin += scope.start;
  if (scope.duration !== undefined) {
    const w: [number, number] = [origin, origin + scope.duration];
    windowNow = windowNow ? [Math.max(w[0], windowNow[0]), Math.min(w[1], windowNow[1])] : w;
  }
  try {
    return build();
  } finally {
    [origin, windowNow] = saved;
  }
}

/** `when` for a node: an explicit local window, clipped to the enclosing scope's window. */
function whenOf(local: [number, number] | undefined): [number, number] | undefined {
  if (!local) return windowNow ?? undefined;
  const w: [number, number] = [local[0] + origin, local[1] + origin];
  return windowNow ? [Math.max(w[0], windowNow[0]), Math.min(w[1], windowNow[1])] : w;
}

// ---------------------------------------------------------------- signals

export type Ease =
  | "linear" | "step" | "spring"
  | "inQuad" | "outQuad" | "inOutQuad" | "inCubic" | "outCubic" | "inOutCubic"
  | "inQuart" | "outQuart" | "inOutQuart" | "inQuint" | "outQuint" | "inOutQuint"
  | "inSine" | "outSine" | "inOutSine" | "inExpo" | "outExpo" | "inOutExpo"
  | "inCirc" | "outCirc" | "inOutCirc" | "inBack" | "outBack" | "inOutBack"
  | "inElastic" | "outElastic" | "inOutElastic" | "inBounce" | "outBounce" | "inOutBounce"
  | [x1: number, y1: number, x2: number, y2: number];

export type Value = number | number[];

export interface Keyframes {
  keys: [time: number, value: Value, ease: Ease][];
  loop?: "none" | "repeat" | "pingpong";
}

/** Values sampled at a fixed rate (see `sampled()`): long, smooth motion in little space. */
export interface Sampled {
  sampled: string;
  rate: number;
  start: number;
  dims: number;
}

/** A parameter over time: a constant, keyframes, or samples. */
export type Signal = Value | Keyframes | Sampled;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}

/** The first value of a sampled signal (for libraries that need a starting point). */
export function firstSample(s: Sampled): number[] {
  const out: number[] = [];
  const text = s.sampled.slice(0, Math.ceil((s.dims * 4) / 3) * 4 + 4);
  const bytes: number[] = [];
  for (let i = 0; i + 3 < text.length; i += 4) {
    const n = (B64.indexOf(text[i]) << 18) | (B64.indexOf(text[i + 1]) << 12) | (Math.max(0, B64.indexOf(text[i + 2])) << 6) | Math.max(0, B64.indexOf(text[i + 3]));
    bytes.push((n >> 16) & 255, (n >> 8) & 255, n & 255);
  }
  const view = new DataView(new Uint8Array(bytes).buffer);
  for (let c = 0; c < s.dims; c++) out.push(view.getFloat32(c * 4, true));
  return out;
}

/** Is this signal a sampled one (see `sampled()`)? */
export function isSampled(s: unknown): s is Sampled {
  return typeof s === "object" && s !== null && !Array.isArray(s) && typeof (s as Sampled).sampled === "string";
}

/**
 * A signal that follows any function of time, sampled `rate` times a second from `from` to `to`
 * (default: the whole video) and interpolated between samples. For motion computed in the
 * script — a car around a track, a simulated path, a camera with handheld sway — where
 * keyframes would be thousands of entries. `fn` returns a number or a fixed-length array.
 *
 *   const lap = sampled((t) => track.at(speed * t, 0).position, { rate: 30 });
 */
export function sampled(fn: (t: number) => number | number[], options: { rate?: number; from?: number; to?: number } = {}): Sampled {
  const rate = options.rate ?? 30;
  const from = options.from ?? 0;
  const to = options.to ?? videoInfo().duration;
  const count = Math.max(2, Math.ceil((to - from) * rate) + 1);
  let dims = 0;
  let data: Float32Array | null = null;
  for (let k = 0; k < count; k++) {
    const v = fn(from + k / rate);
    const row = typeof v === "number" ? [v] : v;
    if (!data) {
      dims = row.length;
      if (dims === 0) throw new Error("sampled(): the function returned an empty array");
      data = new Float32Array(count * dims);
    }
    if (row.length !== dims) throw new Error(`sampled(): the function returned ${row.length} numbers at t = ${from + k / rate} but ${dims} before`);
    for (let c = 0; c < dims; c++) {
      if (!Number.isFinite(row[c])) throw new Error(`sampled(): the function returned ${row[c]} at t = ${from + k / rate}`);
      data[k * dims + c] = row[c];
    }
  }
  return { sampled: base64(new Uint8Array(data!.buffer)), rate, start: from + origin, dims };
}

/**
 * Keyframes. Each key is [time, value] or [time, value, ease]; the ease shapes the segment
 * arriving at that key. Before the first key the value holds; after the last it holds.
 * Times are seconds in the current time scope (inside a scene, 0 is the scene's start).
 *
 *   key([0, 0], [1.5, 1, "outCubic"])
 *   key([0, [1, 0, 0]], [2, [0, 0, 1]])
 */
export function key(...keys: [time: number, value: Value, ease?: Ease][]): Keyframes {
  if (keys.length === 0) throw new Error("key() needs at least one [time, value] pair");
  for (const k of keys) {
    if (!Array.isArray(k) || typeof k[0] !== "number") throw new Error("key(): each key is [time, value] or [time, value, ease]");
  }
  return { keys: keys.map(([t, v, ease]) => [t + origin, v, ease ?? "linear"]) };
}

/** Repeat keyframes forever ("repeat") or back and forth ("pingpong") after their last key. */
export function loop(k: Keyframes, mode: "repeat" | "pingpong" = "repeat"): Keyframes {
  return { ...k, loop: mode };
}

// ---------------------------------------------------------------- provenance

interface Frame { fn: string; file: string; line: number; col: number }

/** The script call stack, innermost first, without engine-library frames. */
function stack(): Frame[] {
  const out: Frame[] = [];
  let callee = "";
  for (const l of (new Error().stack ?? "").split("\n")) {
    const m = l.match(/^\s*at (?:(.*?) \()?([^\s()]+):(\d+):(\d+)\)?\s*$/);
    if (!m) continue;
    const fn = m[1] ?? "";
    if (m[2] === "scenewright" || m[2].startsWith("scenewright/")) {
      callee = fn;
      continue;
    }
    // `fn` here is the user function this frame is inside; `callee` is what it called.
    // The call to video() itself is on every stack and tells the author nothing: leave it out.
    if (callee !== "video") out.push({ fn: callee, file: m[2], line: +m[3], col: +m[4] });
    callee = fn;
  }
  return out;
}

function check(options: object | undefined, allowed: string[], what: string): void {
  if (!options) return;
  for (const k of Object.keys(options)) {
    if (!allowed.includes(k)) {
      throw new Error(`${what}: unknown option "${k}". Options: ${allowed.join(", ")}`);
    }
  }
}

// ---------------------------------------------------------------- override layer

let layer: Record<string, Record<string, unknown>> | null = null;
const layerUsed = new Set<string>();
const editable: object[] = [];

/** Keep what can be shown and edited from outside: numbers, text, lists of numbers, keyframes, and plain objects of those. */
function plain(v: unknown, depth = 0): unknown {
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.every((x) => typeof x === "number" || typeof x === "string") ? v : undefined;
  if (v && typeof v === "object" && depth < 2) {
    if (Array.isArray((v as { keys?: unknown }).keys)) return { keys: "animated" };
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const p = plain(x, depth + 1);
      if (p !== undefined) out[k] = p;
    }
    return out;
  }
  return undefined;
}

/**
 * Let something a script made be changed from outside the script. `values` are the script's own
 * values for whatever may be changed; the result is the same values with the override layer's
 * entry for `id` laid over them (nested objects such as `camera` or `params` merge key by key).
 *
 * The layer is the file beside the script — film.ts → film.overrides.json — written by an
 * editor, the viewport, or `sw override`. The script itself is never rewritten.
 *
 * The library calls this for every text, shape, 3D object, stage and kernel node that has an
 * `id`. Call it for your own things to make them editable too:
 *
 *   const look = overridable("look", "settings", { warmth: 0.4, grain: 0.1 });
 */
export function overridable<T extends Record<string, unknown>>(id: string | undefined, kind: string, values: T, madeAt?: unknown): T {
  if (id === undefined) return values;
  if (!layer) layer = JSON.parse(__sw.overrides());
  const entry = layer![id];
  // `madeAt`: where the thing was created, if that is not where this is called from.
  editable.push({ id, kind, values: plain(values), stack: Array.isArray(madeAt) ? madeAt : stack(), overridden: !!entry });
  if (!entry) return values;
  layerUsed.add(id);
  const out: Record<string, unknown> = { ...values };
  const isObject = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x) && !Array.isArray((x as { keys?: unknown }).keys);
  for (const [k, v] of Object.entries(entry)) out[k] = isObject(v) && isObject(out[k]) ? { ...(out[k] as object), ...(v as object) } : v;
  return out as T;
}

// ---------------------------------------------------------------- kernels

/** WGSL source for a kernel, plus where it came from (for error messages). */
export interface Kernel { code: string; file?: string; line?: number; stack?: Frame[] }

/**
 * Inline WGSL. Errors are reported at the right line of this .ts file.
 *
 *   const k = wgsl`fn image(uv: vec2f) -> vec4f { return vec4f(uv, 0.0, 1.0); }`;
 */
export function wgsl(strings: TemplateStringsArray, ...values: (string | number)[]): Kernel {
  let code = strings.raw[0];
  for (let i = 0; i < values.length; i++) code += String(values[i]) + strings.raw[i + 1];
  return { code, stack: stack() };
}

/** Load a .wgsl file, relative to the script that calls this. */
export function load(path: string): Kernel {
  const from = stack()[0]?.file ?? "";
  const text = __sw.read(path, from);
  const sep = text.indexOf("\n");
  return { file: text.slice(0, sep), code: text.slice(sep + 1), line: 1 };
}

/** Read a text file (JSON, CSV, …), relative to the script that calls this. */
export function readText(path: string): string {
  const text = __sw.read(path, stack()[0]?.file ?? "");
  return text.slice(text.indexOf("\n") + 1);
}

function kernelOf(k: Kernel | string, what: string): Kernel {
  if (typeof k === "string") return { code: k };
  if (!k || typeof k.code !== "string") throw new Error(`${what}: expected a kernel (wgsl\`…\`, load("file.wgsl") or a WGSL string)`);
  return k;
}

// ---------------------------------------------------------------- nodes

/** A node that produces a texture other nodes can sample. */
export interface Tex {
  readonly id: string;
  readonly kind: "image" | "draw" | "vector" | "clip" | "picture";
  /** Size in video pixels. */
  readonly size: [width: number, height: number];
}
/** A GPU storage buffer. */
export interface Buf { readonly id: string; readonly kind: "buffer"; readonly count: number }

const nodes: object[] = [];
const soundtrack: object[] = [];
const stages: object[] = [];

/**
 * Describe a 3D scene to the engine (its camera and objects) so `sw inspect` and `sw check`
 * can report where things are. Called by stage(); a hand-written 3D renderer can call it too.
 */
export function registerStage(meta: object): void {
  stages.push(meta);
}

const elements: object[] = [];
const actors: object[] = [];

/**
 * Record a moving actor on a track (see `race()` in scenewright/drive) so the engine can report
 * the race at any moment and check its continuity: { id, track, length, s, lane } with `s`
 * (meters driven) and `lane` (meters from the centerline) as signals.
 */
export function registerActor(meta: object): void {
  actors.push(meta);
}

/**
 * Record one copy of an element (see `element()` in the stage library) so `sw check` can hold it
 * to what it promised. `meta` is { id, name, about, declared, actual, issues, defined, stack }.
 */
export function registerElement(meta: object): void {
  elements.push(meta);
}

/** Where the script is right now: its call stack, innermost first, without the engine's library. */
export function scriptStack(): { fn: string; file: string; line: number; col: number }[] {
  return stack();
}

/**
 * "realtime" when the command line asked for fast previews (`--realtime`): libraries with a slow,
 * exact renderer should then use their quick one. Otherwise "full".
 */
export function renderTier(): "full" | "realtime" {
  return __sw.option("tier") === "realtime" ? "realtime" : "full";
}

/**
 * Can kernels trace rays with the GPU's own ray-tracing hardware here? True on a GPU with ray
 * queries (Apple silicon, recent NVIDIA / AMD / Intel) when rendering natively; false in a
 * browser, for `sw web` exports and with `--software-rays`. A kernel that declares
 * `var world: acceleration_structure;` must only be built when this is true.
 */
export function hardwareRays(): boolean {
  return __sw.option("rays") === "hardware";
}

/** "fast" when the render was started with `--fast` (path-traced stages then use their fast mode), else "". */
export function renderQuality(): "fast" | "" {
  return __sw.option("quality") === "fast" ? "fast" : "";
}

/** The current time scope's origin in video seconds (0 outside any scene). */
export function timeOrigin(): number {
  return origin;
}
const counters: Record<string, number> = {};
const taken = new Set<string>();
/** Names handed out by uid() that a node may still claim. */
const reserved = new Set<string>();

function fresh(prefix: string): string {
  let candidate: string;
  do {
    counters[prefix] = (counters[prefix] ?? 0) + 1;
    candidate = `${prefix}${counters[prefix]}`;
  } while (taken.has(candidate) || reserved.has(candidate));
  return candidate;
}

function nodeId(kind: string, id: string | undefined): string {
  if (id === undefined) id = fresh(kind);
  else if (taken.has(id)) throw new Error(`node id "${id}" is already used; ids must be unique`);
  reserved.delete(id);
  taken.add(id);
  return id;
}

/**
 * A fresh, unique node id with a readable prefix: uid("bloom") → "bloom1".
 * Library functions use it to name their internal nodes ("bloom1.bright", "bloom1.wide").
 */
export function uid(prefix: string): string {
  const id = fresh(prefix);
  reserved.add(id);
  return id;
}

function bindIds(bind: Record<string, Tex | Buf> | undefined, what: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, node] of Object.entries(bind ?? {})) {
    if (!node || typeof node.id !== "string") throw new Error(`${what}: bind.${name} must be a node (got ${typeof node})`);
    out[name] = node.id;
  }
  return out;
}

export interface TargetOptions {
  /** Stable name for this node. Shows up in every report; set it on nodes you care about. */
  id?: string;
  /** Explicit texture size in pixels. Default: the video size. */
  size?: [width: number, height: number];
  /** Texture size as a fraction of the video size (0.5 = half resolution). */
  scale?: number;
  /** "rgba16f" (default): HDR, scene-linear. "rgba8": 8-bit. */
  format?: "rgba16f" | "rgba8";
  /** Seconds [from, to) in the current time scope during which the node runs. Default: always. */
  when?: [from: number, to: number];
}

function targetSize(o: TargetOptions): [number, number] {
  const v = current?.size ?? [1920, 1080];
  return o.size ?? (o.scale ? [v[0] * o.scale, v[1] * o.scale] : v);
}

export interface ImageOptions extends TargetOptions {
  /** Values for the kernel's `Params` struct, by field name. Every field must be set. */
  params?: Record<string, Signal>;
  /** Kernel globals → nodes. `var src: texture_2d<f32>;` in the kernel needs `bind: { src: someNode }`. */
  bind?: Record<string, Tex | Buf>;
  /** Name of a `texture_2d<f32>` global that receives this node's own previous frame (trails, feedback). */
  feedback?: string;
  /**
   * Run the kernel this many times per frame and average the results: Monte Carlo rendering,
   * anti-aliasing, anything that converges by sampling. The kernel reads `sw.sample` (0, 1, …)
   * and `sw.samples` to pick different random numbers each pass.
   */
  samples?: number;
  /**
   * With `samples`: spread the passes over this fraction of a frame's duration (0.5 = a film
   * camera's 180° shutter). Each pass evaluates its params and live buffers at its own moment,
   * so anything that moves is motion-blurred.
   */
  shutter?: number;
  /** Time in frame intervals between the first and last scanline. */
  rollingReadout?: number;
  /** Number of groups of scanlines to time separately (32). */
  readoutBands?: number;
}

/**
 * Run a kernel once per pixel.
 *
 * The kernel defines `fn image(uv: vec2f, t: f32, p: Params) -> vec4f` (t and p are optional).
 * uv is (0,0) at the top-left and (1,1) at the bottom-right. Return premultiplied linear RGBA.
 */
export function image(kernel: Kernel | string, options: ImageOptions = {}): Tex {
  check(options, ["id", "size", "scale", "format", "when", "params", "bind", "feedback", "samples", "shutter", "rollingReadout", "readoutBands"], "image()");
  if (options.rollingReadout !== undefined && !(options.rollingReadout >= 0 && options.rollingReadout <= 1)) throw new Error("image(): rollingReadout must be from 0 to 1 frame");
  if (options.readoutBands !== undefined && !(Number.isInteger(options.readoutBands) && options.readoutBands >= 2 && options.readoutBands <= 8192)) throw new Error("image(): readoutBands must be an integer from 2 to 8192");
  if (options.feedback && options.rollingReadout) throw new Error("image(): rolling readout requires a kernel without feedback");
  if (options.samples !== undefined && !(Number.isInteger(options.samples) && options.samples >= 1 && options.samples <= 65536)) {
    throw new Error(`image(): samples must be a whole number from 1 to 65536, got ${options.samples}`);
  }
  if (options.feedback && (options.samples ?? 1) > 1) throw new Error("image(): a kernel cannot use both `feedback` and `samples`");
  notInLoop("image()");
  // (Only nodes the script itself creates: a library function's internal nodes are its own business.)
  if (options.id !== undefined && options.params && stack()[0]?.fn === "image") options = { ...options, params: overridable(options.id, "image", { params: options.params }).params };
  const id = nodeId("image", options.id);
  nodes.push({
    id, kind: "image", stack: stack(), t0: origin, when: whenOf(options.when), kernel: kernelOf(kernel, "image()"),
    params: options.params ?? {}, bind: bindIds(options.bind, "image()"),
    size: options.size, scale: options.scale, format: options.format ?? "rgba16f", feedback: options.feedback,
    samples: options.samples ?? 1, shutter: options.shutter ?? 0,
    ...(options.rollingReadout ? { rollingReadout: options.rollingReadout, readoutBands: options.readoutBands ?? 32 } : {}),
  });
  return { id, kind: "image", size: targetSize(options) };
}

/** One element of a buffer: fields by name ({ pos: [x, y], hue: 0.3 }) or in declaration order ([x, y, 0.3]). */
export type BufferRow = Record<string, number | number[]> | number[] | number;

/**
 * Allocate GPU storage for `count` elements. The element layout is whatever struct the kernels
 * that bind it declare (`var<storage, read> dots: array<Dot>;`).
 *
 * `data` fills it from the script, one row per element. For `struct Dot { pos: vec2f, hue: f32 }`:
 * `data: [{ pos: [100, 200], hue: 0.3 }, …]` (by field name) or `[[100, 200, 0.3], …]` (in order).
 */
export function buffer(count: number, options: { id?: string; data?: BufferRow[]; live?: Record<string, Signal>[]; groups?: LiveGroup[]; bytes?: string; file?: DataFile; rays?: RayWorld } = {}): Buf {
  check(options, ["id", "data", "live", "groups", "bytes", "file", "rays"], "buffer()");
  const grouped = (options.groups ?? []).reduce((a, g) => a + g.count, 0);
  if (options.groups && !options.live) options = { ...options, live: [] };
  if (options.rays && !options.live) throw new Error("buffer(): `rays` needs `live` rows (position, offset, rotate, scale, visible place each object)");
  if (!(count > 0)) throw new Error(`buffer(): count must be > 0, got ${count}`);
  if ([options.data, options.live, options.bytes, options.file].filter((x) => x !== undefined).length > 1) throw new Error("buffer(): give only one of `data`, `live`, `bytes` and `file`");
  if (options.live && options.live.length + grouped !== Math.floor(count)) throw new Error(`buffer(): \`live\` has ${options.live.length + grouped} rows but the buffer has ${Math.floor(count)} elements`);
  const id = nodeId("buffer", options.id);
  const file = options.file ? { path: options.file.path, format: options.file.format } : undefined;
  const rays = options.rays && hardwareRays() ? { tris: options.rays.tris.id, parts: options.rays.parts } : undefined;
  nodes.push({ id, kind: "buffer", stack: stack(), count: Math.floor(count), data: options.data, live: options.live, live_groups: options.groups?.map((g) => ({
    count: g.count, template: g.template,
    rows: Object.fromEntries(Object.entries(g.rows).map(([k, r]) => [k, { values: base64(new Uint8Array(Float32Array.from(r.values).buffer)), dims: r.dims }])),
  })), bytes: options.bytes, file, rays });
  return { id, kind: "buffer", count: Math.floor(count) };
}

/**
 * More `live` rows, after the plain ones: `count` rows alike but for the `rows` fields, given as
 * `dims` numbers per row, one row after another. Many still copies (a crowd) are a few numbers
 * each this way, instead of a full row of signals each.
 */
export interface LiveGroup {
  count: number;
  template: Record<string, Signal>;
  rows: Record<string, { values: ArrayLike<number>; dims: number }>;
}

/**
 * For a `live` buffer whose rows place objects: also keep them in the GPU's ray-tracing
 * structure. Row k is instance k, placed by its `position` + `offset`, `rotate`, `scale` and
 * `visible` fields. A kernel then declares `var world: acceleration_structure;` (and starts with
 * `enable wgpu_ray_query;`), binds it to this buffer, and traces with ray queries: a hit's
 * `instance_custom_data` is the row, its `primitive_index` the triangle after `parts[k].tri`.
 * Ignored (the buffer is an ordinary one) where `hardwareRays()` is false.
 */
export interface RayWorld {
  /** The `tris` buffer traceMeshes() returned. */
  tris: Buf;
  /** Per row: its mesh (`tri`, `tris` from traceMeshes().meshes[k]) and its 8-bit ray mask. */
  parts: { tri: number; tris: number; mask: number }[];
}

/** What a recorded voice is doing, `rate` times a second (see `voice()` in scenewright/face). */
export interface VoiceFeatures {
  rate: number;
  /** 0–1: the loudest 2% of the recording is 1. */
  loud: number[];
  /** High-frequency share: about 0.05–0.4 for vowels, above 1 for s, f, sh, t. */
  bright: number[];
}

/** Analyze a recorded voice (any audio file ffmpeg reads), relative to the calling script. */
export function voiceFeatures(src: string, rate = 60): VoiceFeatures {
  return JSON.parse(__sw.media(src, stack()[0]?.file ?? "", `voice:${rate}`));
}

/** A data file found on disk: pass it to `buffer(count, { file })`. */
export interface DataFile {
  /** Absolute path. */
  path: string;
  format: "f32" | "u32" | "splats";
  /** How many elements the file holds (numbers for "f32"/"u32", splats for "splats"). */
  count: number;
  /** Bytes per element. */
  stride: number;
  /** For "splats": the box around every splat center, [min, max]. */
  bounds: [number[], number[]] | null;
}

/**
 * Find a data file (relative to the calling script) that will fill a buffer. The engine reads it
 * natively, so it can be large: millions of numbers never pass through the script.
 *
 *   "f32" / "u32"  raw little-endian numbers — network weights, tables, point lists
 *   "splats"       a Gaussian splat capture (.ply from a trainer, or .splat); each element becomes
 *                  struct Splat { pos_opacity: vec4f, cov_a: vec4f, cov_b: vec4f, color: vec4f }
 *                  (cov_a = xx, xy, xz · cov_b = yy, yz, zz of the 3D covariance; color is linear)
 *
 *   const weights = dataFile("./net.f32", "f32");
 *   const table = buffer(weights.count, { file: weights });      // var<storage, read> w: array<f32>;
 */
export function dataFile(src: string, format: DataFile["format"]): DataFile {
  return JSON.parse(__sw.media(src, stack()[0]?.file ?? "", `data:${format}`));
}

/** Where one mesh sits in the two tables traceMeshes() returns. */
export interface TracedMesh { node: number; tri: number; nodes: number; tris: number; depth: number }

/**
 * Prepare meshes for ray tracing: one bounding volume hierarchy per mesh, all packed into two
 * buffers a kernel can walk. Each mesh is `{ vertices, indices }` with 8 numbers per vertex
 * (x, y, z, u, nx, ny, nz, v). In the kernel:
 *
 *   struct BvhNode { lo: vec3f, a: u32, hi: vec3f, b: u32 }   // b == 0: children a, a + 1 · b > 0: triangles a .. a + b
 *   struct BvhTri { v0: vec4f, e1: vec4f, e2: vec4f, n0: vec4f, n1: vec4f, n2: vec4f }   // uv in the w components
 *
 * Indices are relative to each mesh: add `meshes[k].node` and `meshes[k].tri`.
 */
export function traceMeshes(meshes: { vertices: number[]; indices: number[]; tags?: number[]; pad?: number }[], options: { id?: string } = {}): { nodes: Buf; tris: Buf; tags: Buf; meshes: TracedMesh[] } {
  const out = JSON.parse(__sw.bvh(JSON.stringify(meshes.map((m) => ({ vertices: m.vertices, indices: m.indices, tags: m.tags ?? [], pad: m.pad ?? 0 })))));
  const base = options.id ?? uid("trace");
  return {
    nodes: buffer(out.nodeCount, { id: `${base}.nodes`, bytes: out.nodes }),
    tris: buffer(out.triCount, { id: `${base}.tris`, bytes: out.tris }),
    // One u32 per triangle, in the same order as `tris`: the tag given for it (0 if none) —
    // e.g. which object a triangle of a merged mesh belongs to. `var<storage, read> owner: array<u32>;`
    tags: buffer(out.triCount, { id: `${base}.tags`, bytes: out.tags }),
    meshes: out.meshes,
  };
}

export interface ComputeOptions {
  id?: string;
  /** Kernel globals → nodes. Buffers the kernel writes are declared `var<storage, read_write>`. */
  bind: Record<string, Tex | Buf>;
  /** Elements to run over. Default: the size of the first bound buffer. */
  count?: number;
  params?: Record<string, Signal>;
  /** Function run once per element per step. Default "step". */
  step?: string;
  /** Function run once per element at the start. Default "init" if the kernel defines `fn init`. */
  init?: string | null;
  /** Steps per video frame (smaller time steps for stiff simulations). Default 1. Inside simulate(), set it there. */
  substeps?: number;
}

/** The simulate() block being built, and the repeat() blocks around the current call. */
let loopNow: { group: number; substeps: number; stateless?: boolean; shutter?: boolean } | null = null;
let repeatsNow: [block: number, times: number][] = [];
let loopCount = 0;

/**
 * Make several compute kernels one simulation loop. Each video frame runs `substeps` rounds;
 * a round runs every compute() created inside `build` once, in the order they were created,
 * then the next round starts. Without this, each compute() does all of its substeps by itself
 * before the next one runs — wrong for a solver whose stages must alternate.
 *
 *   simulate({ substeps: 8 }, () => {
 *     compute(integrate, { bind: { points } });            // 1. move
 *     repeat(12, () => {                                    // 2. relax, 12 times
 *       compute(relaxEven, { bind: { points, links } });
 *       compute(relaxOdd, { bind: { points, links } });
 *     });
 *     compute(finish, { bind: { points } });                // 3. velocities
 *   });
 *
 * `sw.dt` is the length of one round: 1 / (fps × substeps). Only buffers and compute kernels
 * can be created inside.
 */
export function simulate(options: { substeps?: number }, build: () => void): void {
  check(options, ["substeps"], "simulate()");
  if (loopNow) throw new Error("simulate(): already inside a simulate() block; use repeat() for inner loops");
  const substeps = options.substeps ?? 1;
  if (!(Number.isInteger(substeps) && substeps >= 1)) throw new Error(`simulate(): substeps must be a whole number ≥ 1, got ${substeps}`);
  loopNow = { group: ++loopCount, substeps };
  try {
    build();
  } finally {
    loopNow = null;
  }
}

/**
 * Inside simulate(): run the compute kernels created in `build` `times` times in a row, in
 * order, within each round — solver iterations. The kernel reads which turn it is in
 * `sw.iteration` (0, 1, …). Blocks nest. Outside simulate() it is a loop run once per frame.
 */
export function repeat(times: number, build: () => void): void {
  if (!(Number.isInteger(times) && times >= 1)) throw new Error(`repeat(): the count must be a whole number ≥ 1, got ${times}`);
  const own = !loopNow;
  if (own) loopNow = { group: ++loopCount, substeps: 1 };
  repeatsNow = [...repeatsNow, [++loopCount, times]];
  try {
    build();
  } finally {
    repeatsNow = repeatsNow.slice(0, -1);
    if (own) loopNow = null;
  }
}

/**
 * Compute kernels that are not a simulation. Those created inside `build` run once for every
 * frame that is rendered — `init` (if the kernel has one), then `step` — from that frame's
 * inputs alone, with no memory of earlier frames: sorting, culling, building a lookup grid,
 * turning one buffer into another. `repeat()` works inside. Seeking never replays them, and if
 * nothing they read changes over time they run only once for the whole video.
 * Pass { shutter: true } when the compute group produces time-varying buffers
 * for sampled images. The native renderer re-evaluates it within an exposure
 * and restores nominal frame time afterward. Every invocation must overwrite
 * its outputs without relying on the previous invocation.
 *
 *   derive(() => {
 *     compute(depthKeys, { bind: { splats, order }, params: { eye: camera.eye } });
 *     repeat(passes, () => compute(sortPass, { bind: { order } }));
 *   });
 */
export function derive(build: () => void, options: { shutter?: boolean } = {}): void {
  check(options, ["shutter"], "derive()");
  if (loopNow) throw new Error("derive(): cannot be used inside simulate(), repeat() or another derive()");
  loopNow = { group: ++loopCount, substeps: 1, stateless: true, shutter: options.shutter };
  try {
    build();
  } finally {
    loopNow = null;
  }
}

function notInLoop(what: string): void {
  if (loopNow) throw new Error(`${what}: a texture node cannot be created inside simulate(), derive() or repeat() — only buffer() and compute(). Create it before or after the block`);
}

/**
 * Run a kernel once per element, every frame, in order — a simulation.
 *
 * The kernel defines `fn step(i: u32, t: f32, p: Params)` and optionally `fn init(i: u32, …)`.
 * `sw.dt` is the step length in seconds. State lives in the bound buffers. The simulation starts
 * at time 0 of the current time scope. Any frame can be requested: the engine replays from the
 * start as needed, so results are reproducible.
 */
export function compute(kernel: Kernel | string, options: ComputeOptions): void {
  check(options, ["id", "bind", "count", "params", "step", "init", "substeps"], "compute()");
  const k = kernelOf(kernel, "compute()");
  // (Only nodes the script itself creates: a library function's internal nodes are its own business.)
  if (options.id !== undefined && options.params && stack()[0]?.fn === "compute") options = { ...options, params: overridable(options.id, "compute", { params: options.params }).params };
  const firstBuffer = Object.values(options.bind ?? {}).find((n): n is Buf => n?.kind === "buffer");
  const count = options.count ?? firstBuffer?.count;
  if (!count) throw new Error("compute(): give `count`, or bind a buffer to take the count from");
  const init = options.init === undefined ? (/\bfn\s+init\s*\(/.test(k.code) ? "init" : null) : options.init;
  if (loopNow && options.substeps !== undefined) throw new Error("compute(): inside simulate(), set `substeps` on simulate() — every kernel of the loop shares it");
  nodes.push({
    id: nodeId("compute", options.id), kind: "compute", stack: stack(), t0: origin, kernel: k,
    params: options.params ?? {}, bind: bindIds(options.bind, "compute()"),
    count, step: options.step ?? "step", init, substeps: loopNow?.substeps ?? options.substeps ?? 1,
    group: loopNow?.group ?? null, repeats: repeatsNow, stateless: loopNow?.stateless ?? false,
    resample: loopNow?.shutter,
  });
}

export interface DrawOptions extends TargetOptions {
  /** How many instances to draw. Default: the size of the first bound buffer. */
  instances?: number;
  /** Vertices per instance. Default 6 (a quad; see `quad_corner(vertex)` in the WGSL std library). */
  vertices?: number;
  topology?: "triangles" | "lines" | "points";
  /** "alpha" (default): straight-alpha over. "add": light accumulates (use for glows). "opaque": replace. */
  blend?: "alpha" | "add" | "opaque";
  /** Background, linear RGBA. Default transparent. */
  clear?: [r: number, g: number, b: number, a: number];
  params?: Record<string, Signal>;
  bind?: Record<string, Tex | Buf>;
  /** Give the target a depth buffer: nearer surfaces hide farther ones (3D). */
  depth?: boolean;
  /** Whether this draw writes depth. Default true; false for transparent surfaces drawn last. */
  depthWrite?: boolean;
  /**
   * Draw into the target of an earlier draw() instead of a new texture, keeping what is there:
   * many meshes, one picture. Size, format, depth and msaa come from that draw.
   */
  into?: Tex;
  /** Skip triangles facing away ("back") or toward ("front") the camera. Default "none". */
  cull?: "none" | "back" | "front";
  /** Samples per pixel for smooth edges: 1 (default) or 4. */
  msaa?: 1 | 4;
  /** false = write depth only, no color (a shadow map). Read it with depthOf(). */
  color?: boolean;
}

/**
 * One layer of an image kernel that returns several: for
 *   struct Out { light: vec4f, glow: vec4f }   fn image(uv: vec2f) -> Out { … }
 * the node itself is its first layer (`light`) and `layerOf(node, "glow")` is the second. All
 * layers come from one run of the kernel (and are averaged alike when it takes `samples`).
 */
export function layerOf(target: Tex, name: string): Tex {
  return { ...target, id: `${target.id}#${name}` };
}

/**
 * The depth buffer of a draw() made with `depth: true` and `msaa: 1`, for binding to a
 * `var shadow_map: texture_depth_2d;` kernel input.
 */
export function depthOf(target: Tex): Tex {
  return { ...target, id: `${target.id}#depth` };
}

/**
 * Rasterize instanced geometry with a kernel.
 *
 * The kernel defines
 *   struct V { @builtin(position) position: vec4f, @location(0) uv: vec2f }   // any varyings you like
 *   fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> V
 *   fn fragment(v: V, t: f32, p: Params) -> vec4f
 * `px_to_clip(px)` converts video pixels to clip space.
 */
export function draw(kernel: Kernel | string, options: DrawOptions): Tex {
  check(options, ["id", "size", "scale", "format", "when", "instances", "vertices", "topology", "blend", "clear", "params", "bind", "depth", "depthWrite", "into", "cull", "msaa", "color"], "draw()");
  const firstBuffer = Object.values(options.bind ?? {}).find((n): n is Buf => n?.kind === "buffer");
  const instances = options.instances ?? firstBuffer?.count;
  if (!(instances && instances > 0)) throw new Error("draw(): give `instances`, or bind a buffer to take the count from");
  notInLoop("draw()");
  // (Only nodes the script itself creates: a library function's internal nodes are its own business.)
  if (options.id !== undefined && options.params && stack()[0]?.fn === "draw") options = { ...options, params: overridable(options.id, "draw", { params: options.params }).params };
  const id = nodeId("draw", options.id);
  nodes.push({
    id, kind: "draw", stack: stack(), t0: origin, when: whenOf(options.when), kernel: kernelOf(kernel, "draw()"),
    params: options.params ?? {}, bind: bindIds(options.bind, "draw()"),
    instances: Math.floor(instances), vertices: options.vertices ?? 6,
    topology: options.topology ?? "triangles", blend: options.blend ?? "alpha", clear: options.clear ?? [0, 0, 0, 0],
    size: options.size, scale: options.scale, format: options.format ?? "rgba16f",
    depth: options.depth ?? false, depth_write: options.depthWrite ?? true, into: options.into?.id,
    cull: options.cull ?? "none", msaa: options.msaa ?? 1, color: options.color ?? true,
  });
  // A draw into another draw's target is part of that picture: hand back the same handle.
  if (options.into) return options.into;
  return { id, kind: "draw", size: targetSize(options) };
}

// ---------------------------------------------------------------- media

export interface MediaInfo {
  /** Absolute path. */
  path: string;
  /** Seconds. */
  duration: number;
  width: number | null;
  height: number | null;
  fps: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
}

/** One material's worth of a 3D model file, as the engine read it. */
export interface ModelPartData { name: string; vertices: number[]; indices: number[]; color: number[]; metallic: number; roughness: number; emissive: number[] }

/** Read a .glb/.gltf file: geometry and base material values. Used by model() in the stage library. */
export function readModel(src: string): { parts: ModelPartData[]; bounds: [number[], number[]]; triangles: number } {
  // stack()[0] is whoever called the library function that called this.
  return JSON.parse(__sw.media(src, stack()[0]?.file ?? "", "model"));
}

/** Read a media file's duration, size and frame rate. Paths are relative to the calling script. */
export function probe(src: string): MediaInfo {
  return JSON.parse(__sw.media(src, stack()[0]?.file ?? "", "probe"));
}

export interface ClipOptions {
  id?: string;
  /** When the clip starts playing, seconds in the current time scope. Default 0. */
  start?: number;
  /** Part of the source to play: [from, to] in source seconds. Default: all of it. */
  trim?: [from: number, to: number];
  /** Playback rate: 2 = double speed, 0.5 = slow motion. Default 1. */
  speed?: number;
  /** How long it stays on the timeline. Default: the trimmed length ÷ speed. */
  duration?: number;
  /** Repeat the trimmed part to fill `duration`. */
  loop?: boolean;
  /** Keep showing the last frame after the clip ends, instead of going transparent. */
  hold?: boolean;
  /** Drop the clip's sound. */
  muted?: boolean;
  /** Gain of the clip's sound: a number or keyframes. Default 1. */
  volume?: Signal;
  /** Seconds the clip's sound fades in and out at its ends, so cuts do not click. Default 0.08. */
  audioFade?: number;
  /**
   * Advanced: the source time (seconds) to show at each moment, as a signal. Replaces
   * trim/speed/loop for the picture. A constant freezes a frame; keyframes can ramp or reverse.
   */
  at?: Signal;
}

export interface Clip extends Tex {
  /** Where it sits on the current scope's timeline, seconds. */
  readonly start: number;
  readonly end: number;
  readonly duration: number;
  readonly source: MediaInfo;
}

/**
 * A video file as a texture (at the file's own size — use `fit()` or `place()` from
 * "scenewright/std" to put it in the frame). Its sound joins the soundtrack unless `muted`.
 * Outside [start, start + duration) the texture is transparent.
 */
export function clip(src: string, options: ClipOptions = {}): Clip {
  check(options, ["id", "start", "trim", "speed", "duration", "loop", "hold", "muted", "volume", "audioFade", "at"], "clip()");
  const site = stack();
  const info: MediaInfo = JSON.parse(__sw.media(src, site[0]?.file ?? "", "clip"));
  if (!info.hasVideo || !info.width || !info.height) throw new Error(`clip("${src}"): the file has no video stream (use audio() for sound files)`);
  const [from, to] = options.trim ?? [0, info.duration];
  if (!(from >= 0 && to > from && to <= info.duration + 0.05)) {
    throw new Error(`clip("${src}"): trim [${from}, ${to}] is outside the source, which is ${info.duration.toFixed(2)}s long`);
  }
  const speed = options.speed ?? 1;
  if (!(speed > 0)) throw new Error(`clip("${src}"): speed must be > 0 (use \`at\` with keyframes to play backwards)`);
  const natural = (to - from) / speed;
  const duration = options.duration ?? natural;
  const start = options.start ?? 0;
  const abs = origin + start;
  const at: Signal = options.at ?? {
    keys: [[abs, from, "linear"], [abs + natural, to, "linear"]],
    ...(options.loop ? { loop: "repeat" as const } : {}),
  };
  const id = nodeId("clip", options.id);
  const end = options.hold ? 1e9 : abs + duration;
  nodes.push({ id, kind: "clip", stack: site, t0: origin, when: whenOf([start, end - origin]), src: info.path, at });
  if (info.hasAudio && !options.muted && !options.at) {
    soundtrack.push({
      src: info.path, start: abs, from, duration: windowNow ? Math.min(duration, windowNow[1] - abs) : duration, speed,
      volume: options.volume ?? 1, fade_in: options.audioFade ?? 0.08, fade_out: options.audioFade ?? 0.08,
      loop: options.loop ?? false, label: id, stack: site,
    });
  }
  return { id, kind: "clip", size: [info.width, info.height], start, end: start + duration, duration, source: info };
}

/** An image file (PNG, JPEG, WebP or linear Radiance HDR) as a texture at the file's own size.
 * Set data:true for raw, independent linear channels such as normals and packed masks. */
export function picture(src: string, options: { id?: string; when?: [number, number]; data?: boolean } = {}): Tex {
  check(options, ["id", "when", "data"], "picture()");
  const site = stack();
  const info = JSON.parse(__sw.media(src, site[0]?.file ?? "", "picture"));
  const id = nodeId("picture", options.id);
  nodes.push({ id, kind: "picture", stack: site, t0: origin, when: whenOf(options.when), src: info.path, ...(options.data ? { data:true } : {}) });
  return { id, kind: "picture", size: [info.width, info.height] };
}

/** @internal Resident virtual pages and their address table are packed together by the native loader. */
export function materialPages(pages: {src:string; data:boolean; udim?:number; maxSize?:number; priority?:number}[], id: string, budget?:number): Tex {
  if (!pages.length) throw new Error("Empty material page set");
  id = nodeId("picture", id);
  nodes.push({id, kind:"picture", stack:stack(), t0:origin, when:whenOf(undefined), src:pages[0].src, pages, budget});
  // Consumers use textureDimensions at draw time. The layout depends on the GPU.
  return {id, kind:"picture", size:[1,1]};
}

export interface AudioOptions {
  /** When it starts, seconds in the current time scope. Default 0. */
  start?: number;
  /** Part of the source to play: [from, to] in source seconds. */
  trim?: [from: number, to: number];
  /** How long it plays. Default: the trimmed length, or to the end of the video, whichever is shorter. */
  duration?: number;
  speed?: number;
  /** Gain: a number or keyframes (e.g. duck music under speech). Default 1. */
  volume?: Signal;
  /** Seconds. */
  fadeIn?: number;
  /** Seconds. Ends where the sound actually ends — including when the end of the video cuts it short. */
  fadeOut?: number;
  /** Repeat the source to fill `duration`. */
  loop?: boolean;
  /** Name shown in `sw audio`. */
  label?: string;
}

/** Add a sound file (or the sound of a video file) to the soundtrack. */
export function audio(src: string, options: AudioOptions = {}): void {
  check(options, ["start", "trim", "duration", "speed", "volume", "fadeIn", "fadeOut", "loop", "label"], "audio()");
  const site = stack();
  const info: MediaInfo = JSON.parse(__sw.media(src, site[0]?.file ?? "", "audio"));
  if (!info.hasAudio) throw new Error(`audio("${src}"): the file has no audio stream`);
  const [from, to] = options.trim ?? [0, info.duration];
  if (!(from >= 0 && to > from && to <= info.duration + 0.05)) {
    throw new Error(`audio("${src}"): trim [${from}, ${to}] is outside the source, which is ${info.duration.toFixed(2)}s long`);
  }
  const speed = options.speed ?? 1;
  const start = origin + (options.start ?? 0);
  let duration = options.duration ?? (options.loop ? undefined : (to - from) / speed);
  if (windowNow) duration = Math.min(duration ?? Infinity, windowNow[1] - start);
  soundtrack.push({
    src: info.path, start, from, duration, speed, volume: options.volume ?? 1,
    fade_in: options.fadeIn ?? 0, fade_out: options.fadeOut ?? 0, loop: options.loop ?? false,
    label: options.label, stack: site,
  });
}

// ---------------------------------------------------------------- vector items

export type Anchor =
  | "top-left" | "top" | "top-right" | "left" | "center" | "right" | "bottom-left" | "bottom" | "bottom-right";

/** A color: "#rgb", "#rrggbb", "#rrggbbaa", or sRGB [r, g, b] / [r, g, b, a] with components 0–1. */
export type ColorInput = string | number[];

function parseColor(c: ColorInput, what: string): number[] {
  if (typeof c !== "string") {
    if (c.length !== 3 && c.length !== 4) throw new Error(`${what}: color array needs 3 or 4 numbers, got ${c.length}`);
    return c.length === 3 ? [...c, 1] : c;
  }
  const h = c.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]+$/.test(h) || ![3, 4, 6, 8].includes(h.length)) {
    throw new Error(`${what}: cannot parse color "${c}". Use "#rrggbb", "#rrggbbaa" or [r, g, b, a] with 0–1 components`);
  }
  const full = h.length <= 4 ? [...h].map((x) => x + x).join("") : h;
  const n = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
  return [n(0), n(2), n(4), full.length === 8 ? n(6) : 1];
}

function colorSignal(c: ColorInput | Keyframes | undefined, what: string): Signal {
  if (c === undefined) return [1, 1, 1, 1];
  return typeof c === "string" || Array.isArray(c) ? parseColor(c, what) : c;
}

/** sRGB color → linear RGB, for kernel params: `params: { tint: rgb("#ff8a3d") }`. */
export function rgb(c: ColorInput): number[] {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const [r, g, b] = parseColor(c, "rgb()");
  return [lin(r), lin(g), lin(b)];
}

/** sRGB color as [r, g, b, a] 0–1, for keyframing item colors: `color: key([0, srgba("#f00")], [1, srgba("#00f")])`. */
export function srgba(c: ColorInput): number[] {
  return parseColor(c, "srgba()");
}

export interface ItemOptions {
  /** Name shown by `sw inspect` and in checks. */
  id?: string;
  /** Position in video pixels of the item's `anchor` point. Default [0, 0]; layout helpers set it. */
  at?: [x: number, y: number];
  /** Which point of the item sits at `at`. Default "top-left". Text lines align to match. */
  anchor?: Anchor;
  /** Offset in pixels from `at`: [dx, dy]. Animate this for motion. */
  offset?: Signal;
  /** Scale around the anchor: one number, or [sx, sy] per axis (a bar growing up from `anchor: "bottom"`). */
  scale?: Signal;
  /** Degrees, clockwise, around the anchor. */
  rotate?: Signal;
  /** 0–1. */
  opacity?: Signal;
  /** Fill / text color. Default white. For keyframes use `srgba()` values. */
  color?: ColorInput | Keyframes;
  /** `false` exempts the item from `sw check` layout rules (for deliberately fleeting text). */
  lint?: boolean;
  /**
   * Pin the item to a 3D object so it tracks it on screen: `{ stage: shot, object: product, at: "top" }`.
   * `object` is the 3D object or its id string.
   * `at` picks a point on the object's on-screen box (default "top"). The item's own `anchor`
   * and `offset` still apply — e.g. `anchor: "bottom", offset: [0, -16]` floats a label above it.
   * Only for items placed directly in vector([...]).
   */
  follow?: { stage: Tex; object: string | { options: { id?: string } }; at?: Anchor };
}

export interface TextStyle {
  /** Font size in pixels. Default 48. */
  size?: number;
  /** Weight 100–900. Default 400. */
  weight?: number;
  /** Font family name: an installed family (`sw fonts`) or one returned by loadFont(). */
  font?: string;
  /** Wrap width in pixels. Default: no wrapping. */
  maxWidth?: number;
  /** Line height as a multiple of the font size. Default 1.15. */
  lineHeight?: number;
  /** Extra space between letters, pixels. */
  letterSpacing?: number;
  /** Line alignment inside the block. Default follows the anchor. */
  align?: "left" | "center" | "right";
}

export interface TextOptions extends ItemOptions, TextStyle {
  /** Successive values of one continuously visible readout in this vector layer share a reading-time check. */
  readingGroup?: string;
}

export interface StrokeOptions {
  color?: ColorInput | Keyframes;
  /** Pixels. Default 4. */
  width?: Signal;
}

export interface ShapeOptions extends ItemOptions {
  /** `false` for outline only. Default: filled with `color`. */
  fill?: boolean;
  stroke?: StrokeOptions;
  /** Fraction of the outline drawn, 0–1. Animate it to draw the shape on. */
  draw?: Signal;
}

/** A vector item: plain data. Layout helpers return modified copies. */
export interface VectorItem {
  readonly type: "text" | "rect" | "ellipse" | "path" | "group";
  readonly at: [number, number];
  readonly anchor: Anchor;
  readonly [key: string]: unknown;
}

function itemBase(o: ItemOptions, what: string) {
  if (o.at !== undefined && (!Array.isArray(o.at) || o.at.length !== 2)) throw new Error(`${what}: \`at\` must be [x, y]`);
  return {
    id: o.id, at: o.at ?? [0, 0], anchor: o.anchor ?? "top-left", offset: o.offset ?? [0, 0], scale: o.scale ?? 1,
    rotate: o.rotate ?? 0, opacity: o.opacity ?? 1, color: colorSignal(o.color, what), lint: o.lint ?? true, stack: stack(),
    follow: followOf(o.follow, what),
  };
}

function followOf(f: ItemOptions["follow"], what: string) {
  if (!f) return undefined;
  const object = typeof f.object === "string" ? f.object : f.object?.options?.id;
  if (!object) throw new Error(`${what}: \`follow.object\` needs an object with an id — give the 3D object \`id: "…"\``);
  if (!f.stage || typeof f.stage.id !== "string") throw new Error(`${what}: \`follow.stage\` must be the texture returned by stage()`);
  return { stage: f.stage.id, object, at: f.at ?? "top" };
}

function shapeBase(o: ShapeOptions, what: string) {
  const stroke = o.stroke ? { color: colorSignal(o.stroke.color, what), width: o.stroke.width ?? 4 } : undefined;
  return { fill: o.fill ?? true, stroke, draw: o.draw ?? 1, ...itemBase(o, what) };
}

const ITEM_KEYS = ["id", "at", "anchor", "offset", "scale", "rotate", "opacity", "color", "lint", "follow"];
const SHAPE_KEYS = [...ITEM_KEYS, "fill", "stroke", "draw"];
const STYLE_KEYS = ["size", "weight", "font", "maxWidth", "lineHeight", "letterSpacing", "align"];

/** A block of text for a vector() layer. */
export function text(str: string, options: TextOptions = {}): VectorItem {
  check(options, [...ITEM_KEYS, ...STYLE_KEYS, "readingGroup"], "text()");
  if (options.readingGroup !== undefined && !options.readingGroup.trim()) throw new Error("text(): readingGroup needs a nonempty name");
  return {
    type: "text", reading_group: options.readingGroup, text: String(str), size: options.size ?? 48, weight: options.weight ?? 400,
    font: options.font, max_width: options.maxWidth, line_height: options.lineHeight ?? 1.15,
    letter_spacing: options.letterSpacing ?? 0, align: options.align,
    ...itemBase(options, "text()"),
  } as VectorItem;
}

export interface RectOptions extends ShapeOptions {
  size: [width: number, height: number];
  /** Corner radius in pixels. */
  radius?: number;
}

/** A (rounded) rectangle. */
export function rect(options: RectOptions): VectorItem {
  check(options, [...SHAPE_KEYS, "size", "radius"], "rect()");
  if (!Array.isArray(options.size)) throw new Error("rect(): `size: [width, height]` is required");
  return { type: "rect", size: options.size, radius: options.radius ?? 0, ...shapeBase(options, "rect()") } as VectorItem;
}

/** An ellipse; equal width and height make a circle. */
export function ellipse(options: ShapeOptions & { size: [width: number, height: number] }): VectorItem {
  check(options, [...SHAPE_KEYS, "size"], "ellipse()");
  if (!Array.isArray(options.size)) throw new Error("ellipse(): `size: [width, height]` is required");
  return { type: "ellipse", size: options.size, ...shapeBase(options, "ellipse()") } as VectorItem;
}

/**
 * An SVG path ("M 0 0 L 100 50 C …"). Without `at`, the path's coordinates are video pixels.
 * With `at`/`anchor`, its bounding box is positioned like any other item.
 */
export function path(d: string, options: ShapeOptions = {}): VectorItem {
  check(options, SHAPE_KEYS, "path()");
  const b = __sw.pathBounds(d);
  const base = shapeBase(options, "path()");
  if (options.at === undefined) {
    base.at = [b[0], b[1]];
    base.anchor = "top-left";
  }
  return { type: "path", d, ...base, fill: options.fill ?? !options.stroke } as VectorItem;
}

/** A straight line between two points in video pixels. Animate `draw` to draw it on. */
export function line(from: [number, number], to: [number, number], options: { id?: string; color?: ColorInput | Keyframes; width?: Signal; draw?: Signal; opacity?: Signal } = {}): VectorItem {
  check(options, ["id", "color", "width", "draw", "opacity"], "line()");
  return path(`M ${from[0]} ${from[1]} L ${to[0]} ${to[1]}`, {
    id: options.id, fill: false, stroke: { color: options.color, width: options.width ?? 4 }, draw: options.draw, opacity: options.opacity,
  });
}

/**
 * Items that move, scale, rotate and fade as one. Children are positioned in the group's own
 * space; the group's `at`/`anchor` position the box around all of them.
 */
export function group(items: VectorItem[], options: ItemOptions = {}): VectorItem {
  check(options, ITEM_KEYS, "group()");
  return { type: "group", items, ...itemBase(options, "group()") } as VectorItem;
}

function styleJson(s: TextStyle): string {
  return JSON.stringify({ size: s.size, weight: s.weight, font: s.font, maxWidth: s.maxWidth, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing, align: s.align });
}

/**
 * Load a .ttf/.otf file (relative to the calling script) and return its family name:
 *
 *   const brand = loadFont("./fonts/Brand-Bold.ttf");
 *   text("Hello", { font: brand });
 *
 * System fonts need no loading; list them with `sw fonts`.
 */
export function loadFont(path: string): string {
  return __sw.font(path, stack()[0]?.file ?? "");
}

/** Measure text with the engine's real shaper. */
export function measure(str: string, style: TextStyle = {}): { width: number; height: number } {
  check(style, STYLE_KEYS, "measure()");
  const [width, height] = __sw.measure(String(str), styleJson(style));
  return { width, height };
}

export interface WordBox { text: string; x: number; y: number; width: number; height: number; line: number }

/** Wrap text like text() would and return a box per word (relative to the block's top-left). */
export function layoutWords(str: string, style: TextStyle = {}): { words: WordBox[]; width: number; height: number } {
  check(style, STYLE_KEYS, "layoutWords()");
  return JSON.parse(__sw.words(String(str), styleJson(style)));
}

export interface Box { x: number; y: number; width: number; height: number }

const FRACTIONS: Record<Anchor, [number, number]> = {
  "top-left": [0, 0], top: [0.5, 0], "top-right": [1, 0], left: [0, 0.5], center: [0.5, 0.5], right: [1, 0.5],
  "bottom-left": [0, 1], bottom: [0.5, 1], "bottom-right": [1, 1],
};

/** Fractions (0–1) of a box where an anchor sits: anchorPoint("bottom-right") → [1, 1]. */
export function anchorPoint(anchor: Anchor): [number, number] {
  const f = FRACTIONS[anchor];
  if (!f) throw new Error(`unknown anchor "${anchor}". Anchors: ${Object.keys(FRACTIONS).join(", ")}`);
  return f;
}

function restSize(item: VectorItem): [number, number] {
  const it = item as unknown as Record<string, any>;
  switch (item.type) {
    case "text": {
      const m = measure(it.text, { size: it.size, weight: it.weight, font: it.font, maxWidth: it.max_width, lineHeight: it.line_height, letterSpacing: it.letter_spacing });
      return [m.width, m.height];
    }
    case "rect":
    case "ellipse":
      return it.size;
    case "path": {
      const b = __sw.pathBounds(it.d);
      return [b[2] - b[0], b[3] - b[1]];
    }
    case "group": {
      const boxes = (it.items as VectorItem[]).map(boxOf);
      if (boxes.length === 0) return [0, 0];
      const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
      const x1 = Math.max(...boxes.map((b) => b.x + b.width)), y1 = Math.max(...boxes.map((b) => b.y + b.height));
      return [x1 - x0, y1 - y0];
    }
  }
}

/** Where an item sits at rest (ignoring animation), in its parent's pixels. */
export function boxOf(item: VectorItem): Box {
  const [w, h] = restSize(item);
  const [fx, fy] = anchorPoint(item.anchor);
  return { x: item.at[0] - w * fx, y: item.at[1] - h * fy, width: w, height: h };
}

/**
 * Where each direct child of a group (from group(), row(), column(), words()) sits at rest, in
 * the same pixels as the group itself — e.g. to draw arrows between the boxes of a row().
 */
export function childBoxes(item: VectorItem): Box[] {
  if (item.type !== "group") throw new Error("childBoxes(): expected a group (from group(), row(), column() or words())");
  const outer = boxOf(item);
  const kids = ((item as unknown as { items: VectorItem[] }).items).map(boxOf);
  if (kids.length === 0) return [];
  // Children are positioned in the group's own space, whose bounding box starts at (minX, minY).
  const minX = Math.min(...kids.map((k) => k.x)), minY = Math.min(...kids.map((k) => k.y));
  return kids.map((k) => ({ x: outer.x + k.x - minX, y: outer.y + k.y - minY, width: k.width, height: k.height }));
}

/** An item with the override layer applied to it (and to everything inside it, for a group). */
function applyLayer(item: VectorItem): VectorItem {
  const r = item as unknown as Record<string, unknown>;
  let out = r;
  if (r.type === "group" && Array.isArray(r.items)) out = { ...r, items: (r.items as VectorItem[]).map(applyLayer) };
  if (typeof r.id !== "string") return out as unknown as VectorItem;
  const own: Record<string, unknown> = { at: r.at, offset: r.offset, scale: r.scale, rotate: r.rotate, opacity: r.opacity, color: r.color };
  if (r.type === "text") Object.assign(own, { text: r.text, size: r.size, weight: r.weight });
  if (r.type === "rect" || r.type === "ellipse") own.size = r.size;
  if (r.type === "rect") own.radius = r.radius;
  const merged = overridable(r.id, r.type as string, own, r.stack);
  if (merged === own) return out as unknown as VectorItem;
  if (typeof merged.color === "string") merged.color = parseColor(merged.color, `override of "${r.id}"`);
  return { ...out, ...merged } as unknown as VectorItem;
}

/** A transparent layer of text and shapes, drawn in order. Composite it with `over()` from "scenewright/std". */
export function vector(items: VectorItem[], options: { id?: string; when?: [number, number] } = {}): Tex {
  check(options, ["id", "when"], "vector()");
  if (!Array.isArray(items)) throw new Error("vector(): expected an array of items");
  notInLoop("vector()");
  const id = nodeId("vector", options.id);
  // Items are plain data and may have been copied with { ...item, follow: … }: finish such a follow here.
  const flat = (items.flat() as VectorItem[]).map((it) => {
    if (!it || typeof it !== "object" || typeof (it as { type?: unknown }).type !== "string") {
      throw new Error("vector(): every entry must be an item made by text(), rect(), ellipse(), path(), line(), group() or a layout helper");
    }
    const f = (it as unknown as { follow?: { stage?: unknown } }).follow;
    return f && typeof f.stage !== "string" ? ({ ...it, follow: followOf(f as ItemOptions["follow"], "vector()") } as VectorItem) : it;
  }).map(applyLayer);
  nodes.push({ id, kind: "vector", stack: stack(), t0: origin, when: whenOf(options.when), items: flat });
  return { id, kind: "vector", size: current?.size ?? [1920, 1080] };
}

// ---------------------------------------------------------------- video

export interface VideoOptions {
  /** Frame size in pixels. Width must be a multiple of 4 and height even. */
  size: [width: number, height: number];
  /** Frames per second. Default 30. */
  fps?: number;
  /** Length in seconds. */
  duration: number;
}

let current: Required<VideoOptions> | null = null;

/** The options of the video being built. Only valid inside `video(…, build)`. */
export function videoInfo(): Required<VideoOptions> {
  if (!current) throw new Error("videoInfo() is only available inside the build function passed to video()");
  return current;
}

/**
 * Define the video. `build` creates nodes and returns the one that is the final picture.
 *
 *   export default video({ size: [1920, 1080], duration: 6 }, () => image(wgsl`…`));
 */
let filmsMade = 0;
let firstFilmAt = "";

export function video(options: VideoOptions, build: () => Tex): object {
  check(options, ["size", "fps", "duration"], "video()");
  // A file that makes a whole film cannot also be a part of another film.
  // (stack() leaves the call to video() out on purpose; here it is the point.)
  const site = (new Error().stack ?? "").split("\n").map((l) => l.match(/\(?([^\s()]+):\d+:\d+\)?\s*$/)?.[1]).find((f) => f && f !== "scenewright" && !f.startsWith("scenewright/")) ?? "";
  if (filmsMade++ > 0) {
    throw new Error(`video() was already called, by ${firstFilmAt || "another module"}. A file that makes a whole film cannot be imported into another film: a part of a film is a function the film calls (a 3D element: \`export default element({ name, size }, () => …)\`), not a film`);
  }
  firstFilmAt = site;
  if (!Array.isArray(options.size) || !(options.duration > 0)) throw new Error("video(): `size: [width, height]` and `duration` (seconds) are required");
  current = { fps: 30, ...options };
  const out = timeScope({ start: 0, duration: options.duration }, () => {
    // The whole-video window is implicit; only nested scopes restrict nodes.
    windowNow = null;
    return build();
  });
  if (!out || typeof out.id !== "string" || (out.kind as string) === "buffer") {
    throw new Error("video(): the build function must return the texture node that is the final picture");
  }
  if (!layer) layer = JSON.parse(__sw.overrides());
  const overrides_unused = Object.keys(layer!).filter((id) => !layerUsed.has(id));
  const graph = { size: current.size, fps: current.fps, duration: current.duration, nodes, output: out.id, audio: soundtrack, stages, editable, overrides_unused, elements, actors };
  current = null;
  return graph;
}

/** Print to the terminal while the script runs (debugging). */
export function log(...args: unknown[]): void {
  __sw.log(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
}

// Determinism: seeded randomness, frozen clock.
let seed = 0x9e3779b9;
Math.random = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
};
Date.now = () => 0;

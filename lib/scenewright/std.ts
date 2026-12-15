/**
 * Scenewright standard library.
 *
 * Nothing here is built into the engine. Every function below is ordinary code on top of the
 * core node kinds — the same code a script could write itself. If a preset is not quite
 * what you need, copy it into your script and change it.
 *
 * This module also re-exports the whole core API, so a script needs one import:
 *   import { video, clip, text, vector, over, place, fadeUp } from "scenewright/std";
 *
 * Functions that build several nodes name the internal ones after the result:
 * `bloom(x, { id: "glow" })` creates "glow.bright", "glow.tight", … and finally "glow".
 */
import {
  anchorPoint, boxOf, group, image, key, sampled, rgb, type Sampled, type ImageOptions, layoutWords, path, text, timeScope, uid, videoInfo, wgsl,
  type Anchor, type Box, type ColorInput, type Ease, type ItemOptions, type Keyframes, type Signal, type Tex,
  type TextOptions, type TextStyle, type VectorItem,
} from "scenewright";
import { ellipse, line, rect, type ShapeOptions } from "scenewright";

export * from "scenewright";
export * from "scenewright/studies";
export * from "scenewright/stage";
export * from "scenewright/splat";
export * from "scenewright/neural";
export * from "scenewright/drive";
export * from "scenewright/face";
export * from "scenewright/solid";
export * from "scenewright/shape";

// ---------------------------------------------------------------- compositing

/** `layer` over `base` (both premultiplied). The workhorse of compositing. */
export function over(base: Tex, layer: Tex, options: { opacity?: Signal; id?: string } = {}): Tex {
  return image(
    wgsl`
struct Params { opacity: f32 }
var base: texture_2d<f32>;
var layer: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let b = sample(base, uv);
    let l = sample(layer, uv) * p.opacity;
    return l + b * (1.0 - l.a);
}`,
    { id: options.id, bind: { base, layer }, params: { opacity: options.opacity ?? 1 } },
  );
}

/** Add `layer` to `base` (light on light). */
export function add(base: Tex, layer: Tex, options: { strength?: Signal; id?: string } = {}): Tex {
  return image(
    wgsl`
struct Params { strength: f32 }
var base: texture_2d<f32>;
var layer: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let b = sample(base, uv);
    return vec4f(b.rgb + sample(layer, uv).rgb * p.strength, b.a);
}`,
    { id: options.id, bind: { base, layer }, params: { strength: options.strength ?? 1 } },
  );
}

/** A flat color (linear RGB, e.g. from `rgb("#101820")`). */
export function solid(color: number[], options: { id?: string } = {}): Tex {
  return image(
    wgsl`
struct Params { color: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f { return vec4f(p.color, 1.0); }`,
    { id: options.id, params: { color: color.slice(0, 3) }, scale: 1 / 16 },
  );
}

/**
 * Fade the picture toward black: amount 0 = unchanged, 1 = black.
 *
 *   fade(picture, key([DURATION - 0.8, 0], [DURATION, 1, "inOutCubic"]))   // fade out at the end
 */
export function fade(src: Tex, amount: Signal, options: { id?: string } = {}): Tex {
  return image(
    wgsl`
struct Params { amount: f32 }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = sample(src, uv);
    return vec4f(c.rgb * (1.0 - clamp(p.amount, 0.0, 1.0)), c.a);
}`,
    { id: options.id, bind: { src }, params: { amount } },
  );
}

/**
 * Light trails: every frame keeps a fading copy of the one before. `keep` is the fraction that
 * survives each frame (0.9 = long trails, 0.6 = short). Feed it an additive draw.
 */
export function trails(src: Tex, options: { keep?: Signal; id?: string } = {}): Tex {
  return image(
    wgsl`
struct Params { keep: f32 }
var now: texture_2d<f32>;
var before: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let a = sample(now, uv);
    let b = sample(before, uv);
    return vec4f(max(a.rgb, b.rgb * p.keep), max(a.a, b.a * p.keep));
}`,
    { id: options.id, bind: { now: src }, feedback: "before", params: { keep: options.keep ?? 0.9 } },
  );
}

// ---------------------------------------------------------------- tone and blur

/**
 * Filmic tone map (ACES): HDR scene-linear in, displayable [0,1] out. Put it last when using
 * additive light. It compresses highlights and also darkens mid-tones slightly; raise `exposure`
 * to compensate.
 */
export function tonemap(src: Tex, options: { exposure?: Signal; id?: string } = {}): Tex {
  return image(
    wgsl`
struct Params { exposure: f32 }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = sample(src, uv);
    return vec4f(aces(c.rgb * p.exposure), c.a);
}`,
    { id: options.id, bind: { src }, params: { exposure: options.exposure ?? 1 } },
  );
}

const BLUR = wgsl`
struct Params { step: vec2f }
var src: texture_2d<f32>;
// 17-tap Gaussian along one axis. step = uv distance between taps.
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    var sum = vec4f(0.0);
    var total = 0.0;
    for (var i = -8; i <= 8; i++) {
        let w = exp(-0.5 * f32(i * i) / 10.24);
        sum += sample(src, uv + p.step * f32(i)) * w;
        total += w;
    }
    return sum / total;
}`;

/**
 * Gaussian blur. `radius` is in video pixels. Runs at reduced resolution (`scale`, default 0.5):
 * blurs hide the lost detail and cost a quarter as much.
 */
export function blur(src: Tex, options: { radius?: number; scale?: number; id?: string } = {}): Tex {
  const { size } = videoInfo();
  const id = options.id ?? uid("blur");
  const radius = options.radius ?? 16;
  const scale = options.scale ?? 0.5;
  const h = image(BLUR, { id: `${id}.h`, bind: { src }, scale, params: { step: [radius / 8 / size[0], 0] } });
  return image(BLUR, { id, bind: { src: h }, scale, params: { step: [0, radius / 8 / size[1]] } });
}

/**
 * Bloom: light above `threshold` bleeds into its surroundings. Feed it an HDR picture
 * (additive draws, emissive values above 1) and tone-map afterwards.
 */
export function bloom(src: Tex, options: { threshold?: number; radius?: number; strength?: Signal; id?: string } = {}): Tex {
  const id = options.id ?? uid("bloom");
  const bright = image(
    wgsl`
struct Params { threshold: f32 }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = sample(src, uv).rgb;
    let l = luma(c);
    return vec4f(c * smoothstep(p.threshold, p.threshold * 2.0 + 0.001, l), 1.0);
}`,
    { id: `${id}.bright`, bind: { src }, scale: 0.5, params: { threshold: options.threshold ?? 1 } },
  );
  const radius = options.radius ?? 32;
  const strength = options.strength ?? 0.6;
  const tight = blur(bright, { id: `${id}.tight`, radius: radius * 0.4, scale: 0.5 });
  const mid = blur(bright, { id: `${id}.mid`, radius, scale: 0.25 });
  const wide = blur(mid, { id: `${id}.wide`, radius: radius * 2.5, scale: 0.125 });
  return add(add(src, tight, { id: `${id}.sum`, strength }), wide, { id, strength });
}

/**
 * Drop shadow for a transparent layer (usually a vector() of text): returns the layer with a
 * soft dark copy of itself underneath, so it stays readable over busy pictures.
 *
 *   over(picture, shadow(titles))
 */
export function shadow(layer: Tex, options: { radius?: number; opacity?: number; offset?: [number, number]; id?: string } = {}): Tex {
  const id = options.id ?? uid("shadow");
  const soft = blur(layer, { id: `${id}.soft`, radius: options.radius ?? 18 });
  return image(
    wgsl`
struct Params { opacity: f32, offset: vec2f }
var layer: texture_2d<f32>;
var soft: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let l = sample(layer, uv);
    let s = sample(soft, uv - p.offset / sw.resolution).a * p.opacity;
    return l + vec4f(0.0, 0.0, 0.0, s) * (1.0 - l.a);
}`,
    { id, bind: { layer, soft }, params: { opacity: options.opacity ?? 0.7, offset: options.offset ?? [0, 6] } },
  );
}

// ---------------------------------------------------------------- motion presets

/** Entrance: fade in while rising `distance` pixels. Spread into text()/rect() options. */
export function fadeUp(start: number, options: { distance?: number; duration?: number } = {}): { opacity: Keyframes; offset: Keyframes } {
  const d = options.duration ?? 0.7;
  return {
    opacity: key([start, 0], [start + d, 1, "outCubic"]),
    offset: key([start, [0, options.distance ?? 40]], [start + d, [0, 0], "outCubic"]),
  };
}

/** Entrance: fade in. */
export function fadeIn(start: number, duration = 0.6): { opacity: Keyframes } {
  return { opacity: key([start, 0], [start + duration, 1, "outCubic"]) };
}

/** Fade in at `start`, hold, fade out ending at `end`. */
export function fadeInOut(start: number, end: number, fade = 0.5): { opacity: Keyframes } {
  return { opacity: key([start, 0], [start + fade, 1, "outCubic"], [end - fade, 1], [end, 0, "inCubic"]) };
}

/** Entrance: scale up from 0.6 with a small overshoot. */
export function pop(start: number, duration = 0.5): { scale: Keyframes; opacity: Keyframes } {
  return {
    scale: key([start, 0.6], [start + duration, 1, "outBack"]),
    opacity: key([start, 0], [start + duration * 0.4, 1, "outCubic"]),
  };
}

// ---------------------------------------------------------------- placing textures

/**
 * Scale a texture of any size (a clip, a picture) to fill the frame.
 * "cover" crops the overflow, "contain" letterboxes with transparency, "stretch" distorts.
 */
export function fit(src: Tex, mode: "cover" | "contain" | "stretch" = "cover", options: { id?: string } = {}): Tex {
  const { size } = videoInfo();
  const ratio = (src.size[0] / src.size[1]) / (size[0] / size[1]);
  // How much of the source's uv range one frame-width / frame-height covers.
  let scale: [number, number] = [1, 1];
  if (mode === "cover") scale = ratio > 1 ? [1 / ratio, 1] : [1, ratio];
  if (mode === "contain") scale = ratio > 1 ? [1, ratio] : [1 / ratio, 1];
  return image(
    wgsl`
struct Params { scale: vec2f }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let q = (uv - 0.5) * p.scale + 0.5;
    let inside = step(vec2f(0.0), q) * step(q, vec2f(1.0));
    return sample(src, q) * inside.x * inside.y;
}`,
    { id: options.id, bind: { src }, params: { scale } },
  );
}

export interface InsetOptions {
  /** Where the `anchor` point of the inset sits, video pixels. */
  at: [x: number, y: number];
  /** Width in video pixels; height follows the source's aspect ratio. */
  width: number;
  anchor?: Anchor;
  /** Corner radius in pixels. */
  radius?: number;
  /** Offset in pixels [dx, dy]; animate for motion. */
  offset?: Signal;
  scale?: Signal;
  /** Degrees, clockwise. */
  rotate?: Signal;
  opacity?: Signal;
  id?: string;
}

/**
 * Draw a texture as a rounded rectangle somewhere in the frame (picture-in-picture, a logo,
 * a product shot). Returns a transparent full-frame layer: composite it with `over()`.
 */
export function inset(src: Tex, options: InsetOptions): Tex {
  const height = options.width * (src.size[1] / src.size[0]);
  const [fx, fy] = anchorPoint(options.anchor ?? "top-left");
  // Center of the inset at rest; `pivot` is the anchor point that scale/rotate turn around.
  return image(
    wgsl`
struct Params { pivot: vec2f, half: vec2f, center: vec2f, offset: vec2f, scale: f32, rotate: f32, radius: f32, opacity: f32 }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = uv * sw.resolution - p.offset;
    // Undo rotation and scale around the pivot.
    let local = (rot2(-radians(p.rotate)) * (px - p.pivot)) / max(p.scale, 0.0001) + p.pivot - p.center;
    let d = sd_box(local, p.half, min(p.radius, min(p.half.x, p.half.y)));
    let mask = clamp(0.5 - d * p.scale, 0.0, 1.0);
    let q = local / (p.half * 2.0) + 0.5;
    return sample(src, clamp(q, vec2f(0.0), vec2f(1.0))) * mask * p.opacity;
}`,
    {
      id: options.id, bind: { src },
      params: {
        pivot: options.at,
        half: [options.width / 2, height / 2],
        center: [options.at[0] + options.width * (0.5 - fx), options.at[1] + height * (0.5 - fy)],
        offset: options.offset ?? [0, 0], scale: options.scale ?? 1, rotate: options.rotate ?? 0,
        radius: options.radius ?? 0, opacity: options.opacity ?? 1,
      },
    },
  );
}

// ---------------------------------------------------------------- scenes

/**
 * A stretch of the video with its own clock: inside `build`, time 0 is `start`. Everything
 * created inside only runs, and is only visible, for `duration` seconds.
 */
export function scene(start: number, duration: number, build: () => Tex): Tex {
  return timeScope({ start, duration }, build);
}

export type TransitionType =
  | "cut" | "fade" | "zoom"
  | "wipe-left" | "wipe-right" | "wipe-up" | "wipe-down"
  | "slide-left" | "slide-right" | "slide-up" | "slide-down";

/** Direction names say which way the picture MOVES: "slide-left" pushes the old scene off to the left. */
const DIRECTIONS: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/**
 * Blend from `a` to `b` as `progress` goes 0 → 1.
 * Wipes and slides move in the named direction: "wipe-right" reveals `b` from left to right.
 */
export function transition(a: Tex, b: Tex, options: { type: TransitionType; progress: Signal; id?: string }): Tex {
  const [kind, dirName] = options.type.split("-");
  const mode = { cut: 0, fade: 0, wipe: 1, slide: 2, zoom: 3 }[kind];
  if (mode === undefined || (dirName !== undefined && !DIRECTIONS[dirName])) {
    throw new Error(`transition(): unknown type "${options.type}". Types: cut, fade, zoom, wipe-left|right|up|down, slide-left|right|up|down`);
  }
  return image(
    wgsl`
struct Params { progress: f32, mode: u32, dir: vec2f }
var a: texture_2d<f32>;
var b: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let k = clamp(p.progress, 0.0, 1.0);
    if (p.mode == 1u) {
        // Wipe: a soft edge travels across the frame in direction dir.
        let along = dot(uv - 0.5, p.dir) + 0.5;
        let edge = smoothstep(k * 1.04 - 0.04, k * 1.04, along);
        return mix(sample(b, uv), sample(a, uv), edge);
    }
    if (p.mode == 2u) {
        // Slide: both pictures move by k of the frame in direction dir.
        let ua = uv - p.dir * k;
        let ub = uv - p.dir * (k - 1.0);
        let in_a = all(ua >= vec2f(0.0)) && all(ua <= vec2f(1.0));
        if (in_a) { return sample(a, ua); }
        return sample(b, ub);
    }
    if (p.mode == 3u) {
        // Zoom: the old picture pushes in and dissolves into the new one.
        let ua = (uv - 0.5) / (1.0 + k * 0.35) + 0.5;
        let ub = (uv - 0.5) / (0.85 + k * 0.15) + 0.5;
        return mix(sample(a, ua), sample(b, ub), smoothstep(0.0, 1.0, k));
    }
    return mix(sample(a, uv), sample(b, uv), k);
}`,
    { id: options.id, bind: { a, b }, params: { progress: options.progress, mode, dir: DIRECTIONS[dirName ?? "right"] } },
  );
}

export interface SceneSpec {
  /** Seconds this scene is on screen, including the transition into it. */
  duration: number;
  /** Builds the scene. Inside, time 0 is the scene's start. */
  build: () => Tex;
  /** How this scene replaces the previous one. Default "cut". The two scenes overlap for its duration. */
  transition?: TransitionType | { type: TransitionType; duration?: number; ease?: Ease };
  id?: string;
}

function transitionOf(s: SceneSpec): { type: TransitionType; duration: number; ease: Ease } {
  const t = typeof s.transition === "string" ? { type: s.transition } : s.transition ?? { type: "cut" as const };
  return { type: t.type, duration: t.type === "cut" ? 0 : t.duration ?? 0.5, ease: t.ease ?? "inOutCubic" };
}

/** When each scene of a sequence starts, and how long the whole sequence is. */
export function sequenceTimes(scenes: SceneSpec[]): { starts: number[]; duration: number } {
  const starts: number[] = [];
  let t = 0;
  scenes.forEach((s, i) => {
    if (i > 0) t -= transitionOf(s).duration;
    starts.push(t);
    t += s.duration;
  });
  return { starts, duration: t };
}

/**
 * Play scenes one after another with transitions.
 *
 *   const scenes = [{ duration: 3, build: intro }, { duration: 4, build: demo, transition: "fade" }];
 *   export default video({ size: [1920, 1080], duration: sequenceTimes(scenes).duration }, () => sequence(scenes));
 */
export function sequence(scenes: SceneSpec[], options: { id?: string } = {}): Tex {
  if (scenes.length === 0) throw new Error("sequence(): needs at least one scene");
  const { starts } = sequenceTimes(scenes);
  const base = options.id ?? uid("sequence");
  let out: Tex | null = null;
  scenes.forEach((s, i) => {
    const tex = scene(starts[i], s.duration, s.build);
    if (!out) {
      out = tex;
      return;
    }
    const tr = transitionOf(s);
    const progress = tr.duration > 0
      ? key([starts[i], 0], [starts[i] + tr.duration, 1, tr.ease])
      : key([starts[i] - 0.0002, 0], [starts[i] - 0.0001, 1, "step"]);
    out = transition(out, tex, { type: tr.type, progress, id: i === scenes.length - 1 ? base : `${base}.${i}` });
  });
  return out!;
}

// ---------------------------------------------------------------- layout

/** The frame minus a margin on every side. Default margin: 5% of the shorter side. */
export function safeArea(margin?: number): Box {
  const { size } = videoInfo();
  const m = margin ?? Math.round(Math.min(size[0], size[1]) * 0.05);
  return { x: m, y: m, width: size[0] - 2 * m, height: size[1] - 2 * m };
}

/**
 * Put an item at a named spot of a box: place(title, "center"), place(logo, "top-right").
 * The item's same-named point lands on the box's: "bottom-left" puts the item's bottom-left
 * corner in the box's bottom-left corner. The box defaults to the safe area (frame minus 5%).
 * Pass [x, y] instead of a name for an exact position.
 */
export function place(item: VectorItem, where: Anchor | [number, number], options: { in?: Box; margin?: number; anchor?: Anchor } = {}): VectorItem {
  if (Array.isArray(where)) return { ...item, at: where, anchor: options.anchor ?? item.anchor };
  const outer = options.in ?? safeArea(options.margin);
  const m = options.in ? options.margin ?? 0 : 0;
  const box = { x: outer.x + m, y: outer.y + m, width: outer.width - 2 * m, height: outer.height - 2 * m };
  const [fx, fy] = anchorPoint(where);
  return { ...item, at: [box.x + box.width * fx, box.y + box.height * fy], anchor: where };
}

type Ref = VectorItem | Box;
const boxOfRef = (r: Ref): Box => ("type" in r ? boxOf(r as VectorItem) : (r as Box));

/** Put `item` under `ref` with a gap. `align` lines up left edges, centers or right edges. */
export function below(ref: Ref, item: VectorItem, options: { gap?: number; align?: "left" | "center" | "right" } = {}): VectorItem {
  const b = boxOfRef(ref);
  const fx = { left: 0, center: 0.5, right: 1 }[options.align ?? "center"];
  return { ...item, at: [b.x + b.width * fx, b.y + b.height + (options.gap ?? 16)], anchor: (["top-left", "top", "top-right"] as const)[fx * 2] };
}

/** Put `item` over `ref` with a gap. */
export function above(ref: Ref, item: VectorItem, options: { gap?: number; align?: "left" | "center" | "right" } = {}): VectorItem {
  const b = boxOfRef(ref);
  const fx = { left: 0, center: 0.5, right: 1 }[options.align ?? "center"];
  return { ...item, at: [b.x + b.width * fx, b.y - (options.gap ?? 16)], anchor: (["bottom-left", "bottom", "bottom-right"] as const)[fx * 2] };
}

/** Put `item` to the right of `ref` with a gap. `align` lines up tops, middles or bottoms. */
export function rightOf(ref: Ref, item: VectorItem, options: { gap?: number; align?: "top" | "center" | "bottom" } = {}): VectorItem {
  const b = boxOfRef(ref);
  const fy = { top: 0, center: 0.5, bottom: 1 }[options.align ?? "center"];
  return { ...item, at: [b.x + b.width + (options.gap ?? 16), b.y + b.height * fy], anchor: (["top-left", "left", "bottom-left"] as const)[fy * 2] };
}

/** Put `item` to the left of `ref` with a gap. */
export function leftOf(ref: Ref, item: VectorItem, options: { gap?: number; align?: "top" | "center" | "bottom" } = {}): VectorItem {
  const b = boxOfRef(ref);
  const fy = { top: 0, center: 0.5, bottom: 1 }[options.align ?? "center"];
  return { ...item, at: [b.x - (options.gap ?? 16), b.y + b.height * fy], anchor: (["top-right", "right", "bottom-right"] as const)[fy * 2] };
}

/**
 * Stack items top to bottom with a gap and return them as one group, which you can then
 * `place()`: place(column([title, subtitle], { gap: 24 }), "center").
 */
export function column(items: VectorItem[], options: { gap?: number; align?: "left" | "center" | "right" } & ItemOptions = {}): VectorItem {
  const { gap = 16, align = "center", ...rest } = options;
  const fx = { left: 0, center: 0.5, right: 1 }[align];
  const width = Math.max(0, ...items.map((it) => boxOf(it).width));
  let y = 0;
  const placed = items.map((it) => {
    const h = boxOf(it).height;
    const out = { ...it, at: [width * fx, y] as [number, number], anchor: (["top-left", "top", "top-right"] as const)[fx * 2] };
    y += h + gap;
    return out;
  });
  return group(placed, rest);
}

/** Lay items out left to right with a gap and return them as one group. */
export function row(items: VectorItem[], options: { gap?: number; align?: "top" | "center" | "bottom" } & ItemOptions = {}): VectorItem {
  const { gap = 16, align = "center", ...rest } = options;
  const fy = { top: 0, center: 0.5, bottom: 1 }[align];
  const height = Math.max(0, ...items.map((it) => boxOf(it).height));
  let x = 0;
  const placed = items.map((it) => {
    const w = boxOf(it).width;
    const out = { ...it, at: [x, height * fy] as [number, number], anchor: (["top-left", "left", "bottom-left"] as const)[fy * 2] };
    x += w + gap;
    return out;
  });
  return group(placed, rest);
}

/**
 * Text split into one item per word, so each can animate on its own. Wraps at `maxWidth` like
 * text(). `each(i, word)` returns the options for word i — typically a staggered entrance:
 *
 *   words("Ship faster than ever", { size: 110, weight: 800, each: (i) => fadeUp(0.2 + i * 0.08) })
 *
 * Returns a group; position it with place() or `at`/`anchor`.
 */
export function words(str: string, options: TextOptions & { each?: (index: number, word: string) => Partial<ItemOptions> } = {}): VectorItem {
  const { each, id, at, anchor, offset, scale, rotate, opacity, color, ...style } = options;
  const align = (style as TextStyle).align ?? ({ 0: "left", 0.5: "center", 1: "right" } as const)[anchorPoint(anchor ?? "top-left")[0]];
  const laid = layoutWords(str, { ...style, align });
  const items = laid.words.map((w, i) =>
    text(w.text, { ...style, maxWidth: undefined, align: undefined, at: [w.x, w.y], color, ...(each ? each(i, w.text) : {}) }),
  );
  return group(items, { id, at, anchor, offset, scale, rotate, opacity });
}

/**
 * An arrow from one point to another. Animate `draw` (0 → 1) to draw it on.
 * `bend` curves it: pixels the middle is pushed sideways (positive = to the left of travel),
 * e.g. to arc over something that lies between the two points.
 */
export function arrow(from: [number, number], to: [number, number], options: { color?: ColorInput; width?: number; head?: number; bend?: number; draw?: Signal; opacity?: Signal; id?: string } = {}): VectorItem {
  const width = options.width ?? 5;
  const head = options.head ?? width * 4;
  const bend = options.bend ?? 0;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const len = Math.hypot(dx, dy) || 1;
  // Control point of the curve: the midpoint pushed along the left-hand normal.
  const ctrl: [number, number] = [(from[0] + to[0]) / 2 + (dy / len) * bend, (from[1] + to[1]) / 2 - (dx / len) * bend];
  const angle = Math.atan2(to[1] - ctrl[1], to[0] - ctrl[0]);
  const wing = (a: number): [number, number] => [to[0] + Math.cos(angle + a) * head, to[1] + Math.sin(angle + a) * head];
  const [l, r] = [wing(Math.PI * 0.82), wing(-Math.PI * 0.82)];
  const shaft = bend === 0 ? `L ${to[0]} ${to[1]}` : `Q ${ctrl[0]} ${ctrl[1]} ${to[0]} ${to[1]}`;
  const d = `M ${from[0]} ${from[1]} ${shaft} M ${l[0]} ${l[1]} L ${to[0]} ${to[1]} L ${r[0]} ${r[1]}`;
  return path(d, { id: options.id, fill: false, stroke: { color: options.color, width }, draw: options.draw, opacity: options.opacity });
}

/**
 * A plate sized to its content: a lower third, a button, a badge, a callout.
 *
 *   card(text("Start free", { size: 44, weight: 700, color: "#0b1020" }), { color: "#7cf2c8", radius: 60, padding: [56, 28] })
 *   card(column([name, role], { align: "left" }), { ...fadeUp(0.6) })      // then place(…, "bottom-left")
 */
export function card(content: VectorItem, options: ItemOptions & { padding?: number | [x: number, y: number]; radius?: number; stroke?: ShapeOptions["stroke"] } = {}): VectorItem {
  const { padding = [36, 22], radius = 18, stroke, color = "#0b1020d9", ...rest } = options;
  const [px, py] = typeof padding === "number" ? [padding, padding] : padding;
  const b = boxOf(content);
  const plate = rect({ size: [b.width + 2 * px, b.height + 2 * py], radius: Math.min(radius, (b.height + 2 * py) / 2), color, stroke });
  return group([plate, { ...content, at: [px, py], anchor: "top-left" }], rest);
}

/**
 * A callout pinned to a 3D object: a dot on the object, a leader line, and a card at its end —
 * all of it tracks the object as it and the camera move.
 *
 *   callout("Holds 62°C", { stage: shot, object: mug, at: "top", to: [150, -110], ...fadeIn(1) })
 *
 * `at` is the point of the object's on-screen box the dot sits on; `to` is where the card goes
 * from there, in pixels ([right, down]; negative = left/up). `content` is a string or any item
 * (e.g. a column of two texts). Animate `opacity` only.
 */
export function callout(
  content: string | VectorItem,
  options: {
    stage: Tex; object: string | { options: { id?: string } }; at?: Anchor; to?: [number, number];
    id?: string; opacity?: Signal; color?: ColorInput; lineColor?: ColorInput; textColor?: ColorInput; size?: number; lint?: boolean;
  },
): VectorItem {
  const { stage, object, at = "top", to = [140, -100], id, opacity, color = "#0b1020e6", lineColor = "#ffffff", textColor = "#ffffff", size = 34, lint } = options;
  const [dx, dy] = to;
  const item = typeof content === "string" ? text(content, { size, weight: 600, color: textColor }) : content;
  // The card's nearest corner (or edge) meets the end of the line.
  const side = Math.abs(dx) < 24 ? "" : dx > 0 ? "left" : "right";
  const edge = Math.abs(dy) < 24 ? "" : dy > 0 ? "top" : "bottom";
  const anchor = ((edge && side ? `${edge}-${side}` : edge || side) || "center") as Anchor;
  const plate = { ...card(item, { color, padding: [26, 16], radius: 14 }), at: [dx, dy] as [number, number], anchor };
  const leader = line([0, 0], [dx, dy], { color: lineColor, width: 3 });
  const dot = ellipse({ size: [14, 14], at: [0, 0], anchor: "center", color: lineColor });
  const boxes = [leader, dot, plate].map(boxOf);
  // A group is positioned by the box around its children; shift it so the dot lands on the point.
  const origin: [number, number] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return group([leader, dot, plate], { id, follow: { stage, object, at }, anchor: "top-left", offset: origin, opacity, lint });
}

/**
 * A number that counts from `from` to `to`. Text cannot change its characters over time, so this
 * makes one text item per displayed value and shows each for its moment — plain library code.
 * Nothing shows before `start`; the final value stays afterwards.
 *
 *   counter(0, 98, { start: 0.5, duration: 1.5, format: (v) => `${Math.round(v)}%`, size: 160, weight: 800 })
 */
export function counter(from: number, to: number, options: TextOptions & { start?: number; duration?: number; ease?: Ease; steps?: number; format?: (value: number) => string } = {}): VectorItem {
  const { start = 0, duration = 1.5, ease = "outCubic", steps, format = (v: number) => String(Math.round(v)), id, at, anchor, offset, scale, rotate, opacity, follow, ...style } = options;
  const { fps } = videoInfo();
  const n = Math.max(2, Math.min(steps ?? Math.ceil(duration * fps), 240));
  const eased = (p: number) => (ease === "linear" ? p : ease === "outCubic" ? 1 - Math.pow(1 - p, 3) : ease === "inOutCubic" ? (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2) : p);
  // Collapse consecutive steps that print the same string.
  const shown: { label: string; from: number }[] = [];
  for (let i = 0; i < n; i++) {
    const label = format(from + (to - from) * eased(i / (n - 1)));
    if (shown.length === 0 || shown[shown.length - 1].label !== label) shown.push({ label, from: start + (duration * i) / n });
  }
  const align = anchorPoint(anchor ?? "top-left");
  const widest = Math.max(...shown.map((s) => boxOf(text(s.label, style)).width));
  const readingGroup = options.readingGroup ?? uid("counter");
  const items = shown.map((s, i) => {
    const until = i + 1 < shown.length ? shown[i + 1].from : null;
    const keys: [number, number, Ease?][] = [[s.from - 0.0002, 0], [s.from - 0.0001, 1, "step"]];
    if (until !== null) keys.push([until - 0.0002, 1], [until - 0.0001, 0, "step"]);
    // Check every intermediate digit for clipping. Read the sequence as one label.
    return text(s.label, { ...style, at: [widest * align[0], 0], anchor: (["top-left", "top", "top-right"] as const)[align[0] * 2], opacity: key(...keys), readingGroup });
  });
  return group(items, { id, at, anchor, offset, scale, rotate, opacity, follow });
}

/**
 * Integrate a deterministic state once at a fixed rate. Return a new state from each step.
 * Multiple signals and annotations can sample the same history without rerunning the simulation.
 * at(t) holds the most recent state. signal() linearly interpolates numeric observations.
 */
export function fixedStep<S>(initial: S, advance: (state: Readonly<S>, dt: number, time: number) => S,
  options: { rate?: number; duration?: number } = {}) {
  const rate = options.rate ?? videoInfo().fps;
  const duration = options.duration ?? videoInfo().duration;
  if (!(rate > 0 && duration > 0 && Number.isFinite(rate * duration) && rate * duration <= 1e6))
    throw new Error("fixedStep(): use positive rate and duration with at most 1,000,000 steps");
  const history: S[] = [initial];
  for (let k = 1; k <= Math.ceil(rate * duration); k++) {
    history.push(advance(history[k - 1], 1 / rate, (k - 1) / rate));
  }
  return {
    at(t: number): Readonly<S> {
      if (!Number.isFinite(t)) throw new Error("fixedStep.at(): expected finite seconds");
      return history[Math.floor(Math.min(duration, Math.max(0, t)) * rate + 1e-9)];
    },
    signal(read: (state: Readonly<S>, t: number) => number | number[]): Sampled {
      return sampled(t => read(history[Math.round(t * rate)], t), { rate, to: duration });
    },
  };
}

/** Analytic damped spring, starting at rest. Frequency is in Hz. Damping 1 is critical. */
export function spring(from: number, to: number, options: { start?: number; frequency?: number; damping?: number } = {}): Sampled {
  const { start = 0, frequency = 2, damping = 0.65 } = options;
  if (![start, frequency, damping, from, to].every(Number.isFinite) || frequency <= 0 || damping < 0)
    throw new Error("spring(): use finite values, positive frequency and nonnegative damping");
  return sampled(t => {
    const x = Math.max(0, t - start) * 2 * Math.PI * frequency;
    const w = Math.sqrt(Math.abs(1 - damping ** 2));
    if (w < 1e-6) return to + (from - to) * (1 + x) * Math.exp(-x);
    if (damping < 1) return to + (from - to) * Math.exp(-damping * x) * (Math.cos(w*x) + damping * Math.sin(w*x)/w);
    const slow = 1 / (damping + w);
    return to + (from - to) * ((damping + w) * Math.exp(-slow*x) - slow * Math.exp(-(damping + w)*x)) / (2*w);
  }, { rate: Math.max(videoInfo().fps, 60) });
}

/** Constant-speed travel along a 2D or 3D polyline. Points are sampled by distance, not vertex index. */
export function alongPath(points: number[][], options: { start?: number; duration?: number; loop?: boolean } = {}): Sampled {
  const start = options.start ?? 0, duration = options.duration ?? videoInfo().duration - start;
  if (points.length < 2 || ![2,3].includes(points[0].length) ||
      points.some(p => p.length !== points[0].length || !p.every(Number.isFinite)) ||
      !Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0)
    throw new Error("alongPath(): give two or more finite points of equal dimension and positive duration");
  const path = options.loop ? [...points, points[0]] : points;
  const lengths = [0];
  for (let k = 1; k < path.length; k++)
    lengths.push(lengths[k-1] + Math.hypot(...path[k].map((x, j) => x - path[k-1][j])));
  const length = lengths[lengths.length-1];
  if (!(length > 0)) throw new Error("alongPath(): path has no length");
  return sampled(t => {
    const u = Math.max(0, (t-start)/duration);
    const d = length * (options.loop ? u % 1 : Math.min(1, u));
    let lo = 0, hi = lengths.length-1;
    while (hi-lo > 1) {
      const m = (hi+lo) >> 1;
      if (lengths[m] < d) lo = m; else hi = m;
    }
    const f = (d-lengths[lo]) / (lengths[hi]-lengths[lo] || 1);
    return path[lo].map((v,j) => v + f * (path[hi][j]-v));
  }, { rate: videoInfo().fps });
}

/**
 * One WGSL expression returning linear premultiplied vec4f. Provides uv, t and typed
 * p.name fields inferred from signals. A bound texture called src is read with sample(src, uv).
 * Example: pixelShader("vec4f(uv, p.blue, 1.0)", { params: { blue: 0.5 } })
 */
export function pixelShader(expression: string, options: Omit<ImageOptions, "bind" | "feedback"> & { textures?: Record<string, Tex> } = {}): Tex {
  const { textures = {}, params = {}, ...target } = options;
  const nameOf = (name: string) => {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)) throw new Error("pixelShader(): invalid field name " + name);
    return name;
  };
  const fields = Object.entries(params).map(([name, signal]) => {
    const v = typeof signal === "object" && "keys" in signal && !Array.isArray(signal) ? signal.keys[0][1] : signal;
    const n = typeof v === "number" ? 1 : Array.isArray(v) ? v.length : v.dims;
    if (![1,2,3,4].includes(n)) throw new Error("pixelShader(): use one to four components for " + name);
    return nameOf(name) + ": " + (n === 1 ? "f32" : "vec" + n + "f");
  });
  const declarations = Object.keys(textures).map(name => "var " + nameOf(name) + ": texture_2d<f32>;").join("\n");
  const struct = fields.length ? "struct Params { " + fields.join(", ") + " }" : "";
  const arg = fields.length ? ", p: Params" : "";
  return image(wgsl`${declarations}
${struct}
fn image(uv: vec2f, t: f32${arg}) -> vec4f { return ${expression}; }`, { ...target, params, bind: textures });
}

/** Two-color linear gradient. Start and end are normalized image coordinates. */
export function linearGradient(a: ColorInput, b: ColorInput, options: { start?: [number, number]; end?: [number, number]; id?: string } = {}): Tex {
  const { start = [0,0], end = [0,1], id } = options;
  const axis = [end[0]-start[0], end[1]-start[1]];
  const denom = axis[0]**2 + axis[1]**2;
  if (!(denom > 0 && Number.isFinite(denom))) throw new Error("linearGradient(): give two distinct finite endpoints");
  return pixelShader("vec4f(mix(p.a, p.b, clamp(dot(uv-p.origin,p.axis),0.0,1.0)),1.0)",
    { id, params: { a: rgb(a), b: rgb(b), origin: start, axis: axis.map(v => v/denom) } });
}

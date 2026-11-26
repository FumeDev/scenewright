// A reading corner in late-afternoon sun, made to read like camera footage: path-traced, every
// surface textured, a hand-operated camera, dust in the sunbeam, a filmic grade with grain.
// The elements are in ./elements, their materials in ./materials.ts. Check one alone with
//   sw check examples/room/elements/armchair.ts
import { bloom, bounds3, draw, image, key, onTopOf, orbit, passes, stage, tonemap, video, wgsl } from "scenewright/std";
import room, { ROOM } from "./elements/room.ts";
import armchair from "./elements/armchair.ts";
import sidetable from "./elements/sidetable.ts";
import floorlamp from "./elements/floorlamp.ts";
import plant from "./elements/plant.ts";
import book from "./elements/book.ts";
import mug from "./elements/mug.ts";
import rug from "./elements/rug.ts";
import painting from "./elements/painting.ts";
import curtain from "./elements/curtain.ts";

const DURATION = 6;
const SUN = { azimuth: -62, elevation: 24, intensity: 1.6 };
// Look settings, tuned against stills (see PLAN.md, "camera footage").
const SKY = 2.0;
const EXPOSURE = 0.9;
const DUST = 0.5;
const GRAIN = 0.012;

// ---- the camera: a planned move, as an operator would make it ----

const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(Math.max(x, 0), 1)); // inOutSine
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;

/**
 * Small, slow, uneven movement on top of the planned move: a camera on a slider still sways a
 * little, and the operator's corrections are never perfectly smooth. A few sine waves of unrelated
 * frequencies, the slower ones larger (so it drifts more than it shakes).
 */
function drift(seed: number, amount: number): (t: number) => number {
  const waves = [0.13, 0.29, 0.47, 0.83, 1.37, 2.3].map((f, k) => {
    const r = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return { f: f * (0.9 + 0.2 * (r - Math.floor(r))), phase: (r - Math.floor(r)) * Math.PI * 2, a: amount / Math.sqrt(f) };
  });
  return (t) => waves.reduce((s, w) => s + w.a * Math.sin(2 * Math.PI * w.f * t + w.phase), 0);
}

/** Keyframes that follow fn closely: one key per half frame (what the shutter sees too). */
function follow<T extends number | number[]>(fn: (t: number) => T) {
  const keys: [number, T][] = [];
  for (let i = 0; i <= DURATION * 48; i++) keys.push([i / 48, fn(i / 48)]);
  return key(...keys);
}

const sway = { x: drift(1, 0.0016), y: drift(2, 0.0012), z: drift(3, 0.0016), pan: drift(4, 0.05), tilt: drift(5, 0.04) };
const camera = {
  target: follow((t) => {
    const x = ease(t / DURATION);
    return [lerp(-0.6, -0.5, x) + sway.x(t), 0.85 + sway.y(t), lerp(-1.15, -1.2, x) + sway.z(t)];
  }),
  distance: follow((t) => lerp(3.0, 2.7, ease(t / DURATION))),
  azimuth: follow((t) => lerp(36, 26, ease(t / DURATION)) + sway.pan(t)),
  elevation: follow((t) => lerp(6, 5, ease(t / DURATION)) + sway.tilt(t)),
  fov: 44,
};

export default video({ size: [1920, 1080], fps: 24, duration: DURATION }, () => {
  const shell = room({ id: "room", lint: false });
  const carpet = rug({ id: "rug", on: [-0.55, -0.55], rotate: [0, 8, 0], lint: false });
  // The camera frames tight on purpose: the chair, the plant and the curtain run out of the frame
  // as it moves in, so the "cut off" rule is off for them.
  const chair = armchair({ id: "armchair", on: [-0.62, -0.85], rotate: [0, 32, 0], fabric: "#8d977a", lint: false });
  const table = sidetable({ id: "table", on: [-0.05, -1.45] });
  const lamp = floorlamp({ id: "lamp", on: [0.45, -1.68], glow: 0.9, light: false });
  const fern = plant({ id: "plant", on: [-1.53, -0.25], lint: false });
  const drape = curtain({ id: "curtain", on: [-1.93, -1.66], rotate: [0, 90, 0], lint: false });
  // Hung on the back wall (it is meant to float: no floor under it).
  const art = painting({ id: "painting", position: [-0.75, 1.42, -ROOM.half + 0.025], lint: false });
  // Small things on the table: details, not subjects (the "tiny on screen" rule is off for them).
  const b1 = onTopOf(table, book({ id: "book-1", color: "#28394f", rotate: [0, 14, 0], lint: false }), { at: [-0.05, -0.04] });
  const b2 = onTopOf(b1, book({ id: "book-2", color: "#6b2a24", rotate: [0, -9, 0], lint: false }));
  const cup = onTopOf(table, mug({ id: "mug", color: "#d6cfbf", rotate: [0, -35, 0], lint: false }), { at: [0.11, 0.08] });
  const loose = book({ id: "book-3", color: "#596b45", on: [-0.35, -0.55], rotate: [0, -28, 0], lint: false });

  const shot = stage([shell, carpet, chair, table, lamp, fern, drape, art, b1, b2, cup, loose], {
    id: "shot",
    render: "pathtrace",
    samples: 256,
    bounces: 7,
    shutter: 0.5,
    lighting: "sunset",
    // Low sun through the window in the −x wall, warm, with soft-edged shadows.
    sun: { ...SUN, color: "#ffd2a0", size: 0.6 },
    // The sky outside is many times brighter than anything in the room: exposed for the room, the
    // window burns out to white, as it does in footage.
    ambient: { sky: "#8fb0d8", ground: "#9a8a72", intensity: SKY },
    ground: false,
    backdrop: true,
    // A little haze in the air of the room: the sunbeam shows.
    fog: {
      density: 0.16, anisotropy: 0.78, color: [1, 0.97, 0.92], center: [0, 1.35, 0], radius: 3.2,
      shader: wgsl`fn fog_density(p: vec3f, t: f32) -> f32 {
        let inside = step(abs(p.x), ${ROOM.half}) * step(abs(p.z), ${ROOM.half}) * step(0.0, p.y) * step(p.y, ${ROOM.height});
        return inside * (0.55 + 0.9 * noise3(p * 1.7 + vec3f(t * 0.04, t * 0.02, 0.0)));
      }`,
    },
    // Scene light out (no tone mapping): the dust is added to it, then the film look below.
    tonemap: false,
    camera: orbit({ ...camera, aperture: 2.2, focus: chair }),
  });

  // ---- dust: specks that only show where the sun reaches them ----
  const az = (SUN.azimuth * Math.PI) / 180, el = (SUN.elevation * Math.PI) / 180;
  const w = ROOM.window, frame = 0.055;
  const dust = draw(wgsl`
struct Params {
    cam_target: vec3f, focus: vec3f, sun_dir: vec3f, sun: vec3f,
    cam_azimuth: f32, cam_elevation: f32, cam_distance: f32, cam_fov: f32, fnumber: f32, gain: f32,
}
var guide: texture_2d<f32>;
struct V { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) color: vec3f, @location(2) dist: f32 }

/// Does sunlight reach p through the window (its opening, less the glazing bars)?
fn sunlit(p: vec3f, d: vec3f) -> bool {
    if (d.x >= 0.0) { return false; }
    for (var k = 0; k < 2; k++) {
        let x = select(-${ROOM.half.toFixed(3)}, -${(ROOM.half + ROOM.wall).toFixed(3)}, k == 1);
        let h = p + d * ((x - p.x) / d.x);
        if (h.y < ${(w.y0 + frame).toFixed(3)} || h.y > ${(w.y1 - frame).toFixed(3)} || h.z < ${(w.z0 + frame).toFixed(3)} || h.z > ${(w.z1 - frame).toFixed(3)}) { return false; }
        if (abs(h.z - ${((w.z0 + w.z1) / 2).toFixed(3)}) < 0.015 || abs(h.y - ${(w.y0 + ((w.y1 - w.y0) * 2) / 3).toFixed(3)}) < 0.015) { return false; }
    }
    return true;
}

fn vertex(i: u32, v: u32, t: f32, p: Params) -> V {
    var out: V;
    out.position = vec4f(2.0, 2.0, 2.0, 1.0);   // (outside the picture: not drawn)
    // Where this speck is: anywhere in the half of the room by the window, drifting slowly down
    // and sideways on the air, wandering a little.
    let r = vec3f(rand(i, 1u), rand(i, 2u), rand(i, 3u));
    let ph = vec3f(rand(i, 4u), rand(i, 5u), rand(i, 6u)) * 6.2831853;
    let speed = 0.4 + rand(i, 7u);
    var pos = vec3f(-2.0 + r.x * 2.6, 0.05 + r.y * 2.6, -2.0 + r.z * 2.6);
    pos += vec3f(0.010, -0.006, 0.004) * t * speed;
    pos += 0.025 * vec3f(sin(t * 0.37 + ph.x), sin(t * 0.23 + ph.y), sin(t * 0.31 + ph.z));
    if (!sunlit(pos, p.sun_dir)) { return out; }
    // The camera (as the path tracer places it).
    let a = radians(p.cam_azimuth);
    let e = radians(p.cam_elevation);
    let eye = p.cam_target + p.cam_distance * vec3f(sin(a) * cos(e), sin(e), cos(a) * cos(e));
    let f = normalize(p.cam_target - eye);
    let rt = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
    let up = cross(rt, f);
    let th = tan(radians(p.cam_fov) * 0.5);
    let to = pos - eye;
    let z = dot(to, f);
    if (z < 0.2) { return out; }
    let aspect = sw.resolution.x / sw.resolution.y;
    let ndc = vec2f(dot(to, rt) / (z * th * aspect), dot(to, up) / (z * th));
    // Out of focus, a speck is a disc as wide as the lens's blur there (thin lens, 24 mm frame).
    let lens = 0.012 / th / (2.0 * p.fnumber);
    let zf = max(dot(p.focus - eye, f), 0.05);
    let blur = lens * abs(z - zf) / z / (zf * th) * sw.physical.y * 0.5;
    // (Even in focus a speck is not a hard single pixel: the lens and the sensor soften it.)
    let size = max(blur, 1.4);
    // How much light it scatters toward the camera: sunlight, mostly forward (dust is coarse).
    let g = 0.55;
    let c = dot(-p.sun_dir, normalize(eye - pos));
    let phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
    // Most specks are faint; a few are large and catch the light (a long tail, as real dust has).
    let energy = p.gain * phase * pow(rand(i, 8u), 3.0) * 2.0;
    let corner = quad_corner(v);
    out.position = vec4f(ndc + corner * (size + 1.0) / (sw.physical * 0.5), 0.0, 1.0);
    out.q = corner * (size + 1.0) / size;
    out.color = p.sun * energy / (size * size);
    out.dist = length(to);
    return out;
}

fn fragment(v: V) -> vec4f {
    // Hidden behind whatever the camera sees first at this pixel.
    let at = vec2i(v.position.xy * vec2f(textureDimensions(guide)) / sw.physical);
    let behind = textureLoad(guide, at, 0).a;
    if (behind > 0.0 && behind < v.dist) { discard; }
    let d = length(v.q);
    let disc = 1.0 - smoothstep(0.75, 1.0, d);
    return vec4f(v.color * disc, 0.0);
}`, {
    id: "dust", instances: 2500, vertices: 6, blend: "add", clear: [0, 0, 0, 0], bind: { guide: passes(shot).guide },
    params: {
      cam_target: camera.target, cam_azimuth: camera.azimuth, cam_elevation: camera.elevation, cam_distance: camera.distance, cam_fov: camera.fov,
      focus: bounds3(chair).center, fnumber: 2.2,
      sun_dir: [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)],
      sun: [SUN.intensity * 1.0, SUN.intensity * 0.65, SUN.intensity * 0.35], gain: DUST,
    },
  });

  // ---- the film look ----
  const light = image(wgsl`
var shot: texture_2d<f32>;
var dust: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f { return vec4f(sample(shot, uv).rgb + sample(dust, uv).rgb, 1.0); }`, { id: "light", bind: { shot, dust } });
  // Light above white bleeds into its surroundings (the window above all), then a filmic curve
  // that rolls highlights off into white instead of clipping them.
  const toned = tonemap(bloom(light, { threshold: 1.6, radius: 60, strength: 0.35, id: "glow" }), { exposure: EXPOSURE, id: "toned" });

  // A grade (warm highlights, cool shadows), the lens's falloff toward the corners, and grain:
  // new every frame, about a pixel and a half across, strongest in the mid-tones as on film.
  return image(wgsl`
var src: texture_2d<f32>;
fn grain(px: vec2f, seed: f32) -> f32 {
    let q = px / 1.6;
    let i = floor(q);
    let f = q - i;
    let s = f * f * (3.0 - 2.0 * f);
    let n = mix(mix(hash21(i + seed), hash21(i + vec2f(1.0, 0.0) + seed), s.x),
                mix(hash21(i + vec2f(0.0, 1.0) + seed), hash21(i + vec2f(1.0, 1.0) + seed), s.x), s.y);
    return n * 2.0 - 1.0;
}
fn image(uv: vec2f) -> vec4f {
    var c = sample(src, uv).rgb;
    let l = luma(c);
    c = mix(c * vec3f(0.96, 1.0, 1.05), c * vec3f(1.05, 1.0, 0.92), smoothstep(0.05, 0.6, l));
    c *= mix(1.0, 0.68, smoothstep(0.35, 0.85, distance(uv, vec2f(0.5, 0.52))));
    // (In video pixels, so a preview at another scale shows the same grain.)
    let px = uv * sw.resolution;
    let seed = f32(sw.frame % 997u) * 13.7;
    let n = grain(px, seed) * 0.8 + grain(px * 0.5, seed + 3.1) * 0.5;
    let amount = ${GRAIN} * sqrt(clamp(l * (1.0 - l) * 4.0, 0.0, 1.0)) + ${GRAIN} * 0.3;
    c = max(c + vec3f(n * amount) * vec3f(1.0, 0.97, 1.04), vec3f(0.0));
    return vec4f(c, 1.0);
}`, { id: "graded", bind: { src: toned } });
});

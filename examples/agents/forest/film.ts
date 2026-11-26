import { cone, cylinder, fadeIn, image, key, over, rgb, sphere, stage, sheet, text, vector, video, wgsl, place, shadow, tonemap, bloom } from "scenewright/std";

const FPS = 24;
const SUN_AZ = 172, SUN_EL = 6;
const FOV = 35, CAM_EL = 3;

// Deterministic pseudo random so the forest is the same every run.
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

export default video({ size: [1920, 1080], fps: FPS, duration: 5 }, () => {
  // ---- sky backdrop: an image kernel
  const aspect = 1920 / 1080;
  const tanH = Math.tan((FOV / 2) * Math.PI / 180);
  const sunDx = Math.tan((180 - SUN_AZ) * Math.PI / 180);   // sun is to the right of straight ahead
  const sunUvX = 0.5 + 0.5 * sunDx / (tanH * aspect);
  const sunUvY = 0.5 - 0.5 * (Math.tan((SUN_EL - CAM_EL) * Math.PI / 180) / tanH);
  const sky = image(wgsl`
struct Params { sun: vec2f, aspect: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let h = clamp(1.0 - uv.y, 0.0, 1.0);
    let zenith = srgb_to_linear(vec3f(0.42, 0.58, 0.78));
    let horizon = srgb_to_linear(vec3f(1.0, 0.86, 0.66));
    var c = mix(horizon, zenith, smoothstep(0.35, 1.0, h));
    let d = (uv - p.sun) * vec2f(p.aspect, 1.0);
    let r = length(d);
    c += vec3f(1.0, 0.7, 0.4) * 1.4 * exp(-r * 3.5);
    c += vec3f(1.0, 0.9, 0.7) * 6.0 * smoothstep(0.035, 0.0, r);
    let cl = fbm2(vec2f(uv.x * 3.0 + t * 0.01, uv.y * 7.0), 4);
    c += vec3f(0.5, 0.3, 0.2) * 0.25 * smoothstep(0.5, 0.8, cl) * (1.0 - h);
    return vec4f(c, 1.0);
}`, { params: { sun: [sunUvX, sunUvY], aspect }, id: "sky" });

  // ---- the forest
  const trunkRows: { pos: [number, number, number]; scale: number; yaw: number; tint: [number, number, number] }[] = [];
  const pineRows: typeof trunkRows = [];
  for (let i = 0; i < 170; i++) {
    const z = 6 - rnd() * 52;
    const x = (rnd() - 0.5) * 26;
    if (Math.abs(x) < 2.0) continue;               // keep a path open down the middle
    const s = 0.45 + rnd() * 0.9;
    const g = 0.75 + rnd() * 0.5;
    const row = { pos: [x, 0, z] as [number, number, number], scale: s, yaw: rnd() * 360, tint: [g * 1.05, g, g * 0.9] as [number, number, number] };
    (rnd() < 0.7 ? trunkRows : pineRows).push(row);
  }
  const trunks = cylinder({ id: "trunks", radius: 0.22, height: 24, color: "#4a3626", material: "matte", instances: trunkRows, lint: false });
  const pines = cone({ id: "pines", radius: 0.35, height: 26, color: "#2e2a22", material: "matte", instances: pineRows, lint: false });

  const rocks = [
    sphere({ id: "rock1", lint: false, radius: 0.55, color: "#6b6a66", material: "matte", scale: [1.4, 0.7, 1.0], on: [-1.5, -0.8] }),
    sphere({ id: "rock2", lint: false, radius: 0.35, color: "#5d5c58", material: "matte", scale: [1.2, 0.8, 1.0], on: [1.2, -2.0] }),
    sphere({ id: "rock3", lint: false, radius: 0.7, color: "#706e69", material: "matte", scale: [1.5, 0.6, 1.1], on: [2.7, -2.8] }),
  ];
  const log = cylinder({ id: "log", radius: 0.28, height: 3.0, color: "#6a5238", material: "matte", rotate: [0, 0, 90], on: [-3.0, -2.0], lint: false });

  const lantern = sphere({ id: "lantern", radius: 0.05, emissive: [60, 34, 12], position: [0.8, 0.9, -3.0], lint: false,
    offset: key([0, [0, 0, 0]], [2.5, [0.15, 0.1, 0.1], "inOutSine"], [5, [0, 0, 0], "inOutSine"]) });

  const shot = stage([trunks, pines, ...rocks, log, lantern], {
    id: "shot", render: "pathtrace", samples: 48, bounces: 4, shutter: 0.3, clamp: 4, glow: false, denoise: { strength: 1.5 },
    lighting: "soft",
    sun: { azimuth: SUN_AZ, elevation: SUN_EL, intensity: 1.6, color: "#ffe2b8", size: 1.0 },
    ambient: { sky: "#9fb4cc", ground: "#2a3a22", intensity: 0.25 },
    ground: { color: "#3f5a2c", roughness: 1, material: "matte" },
    fog: {
      density: 0.06, color: [0.95, 0.95, 0.95], anisotropy: 0.65, radius: 50, center: [0, 4, -20],
      shader: wgsl`
fn fog_density(p: vec3f, t: f32) -> f32 {
    let q = p.xz * 0.35 + vec2f(t * 0.15, t * 0.05);
    let patches = 0.35 + 0.9 * fbm2(q, 3);
    let ground = 0.35 + 0.65 * exp(-max(p.y, 0.0) * 0.35);
    return clamp(ground * patches, 0.0, 1.0);
}` },
    camera: {
      target: [0, 1.3, -4], distance: key([0, 9], [5, 4, "inOutSine"]), azimuth: 0, elevation: CAM_EL, fov: FOV,
    },
  });

  const grade = tonemap(over(sky, shot), { exposure: 1.0 });
  const title = vector([place(text("Morning in the Forest", { size: 110, weight: 300, letterSpacing: 6, ...fadeIn(1.0) }), "bottom")], { id: "title" });
  return over(grade, shadow(title), { id: "final" });
});

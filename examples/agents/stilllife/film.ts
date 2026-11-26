import {
  box, cylinder, image, key, model, onTopOf, orbit, over, place, shape, solid, sphere, stage, text, torus, vector, video,
  fadeIn, customMesh, cylinderMesh, group3d, wgsl, shadow, rgb, type Object3D,
} from "scenewright/std";

type V3 = [number, number, number];

/** Surface of revolution from an (r, y) polyline: outside on the right of the travel direction. */
function lathe(profile: [number, number][], segs = 64) {
  const positions: V3[] = [];
  const indices: number[] = [];
  const n = profile.length;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    for (const [r, y] of profile) positions.push([r * Math.cos(a), y, r * Math.sin(a)]);
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j, b = a + 1, c = (i + 1) * n + j, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return customMesh({ positions, indices });
}

const GLASS_H = 0.095;
const rin = (y: number) => 0.0255 + ((y - 0.012) / (GLASS_H - 0.012)) * 0.008; // inner radius at height y
const glassMesh = lathe([[0, 0], [0.028, 0], [0.0365, GLASS_H], [0.0335, GLASS_H], [rin(0.012), 0.012], [0, 0.012]]);
const WATER_TOP = 0.07;
const waterMesh = lathe([[0, 0], [rin(0.0125) - 0.0006, 0], [rin(WATER_TOP) - 0.0006, WATER_TOP - 0.0125], [0, WATER_TOP - 0.0125]]);

const WOOD = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    // planks run along x, 11 cm wide
    let plank = floor((p.z + 0.4) / 0.11);
    let seam = 1.0 - smoothstep(0.0, 0.0015, (0.5 - abs(fract((p.z + 0.4) / 0.11) - 0.5)) * 0.11);
    let tone = hash21(vec2f(plank, 7.0));
    let q = vec2f(p.x * 5.0 + tone * 40.0, p.z * 55.0);
    let warp = fbm2(q * vec2f(0.5, 0.15), 3);
    let rings = 0.5 + 0.5 * sin((p.z * 90.0 + warp * 9.0 + tone * 20.0));
    let fine = fbm2(vec2f(p.x * 40.0 + tone * 9.0, p.z * 300.0), 3);
    let dark = vec3f(0.045, 0.019, 0.008);
    let light = vec3f(0.19, 0.095, 0.042);
    var c = mix(dark, light, clamp(rings * 0.55 + fine * 0.5 + (tone - 0.5) * 0.35, 0.0, 1.0));
    c = c * (1.0 - seam * 0.8);
    s.color = c;
    s.roughness = clamp(0.38 + fine * 0.25 + seam * 0.4, 0.2, 0.9);
    s.metallic = 0.0;
    return s;
}`;

export default video({ size: [1920, 1080], fps: 24, duration: 5 }, () => {
  const TABLE_Y = 0; // table top is the y = 0 plane
  const table = box({ id: "table", size: [1.3, 0.05, 0.8], position: [0, -0.025, 0.05], shader: WOOD, lint: false });
  const wall = box({ id: "wall", size: [1.8, 1.0, 0.03], position: [0, 0.45, -0.37], color: "#d8c4a4", material: "matte", lint: false });

  // lamp: brass base, thin stem, bare bulb, dark conical shade above it
  const base = cylinder({ id: "lamp-base", radius: 0.06, height: 0.014, color: "#b08a4a", material: "metal", on: [-0.24, -0.22] });
  const stem = onTopOf(base, cylinder({ id: "lamp-stem", radius: 0.006, height: 0.12, color: "#b08a4a", material: "metal" }));
  const bulb = onTopOf(stem, sphere({ id: "bulb", radius: 0.026, color: "#ffffff", emissive: [100, 56, 23], castShadow: false }), { gap: -0.004 });
  const shade = onTopOf(bulb, shape(cylinderMesh(0.115, 0.095, 64, 0.04), { id: "lamp-shade", color: "#1f3a2b", material: "matte" }), { gap: -0.012 });

  const mug = model("../../media/mug.glb", { id: "mug", height: 0.095, on: [0.02, -0.07], rotate: [0, -35, 0], color: "#d9d2c6", material: "glossy" });
  const glass = shape(glassMesh, { id: "glass", on: [0.15, -0.14], material: "glass", ior: 1.5, color: "#f4fbff" });
  const water = shape(waterMesh, { id: "water", on: [0.15, -0.14], offset: [0, 0.0125, 0], material: "glass", ior: 1.33, color: "#e8f6ff", lint: false });
  const book1 = box({ id: "book1", size: [0.17, 0.028, 0.115], radius: 0.002, color: "#5a1f1a", material: "matte", on: [-0.1, -0.2], rotate: [0, 14, 0] });
  const book2 = onTopOf(book1, box({ id: "book2", size: [0.15, 0.02, 0.105], radius: 0.002, color: "#1e2e45", material: "matte", rotate: [0, -6, 0] }));
  const apple = sphere({ id: "apple", radius: 0.037, color: "#8f1414", material: "glossy", on: [0.09, 0.09], scale: [1, 0.9, 1] });
  const ring = torus({ id: "ring", radius: 0.021, tube: 0.0048, color: "#e0b060", material: "metal", roughness: 0.18, on: [-0.06, 0.13] });

  // focus pull: ring (front) -> mug (back); camera push-in
  const dist = (t: number) => 0.95 + (0.8 - 0.95) * (t / 5);
  const shot = stage([table, wall, base, stem, bulb, shade, mug, glass, water, book1, book2, apple, ring], {
    id: "shot", render: "pathtrace", samples: 48, bounces: 10, clamp: 4, exposure: 1.4, glow: { strength: 0.25 }, shutter: 0.3,
    lighting: "night", sun: { intensity: 0 }, ambient: { intensity: 0 }, ground: false,
    camera: orbit({
      target: [-0.03, 0.07, -0.05],
      azimuth: key([0, 8], [5, 3, "inOutSine"]),
      elevation: key([0, 13], [5, 10, "inOutSine"]),
      distance: key([0, 0.95], [5, 0.8, "inOutSine"]),
      fov: 32, blur: 0.07,
      focus: key([0, dist(0) - 0.13], [1.2, dist(1.2) - 0.13], [3.6, dist(3.6) + 0.07, "inOutCubic"], [5, dist(5) + 0.07]),
    }),
  });

  const grade = image(
    `var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32) -> vec4f {
    var c = sample(src, uv).rgb;
    let d = uv - vec2f(0.5, 0.5);
    let vig = 1.0 - 0.45 * smoothstep(0.25, 0.85, length(d * vec2f(1.0, 0.8)));
    let px = uv * sw.resolution;
    let g = hash21(px + vec2f(f32(sw.frame) * 17.0, 3.0)) - 0.5;
    c = c * vig;
    c += c * g * 0.12 + g * 0.004;
    return vec4f(max(c, vec3f(0.0)), 1.0);
}`,
    { id: "grade", bind: { src: over(solid(rgb("#000000")), shot) } },
  );

  const title = vector([
    place(text("A TABLE AT NIGHT", { size: 30, weight: 300, letterSpacing: 10, color: "#f0d9b8", ...fadeIn(2.0, 1.2) }), "bottom-left", { margin: 90 }),
  ], { id: "title" });
  return over(grade, shadow(title), { id: "final" });
});

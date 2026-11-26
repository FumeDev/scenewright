import { bounds3, box, cylinder, fadeIn, focusPull, key, lathe, lightFor, model, onTopOf, orbit, over, place, rgb, shadow, solid, sphere, stage, text, torus, vector, video, wgsl } from "scenewright/std";

const WOOD = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let warp = fbm2(vec2f(p.x * 1.5, p.z * 9.0), 3) * 0.5;
    let rings = sin((p.z * 38.0 + warp * 14.0) + fbm2(vec2f(p.x * 3.0, p.z * 2.0), 2) * 6.0);
    let fine = fbm2(vec2f(p.x * 40.0, p.z * 220.0), 3);
    let plank = floor(p.z * 6.0);
    let tone = 0.5 + 0.5 * rings;
    let dark = vec3f(0.035, 0.015, 0.006);
    let light = vec3f(0.17, 0.085, 0.035);
    var c = mix(dark, light, tone * 0.6 + fine * 0.5);
    c = c * (0.85 + 0.3 * hash21(vec2f(plank, 3.0)));
    let seam = smoothstep(0.012, 0.0, abs(fract(p.z * 6.0) - 0.0) * 0.17);
    c = c * (1.0 - 0.7 * seam);
    s.color = c;
    s.roughness = 0.45 + 0.2 * fine;
    s.metallic = 0.0;
    return s;
}`;

export default video({ size: [1920, 1080], fps: 24, duration: 5 }, () => {
  const table = box({ id: "table", size: [2.6, 0.08, 1.4], color: "#4a2a14", material: "matte", shader: WOOD, lint: false });
  const wall = box({ id: "wall", size: [3.6, 1.6, 0.04], color: "#8d8374", material: "matte", lint: false, castShadow: false, position: [0, 0.8, -0.74] });

  // the lamp
  const lampBase = onTopOf(table, cylinder({ id: "lampbase", radius: 0.07, height: 0.02, color: "#2a2018", material: "metal", roughness: 0.4 }), { at: [-0.4, -0.32] });
  const stem = onTopOf(lampBase, cylinder({ id: "lampstem", radius: 0.008, height: 0.2, color: "#b08a4a", material: "metal", roughness: 0.3 }));
  const shade = onTopOf(stem, lathe({ id: "shade", color: "#d9b27a", material: "matte", lint: false,
    profile: [[0.14, 0.0], [0.08, 0.11], [0.083, 0.11], [0.143, 0.0]] }));
  const sb = bounds3(stem).max[1];
  const bulb = sphere({ id: "bulb", radius: 0.025, color: "#fff0d0", lint: false, castShadow: false,
    emissive: lightFor("#ffb468", { radius: 0.025, distance: 0.6, level: 0.75 }),
    position: [-0.4, sb + 0.04, -0.32] });

  const book = onTopOf(table, box({ id: "book", size: [0.2, 0.035, 0.28], radius: 0.004, color: "#1f3350", material: "matte", rotate: [0, 18, 0] }), { at: [-0.06, -0.2] });
  const mug = onTopOf(book, model("../../media/mug.glb", { id: "mug", height: 0.1, color: "#d8d2c6", material: "glossy" }), { at: [0.0, 0.0] });
  const glass = onTopOf(table, lathe({ id: "glass", color: "#f2fbff", material: "glass", ior: 1.5, lint: false,
    profile: [[0.0, 0.0], [0.036, 0.0], [0.041, 0.095], [0.038, 0.095], [0.033, 0.007], [0.0, 0.007]] }), { at: [0.14, -0.06] });
  const water = cylinder({ id: "water", radius: 0.0315, height: 0.06, color: "#eef8ff", material: "glass", ior: 1.33, lint: false, position: [0.14, 0.08 + 0.007 + 0.03, -0.06] });
  const ring = onTopOf(table, torus({ id: "ring", radius: 0.02, tube: 0.0045, color: "#e0b050", material: "metal", roughness: 0.2 }), { at: [-0.08, 0.14] });
  const apple = onTopOf(table, sphere({ id: "apple", radius: 0.04, color: "#8a1410", material: "glossy", roughness: 0.35 }), { at: [0.22, 0.1] });
  const jar = onTopOf(table, cylinder({ id: "jar", radius: 0.03, height: 0.06, color: "#3d5a3a", material: "glossy" }), { at: [0.34, -0.45] });

  const shot = stage([table, wall, lampBase, stem, shade, bulb, book, mug, glass, water, ring, apple, jar], {
    id: "shot", render: "pathtrace", samples: 24, resolution: 0.6, shutter: 0.3, bounces: 8, clamp: 3, denoise: { strength: 2 },
    lighting: "night", sun: { intensity: 0 }, ambient: { intensity: 0 }, ground: false,
    camera: orbit({
      target: [0.0, 0.15, -0.1], distance: key([0, 0.95], [5, 0.7, "inOutSine"]),
      azimuth: key([0, -6], [5, 2]), elevation: 9, fov: 35,
      focus: focusPull([0.4, ring], [3.6, glass]), blur: 0.07,
    }),
  });
  const title = vector([place(text("A TABLE AT NIGHT", { size: 30, weight: 300, letterSpacing: 10, color: "#e8d3b0", ...fadeIn(2.2) }), "bottom-right", { margin: 90 })], { id: "title" });
  return over(over(solid(rgb("#000000")), shot), shadow(title), { id: "final" });
});

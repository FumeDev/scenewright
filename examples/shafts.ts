// Fog and light shafts: low sun behind a row of pillars, mist that thickens toward the floor,
// and a chrome sphere in the beams. The mist's shape is a density function written here.
import { box, fadeUp, image, key, onTopOf, orbit, over, place, rgb, shadow, sphere, stage, text, vector, video, wgsl } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 24, duration: 5 }, () => {
  const sky = image(wgsl`
struct Params { top: vec3f, low: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    return vec4f(mix(p.low, p.top, smoothstep(0.75, 0.0, uv.y)), 1.0);
}`, { id: "sky", params: { top: rgb("#070a12"), low: rgb("#2a1c14") } });

  // A colonnade: light gets through the gaps.
  const pillars = [-3, -1.8, -0.6, 0.6, 1.8, 3].map((x, i) =>
    box({ id: `pillar${i + 1}`, size: [0.5, 3.4, 0.5], on: [x, -2.2], color: "#8d867c", material: "matte" }));
  // The beam rests on all six pillars; it is placed from the third and shifted to the middle.
  const lintel = onTopOf(pillars[2], box({ id: "lintel", size: [7.2, 0.4, 0.7], color: "#8d867c", material: "matte", lint: false }), { at: [0.6, 0] });
  const plinth = box({ id: "plinth", size: [0.9, 0.5, 0.9], on: [0, 0.4], color: "#3b3f47", material: "matte" });
  const orb = onTopOf(plinth, sphere({ id: "orb", radius: 0.45, material: "chrome", color: "#fff4e0" }));

  const view = stage([...pillars, lintel, plinth, orb], {
    id: "hall", render: "pathtrace", samples: 48, exposure: 0.8,
    lighting: "night", ground: { color: "#3a3631", material: "matte" },
    sun: { azimuth: 168, elevation: 24, color: "#ffb469", intensity: 2.2, size: 1 },
    ambient: { sky: "#1b2a4a", ground: "#0c0a09", intensity: 0.7 },
    fog: {
      density: 0.07, color: [0.9, 0.9, 0.92], anisotropy: 0.6, radius: 9,
      // Thicker near the floor, with slow drifting clumps.
      shader: wgsl`
fn fog_density(p: vec3f, t: f32) -> f32 {
    let low = exp(-max(p.y, 0.0) * 0.55);
    let clumps = fbm2(p.xz * 0.6 + vec2f(t * 0.12, 0.0), 3);
    return clamp(low * (0.35 + 0.9 * clumps), 0.0, 1.0);
}`,
    },
    camera: orbit({ target: [0, 1.3, -0.4], azimuth: key([0, 16], [5, -4, "inOutSine"]), elevation: 6, distance: key([0, 9.5], [5, 8.2, "inOutSine"]), fov: 38 }),
  });

  const titles = vector([place(text("Light you can see", { size: 84, weight: 800, ...fadeUp(0.8) }), "bottom-left")], { id: "titles" });
  return over(over(sky, view), shadow(titles), { id: "final" });
});

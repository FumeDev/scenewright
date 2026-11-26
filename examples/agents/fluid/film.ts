import { column, over, place, rect, row, solid, rgb, shadow, text, vector, video, image, wgsl, key } from "scenewright/std";
import { fluid2d, liquid } from "fluid";

// Dam break: 21,000 particles, tank 480 x 250 particle spacings drawn at 3.8 px per spacing.
const TANK = { width: 480, height: 250 };
const SCALE = 3.8;
const AT: [number, number] = [48, 100];

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const sim = fluid2d({ tank: TANK, block: { x: 6, y: 40, width: 100, height: 210 }, gravity: 150, substeps: 10, viscosity: 0.1, damping: key([0, 0], [4, 0.15], [6, 0.6], [8, 1.2]), id: "water" });

  const backdrop = image(wgsl`
fn image(uv: vec2f) -> vec4f {
    let top = srgb_to_linear(vec3f(0.07, 0.11, 0.19));
    let bot = srgb_to_linear(vec3f(0.03, 0.05, 0.09));
    let v = length(uv - vec2f(0.5, 0.55));
    return vec4f(mix(top, bot, uv.y) * (1.15 - 0.5 * v), 1.0);
}`, { id: "backdrop" });

  const water = liquid(sim, { at: AT, scale: SCALE, id: "liquid" });

  const tank = vector([
    rect({ at: AT, size: [TANK.width * SCALE, TANK.height * SCALE], radius: 0, fill: false,
           stroke: { color: "#9fc4e8aa", width: 4 } }),
  ], { id: "tank" });

  const title = vector([
    place(column([
      text("DAM BREAK", { size: 46, weight: 800, letterSpacing: 4, color: "#ffffff" }),
      text("21,000 particles · position-based fluids on the GPU", { size: 26, color: "#a9c6e4" }),
    ], { gap: 6, align: "left" }), "top-left", { in: { x: 48, y: 14, width: 1200, height: 80 }, margin: 0 }),
  ], { id: "title" });

  return over(over(over(backdrop, water, { id: "scene" }), tank), shadow(title), { id: "final" });
});

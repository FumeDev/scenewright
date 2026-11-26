// A fly-over of a procedural landscape. The terrain generator is a module in ./terrain;
// this file only points a camera at it and adds a title.
import { fadeUp, image, key, orbit, over, place, rgb, shadow, stage, text, vector, video, wgsl } from "scenewright/std";
import { terrain } from "./terrain/terrain.ts";

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const sky = image(wgsl`
struct Params { top: vec3f, horizon: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = mix(p.horizon, p.top, pow(clamp(1.0 - uv.y * 1.35, 0.0, 1.0), 0.8));
    let sun = smoothstep(0.35, 0.0, distance(uv, vec2f(0.24, 0.5)));
    return vec4f(c + vec3f(1.0, 0.55, 0.25) * sun * 0.5, 1.0);
}`, { id: "sky", params: { top: rgb("#27457c"), horizon: rgb("#f0b98a") } });

  const land = terrain({ size: 70, relief: 7, trees: 1400, seed: 3 });
  const view = stage(land.objects, {
    id: "land", lighting: "sunset", ground: false,
    camera: orbit({ target: [0, 2.5, 0], azimuth: key([0, -25], [8, 35, "inOutSine"]), elevation: key([0, 16], [8, 22, "inOutSine"]), distance: key([0, 46], [8, 36, "inOutSine"]), fov: 40 }),
  });

  const titles = vector([place(text("Generated terrain", { size: 84, weight: 800, ...fadeUp(0.8) }), "bottom-left")], { id: "titles" });
  return over(over(sky, view), shadow(titles), { id: "final" });
});

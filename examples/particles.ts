// One million particles, simulated and drawn by user-written GPU code.
//
// The engine contributes no particle system: `buffer`, `compute` and `draw` are generic nodes,
// and everything specific — the physics, the look, the trails — lives in this file and
// kernels/particles.wgsl. Bloom, tone mapping and text entrance are library code from std.
import { buffer, compute, draw, image, load, text, vector, video, wgsl, key } from "scenewright";
import { bloom, fadeUp, over, tonemap } from "scenewright/std";

const COUNT = 1_000_000;
const DURATION = 8;

export default video({ size: [1920, 1080], fps: 30, duration: DURATION }, () => {
  const kernel = load("./kernels/particles.wgsl");
  const params = {
    flow: key([0, 250], [DURATION, 700, "inOutSine"]),
    pull: key([0, 1.2], [4, 3.2, "inOutCubic"], [DURATION, 1.0, "inOutCubic"]),
    drag: 0.45,
    size: 1.5,
    intensity: 0.032,
  };

  const particles = buffer(COUNT, { id: "particles" });
  compute(kernel, { id: "physics", bind: { particles }, params, substeps: 2 });
  const points = draw(kernel, {
    id: "points", instances: COUNT, blend: "add", clear: [0.004, 0.006, 0.012, 1], bind: { particles }, params,
  });

  // Trails: each frame keeps a fading copy of the last one. `feedback` hands the kernel its own
  // previous output.
  const trails = image(
    wgsl`
struct Params { keep: f32 }
var now: texture_2d<f32>;
var before: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let a = sample(now, uv);
    let b = sample(before, uv);
    return vec4f(max(a.rgb, b.rgb * p.keep), 1.0);
}`,
    { id: "trails", bind: { now: points }, feedback: "before", params: { keep: 0.86 } },
  );

  const graded = tonemap(bloom(trails, { threshold: 0.9, radius: 28, strength: 0.5 }), { exposure: 1.15, id: "graded" });

  const titles = vector(
    [
      text("1,000,000 particles", { at: [96, 900], anchor: "bottom-left", size: 92, weight: 800, ...fadeUp(0.6) }),
      text("simulated and drawn by user-written kernels", {
        at: [100, 960], anchor: "bottom-left", size: 34, weight: 500, color: "#c9d6ff", ...fadeUp(1.1, { distance: 20 }),
      }),
    ],
    { id: "titles" },
  );

  return over(graded, titles, { id: "final" });
});

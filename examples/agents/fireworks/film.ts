import { buffer, compute, draw, image, load, text, vector, video, wgsl, key } from "scenewright";
import { over, add, bloom, tonemap, pop } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const sim = load("./sim.wgsl");
  const parts = buffer(240000, { id: "particles" });
  compute(sim, { bind: { particles: parts }, params: { gravity: 260, drag: 1.1, life: 1.9 }, id: "sim" });
  const sparks = draw(sim, {
    instances: 240000, blend: "add", bind: { particles: parts },
    params: { gravity: 260, drag: 1.1, life: 1.9 }, id: "sparks",
  });

  const trails = image(
    wgsl`
var now: texture_2d<f32>;
var before: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    return max(sample(now, uv), sample(before, uv) * 0.86);
}`,
    { bind: { now: sparks }, feedback: "before", id: "trails" },
  );

  const sky = image(
    wgsl`
fn image(uv: vec2f) -> vec4f {
    let g = mix(vec3f(0.0015, 0.002, 0.008), vec3f(0.012, 0.014, 0.03), uv.y * uv.y);
    return vec4f(g, 1.0);
}`,
    { id: "sky" },
  );

  const lit = add(sky, trails, { id: "lit" });
  const glow = bloom(lit, { threshold: 0.8, radius: 40, strength: 0.4, id: "glow" });
  const toned = tonemap(glow, { exposure: 1.0, id: "toned" });

  const skyline = image(
    wgsl`
fn image(uv: vec2f) -> vec4f {
    let x = uv.x * 1920.0;
    var h = 0.0;
    for (var k = 0; k < 24; k++) {
        let c = f32(k) * 80.0 + 40.0;
        let w = 20.0 + 30.0 * hash21(vec2f(f32(k), 1.0));
        let bh = 40.0 + 130.0 * hash21(vec2f(f32(k), 2.0));
        if (abs(x - c) < w) { h = max(h, bh); }
    }
    h = max(h, 30.0);
    let y = (1.0 - uv.y) * 1080.0;
    let inside = select(0.0, 1.0, y < h);
    let win = select(0.0, 0.6, inside > 0.5 && y > 20.0 && fract(x / 14.0) < 0.3 && fract(y / 18.0) < 0.35 && hash21(floor(vec2f(x / 14.0, y / 18.0))) > 0.75);
    let col = mix(vec3f(0.003, 0.004, 0.008), vec3f(0.5, 0.35, 0.1) * 0.1, win);
    return vec4f(col * inside, inside);
}`,
    { id: "skyline" },
  );
  const scene = over(toned, skyline, { id: "scene" });

  const titles = vector(
    [text("HAPPY NEW YEAR", { at: [960, 486], anchor: "center", size: 150, weight: 800, color: "#000008", ...pop(5.0), opacity: key([5.0, 0], [5.2, 0.75, "outCubic"]) }),
     text("HAPPY NEW YEAR", { at: [960, 480], anchor: "center", size: 150, weight: 800, color: "#fff4d6", ...pop(5.0) })],
    { id: "titles" },
  );
  return over(scene, titles, { id: "final" });
});

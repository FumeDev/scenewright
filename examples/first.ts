// Smallest useful video: one image kernel, one text layer, composited.
import { image, text, vector, video, wgsl, key } from "scenewright";
import { over, fadeUp } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 4 }, () => {
  const background = image(
    wgsl`
struct Params { speed: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let q = vec2f(uv.x * 16.0 / 9.0, uv.y) * 3.0;
    let n = fbm2(q + vec2f(t * p.speed, 0.0), 5);
    let col = palette(n + t * 0.05, vec3f(0.5), vec3f(0.5), vec3f(1.0, 0.8, 0.6), vec3f(0.0, 0.15, 0.3));
    return vec4f(col * 0.35, 1.0);
}`,
    { id: "background", params: { speed: 0.25 } },
  );

  const titles = vector(
    [
      text("Scenewright", { at: [960, 500], anchor: "center", size: 150, weight: 800, ...fadeUp(0.3) }),
      text("milestone 1", {
        at: [960, 640], anchor: "center", size: 44, weight: 500, color: "#ffd9a8",
        opacity: key([0.9, 0], [1.5, 1, "outCubic"]),
      }),
    ],
    { id: "titles" },
  );

  return over(background, titles, { id: "final" });
});

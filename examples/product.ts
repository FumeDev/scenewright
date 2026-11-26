// A product shot: a rounded box turning on a turntable, a chrome ball and a ring beside it,
// studio light, soft shadows — composited over a 2D backdrop with titles.
import { beside, box, callout, fadeIn, fadeUp, image, key, onTopOf, orbit, over, place, rgb, shadow, sphere, stage, text, torus, vector, video, wgsl, cylinder } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const backdrop = image(wgsl`
struct Params { a: vec3f, b: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let glow = smoothstep(0.95, 0.0, distance(uv, vec2f(0.5, 0.62)));
    return vec4f(mix(p.a, p.b, glow), 1.0);
}`, { id: "backdrop", params: { a: rgb("#0d1016"), b: rgb("#39445c") } });

  const plinth = cylinder({ id: "plinth", radius: 1.25, height: 0.18, color: "#e9e4dc", material: "matte" });
  const product = onTopOf(plinth, box({
    id: "product", size: [0.9, 1.5, 0.9], radius: 0.09, color: "#ff5a36", material: "glossy",
    rotate: key([0, [0, -20, 0]], [6, [0, 200, 0], "inOutSine"]),
  }));
  const ball = onTopOf(plinth, sphere({ id: "ball", radius: 0.26, material: "chrome", color: "#ffffff" }), { at: [0.95, 0.25] }); // (clear of the box's corners as it turns)
  const ring = beside(plinth, torus({ id: "ring", radius: 0.42, tube: 0.1, material: "metal", color: "#e8c27a" }), "left", { gap: 0.25 });

  const shot = stage([plinth, product, ball, ring], {
    id: "shot",
    camera: orbit({ target: product, azimuth: key([0, 18], [6, 42, "inOutSine"]), elevation: 14, fill: 0.42 }),
  });

  // Labels pinned to 3D objects: the engine projects each object every frame.
  const titles = vector([
    place(text("Model One", { size: 96, weight: 800, ...fadeUp(0.6) }), "bottom-left"),
    callout("chrome", { id: "ball-label", stage: shot, object: ball, at: "right", to: [150, -120], size: 30, ...fadeIn(1.2) }),
    text("anodised", { id: "ring-label", size: 30, weight: 600, color: "#ffd9a8", follow: { stage: shot, object: ring, at: "top" }, anchor: "bottom", offset: [0, -12], ...fadeIn(1.6) }),
  ], { id: "titles" });
  return over(over(backdrop, shot), shadow(titles), { id: "final" });
});

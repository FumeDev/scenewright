// The reference renderer: the same stage API, drawn by tracing light.
// Glass refracts, chrome reflects the other objects, the lamp really lights the scene, the floor
// mirrors what stands on it, the background falls out of focus, and the turning mug is motion-blurred.
import { beside, callout, cylinder, fadeIn, fadeUp, group3d, image, key, model, onTopOf, orbit, over, place, rgb, sphere, stage, text, torus, vector, video, wgsl } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 24, duration: 5 }, () => {
  const backdrop = image(wgsl`
struct Params { a: vec3f, b: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    return vec4f(mix(p.a, p.b, smoothstep(1.0, 0.0, distance(uv, vec2f(0.5, 0.55)))), 1.0);
}`, { id: "backdrop", params: { a: rgb("#05070c"), b: rgb("#1c2740") } });

  const plinth = cylinder({ id: "plinth", radius: 1.0, height: 0.12, color: "#20242c", material: "glossy" });
  const mug = onTopOf(plinth, model("./media/mug.glb", {
    id: "mug", height: 0.8, rotate: key([0, [0, -40, 0]], [5, [0, 140, 0], "inOutSine"]),
  }));
  const marble = beside(plinth, sphere({ id: "marble", radius: 0.34, material: "glass", color: "#e8fff4" }), "right", { gap: 0.15 });
  const ring = beside(plinth, torus({ id: "ring", radius: 0.36, tube: 0.09, material: "chrome", color: "#ffffff" }), "left", { gap: 0.2 });
  // A lamp behind everything: with the path tracer it is a real light source.
  const post = cylinder({ radius: 0.03, height: 1.5, color: "#3a3f4a", material: "metal" });
  const bulb = onTopOf(post, sphere({ radius: 0.16, color: "#ffffff", emissive: [40, 22, 9] }));
  const lamp = beside(plinth, group3d([post, bulb], { id: "lamp" }), "back", { gap: 1.1 });

  const shot = stage([plinth, mug, marble, ring, lamp], {
    id: "shot", render: "pathtrace", samples: 128, shutter: 0.5,
    lighting: "studio", ground: { color: "#0d1016", material: "glossy" },
    camera: orbit({ target: [plinth, mug], azimuth: key([0, 12], [5, 38, "inOutSine"]), elevation: 9, fill: 0.5, focus: mug, blur: 0.03 }),
  });

  const labels = vector([
    callout("real refraction", { stage: shot, object: marble, at: "top", to: [120, -90], size: 30, ...fadeIn(1.4) }),
    place(text("Traced, not faked", { size: 84, weight: 800, ...fadeUp(0.5) }), "bottom-left"),
  ], { id: "labels" });
  return over(over(backdrop, shot), labels, { id: "final" });
});

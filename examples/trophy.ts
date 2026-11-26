// Grouped objects, timed appearance, glow and callouts:
// a trophy (three shapes welded into one object) drops onto a block and a lamp lights up.
import { box, callout, cone, cylinder, dropIn, fadeIn, fadeUp, group3d, image, key, onTopOf, beside, orbit, over, place, rgb, sphere, stage, text, vector, video, wgsl } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const backdrop = image(wgsl`
struct Params { a: vec3f, b: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    return vec4f(mix(p.a, p.b, smoothstep(1.0, 0.0, distance(uv, vec2f(0.5, 0.7)))), 1.0);
}`, { id: "backdrop", params: { a: rgb("#0b0d14"), b: rgb("#2a3350") } });

  const block = box({ id: "block", size: [1.2, 0.9, 1.2], radius: 0.05, color: "#27314a", material: "glossy" });

  // Build the trophy from pieces, then treat it as one object: it lands at 1.2 s and turns.
  const gold = { color: "#e8b84a", material: "metal" as const };
  const foot = cylinder({ radius: 0.28, height: 0.08, ...gold });
  const stem = onTopOf(foot, cone({ radius: 0.16, height: 0.42, ...gold }));
  const cup = onTopOf(stem, sphere({ radius: 0.24, ...gold }), { gap: -0.06 });
  const trophy = onTopOf(block, group3d([foot, stem, cup], {
    id: "trophy", pivot: "base", ...dropIn(0.4),
    rotate: key([1.2, [0, 0, 0]], [6, [0, 300, 0], "inOutSine"]),
  }));

  // A lamp whose bulb is brighter than white: the stage adds the glow.
  const post = cylinder({ radius: 0.05, height: 1.1, color: "#9aa3b5", material: "metal" });
  const bulb = onTopOf(post, sphere({ radius: 0.16, color: "#ffd9a0", emissive: [9, 5.5, 2.2] }));
  const lamp = beside(block, group3d([post, bulb], { id: "lamp", visible: key([0, 0], [2.2, 1, "step"]) }), "left", { gap: 0.7 });

  const shot = stage([block, trophy, lamp], {
    id: "shot",
    camera: orbit({ target: [block, trophy], azimuth: key([0, -18], [6, 22, "inOutSine"]), elevation: 12, fill: 0.55 }),
  });

  const labels = vector([
    callout("First place", { stage: shot, object: trophy, at: "right", to: [170, -90], ...fadeIn(1.6) }),
    callout("emissive + glow", { stage: shot, object: lamp, at: "top", to: [-150, -70], ...fadeIn(2.6) }),
    place(text("One object, three shapes", { size: 72, weight: 800, ...fadeUp(0.4) }), "bottom-left"),
  ], { id: "labels" });
  return over(over(backdrop, shot), labels, { id: "final" });
});

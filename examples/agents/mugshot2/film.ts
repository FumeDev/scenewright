import {
  beside, box, callout, card, cylinder, fadeIn, fadeUp, image, key, model, onTopOf, orbit, over, place,
  sphere, stage, text, vector, video, wgsl, column,
} from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  // Backdrop: a vertical gradient written as an image kernel (linear light).
  const backdrop = image(wgsl`
fn image(uv: vec2f, t: f32) -> vec4f {
  let top = srgb_to_linear(vec3f(0.96, 0.84, 0.74));
  let bot = srgb_to_linear(vec3f(0.22, 0.20, 0.30));
  let g = smoothstep(0.0, 1.0, uv.y);
  return vec4f(mix(top, bot, g), 1.0);
}`, { id: "backdrop" });

  // Hero and plinth.
  const plinth = cylinder({ id: "plinth", radius: 1.0, height: 0.22, color: "#e9e4dc", material: "matte" });
  const mug = onTopOf(plinth, model("../../media/mug.glb", {
    id: "mug", height: 1.0,
    rotate: key([0, [0, 0, 0]], [8, [0, 360, 0]]),
  }));

  // Accessory 1: a tall glossy stool beside the plinth, with a chrome ball resting on top of it.
  const stool = beside(plinth, cylinder({ id: "stool", radius: 0.42, height: 0.7, color: "#2f3e5c", material: "glossy" }), "right", { gap: 0.3 });
  const ball  = onTopOf(stool, sphere({ id: "ball", radius: 0.24, material: "chrome" }));

  // Accessory 2: an emissive lantern on the other side.
  const lantern = beside(plinth, sphere({ id: "lantern", radius: 0.16, color: "#ffb347", emissive: [8, 5, 2], lint: false }), "left", { gap: 0.3 });

  // Accessory 3: a rubber block in front of the plinth.
  const block = box({ id: "block", size: [0.6, 0.45, 0.6], radius: 0.05, color: "#c8553d", material: "rubber", on: [1.2, 1.1] });

  const shot = stage([plinth, mug, stool, ball, lantern, block], {
    id: "shot",
    camera: orbit({
      target: mug,
      azimuth: key([0, 20], [8, 80, "inOutSine"]),
      elevation: key([0, 12], [4, 30, "inOutSine"], [8, 10, "inOutSine"]),
      fill: 0.45,
    }),
  });

  const labels = [
    card(text("Mug", { size: 40, weight: 700, color: "#ffffff" }), {
      color: "#0b1020d9", padding: [14, 22], radius: 14,
      follow: { stage: shot, object: "mug", at: "top" }, anchor: "bottom", offset: [0, -16],
    }),
    card(text("Chrome ball", { size: 34, weight: 600, color: "#ffffff" }), {
      color: "#0b1020d9", padding: [12, 20], radius: 14,
      follow: { stage: shot, object: "ball", at: "right" }, anchor: "left", offset: [18, 0],
    }),
  ];

  const titles = vector([
    place(column([
      text("Mug No. 1", { size: 120, weight: 800, color: "#ffffff", ...fadeUp(0.3) }),
      text("Turntable study", { size: 44, color: "#ffe6cc", ...fadeUp(0.7) }),
    ], { gap: 14, align: "left" }), "bottom-left", { margin: 90 }),
    ...labels,
  ], { id: "titles" });

  return over(over(backdrop, shot, { id: "scene" }), titles, { id: "final" });
});

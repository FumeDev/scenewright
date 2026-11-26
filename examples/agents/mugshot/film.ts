import {
  beside, bloom, box, cylinder, image, key, model, onTopOf, orbit, over, place, shadow, sphere, stage, text,
  vector, video, wgsl, fadeUp, fadeIn, column,
} from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  // Backdrop: a vertical gradient from an image kernel (linear light).
  const backdrop = image(wgsl`
    fn image(uv: vec2f, t: f32) -> vec4f {
      let top = vec3f(0.02, 0.03, 0.06);
      let bot = vec3f(0.42, 0.14, 0.08);
      let c = mix(top, bot, smoothstep(0.0, 1.0, uv.y));
      return vec4f(c, 1.0);
    }
  `, { id: "backdrop" });

  const plinth = cylinder({ id: "plinth", radius: 1.1, height: 0.22, color: "#e9e4dc", material: "matte" });

  const mug = model("../../media/mug.glb", {
    id: "mug",
    height: 1.0,
    material: "glossy",
    color: "#f2efe9",
    rotate: key([0, [0, 0, 0]], [8, [0, 360, 0], "linear"]),
  });
  const onPlinth = onTopOf(plinth, mug);

  const book = beside(plinth, box({ id: "book", size: [0.7, 0.18, 0.5], radius: 0.02, color: "#2f8f83", material: "matte" }), "right", { gap: 0.35 });
  const bookTop = onTopOf(book, sphere({ id: "pebble", radius: 0.2, color: "#f4c95d", material: "glossy" }));

  const orb = beside(plinth, sphere({ id: "orb", radius: 0.28, color: "#ffb040", material: "plastic", emissive: [3.0, 1.4, 0.45] }), "left", { gap: 0.35 });

  const shot = stage([plinth, onPlinth, book, bookTop, orb], {
    id: "shot",
    camera: orbit({
      target: [onPlinth, plinth],
      azimuth: key([0, -25], [8, 35, "inOutSine"]),
      elevation: key([0, 10], [4, 30, "inOutSine"], [8, 14, "inOutSine"]),
      fill: 0.62,
    }),
  });

  const labels = vector([
    text("MUG", { size: 40, weight: 700, color: "#ffffff",
      follow: { stage: shot, object: "mug", at: "top" }, anchor: "bottom", offset: [0, -14], ...fadeIn(0.5) }),
    text("GLOW", { size: 30, weight: 700, color: "#ffffff",
      follow: { stage: shot, object: "orb", at: "top" }, anchor: "bottom", offset: [0, -12], ...fadeIn(0.8) }),
  ], { id: "labels" });

  const title = vector([
    place(column([
      text("Ceramic Mug", { size: 96, weight: 800, color: "#ffffff", ...fadeUp(0.3) }),
      text("Studio series, 2026", { size: 36, color: "#ffd9a8", ...fadeUp(0.6) }),
    ], { gap: 12, align: "left" }), "bottom-left"),
  ], { id: "title" });

  const glowing = over(backdrop, bloom(shot, { threshold: 1.0, radius: 24, strength: 0.8, id: "glow" }));
  return over(over(glowing, shadow(labels, { radius: 6, opacity: 0.8 })), title, { id: "final" });
});

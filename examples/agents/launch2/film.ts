import { arrow, audio, beside, box, callout, card, column, counter, cylinder, fadeIn, fadeInOut, fadeUp, image, inset, key, model, onTopOf,
  orbit, over, picture, place, pop, rgb, row, sequence, sequenceTimes, solid, sphere, stage, text, vector, video, wgsl, words,
  type SceneSpec } from "scenewright/std";

const backdrop = () => image(wgsl`
struct Params { a: vec3f, b: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
  let q = (uv - vec2f(0.5, 0.5)) * vec2f(1.78, 1.0);
  let n = fbm2(q * 2.2 + vec2f(t * 0.08, -t * 0.05), 4);
  let glow = smoothstep(0.9, 0.0, length(q - vec2f(0.0, 0.25 + 0.05 * sin(t))));
  let c = mix(p.a, p.b, clamp(n * 0.8 + glow * 0.6, 0.0, 1.0));
  return vec4f(c * (1.0 - 0.5 * length(q)), 1.0);
}`, { params: { a: rgb("#0a0d18"), b: rgb("#e0602a") } });

function opener() {
  const bg = backdrop();
  const logo = inset(picture("../../media/logo.png"), { at: [960, 300], anchor: "center", width: 200 });
  const titles = vector([
    place(words("Ember", { size: 190, weight: 800, align: "center", each: (i) => fadeUp(0.6 + i * 0.25) }), [960, 560], { anchor: "center" }),
    place(words("the mug that keeps time", { size: 60, weight: 500, color: "#ffd9a8", align: "center", each: (i) => fadeUp(1.2 + i * 0.2) }), [960, 740], { anchor: "center" }),
  ], { id: "titles1" });
  return over(over(bg, logo), titles);
}

function hero() {
  const plinth = cylinder({ id: "plinth", radius: 1.0, height: 0.3, color: "#2a2f3c", material: "matte" });
  const mug = onTopOf(plinth, model("../../media/mug.glb", { id: "mug", height: 1.2, color: "#e8642c", material: "glossy",
    rotate: key([0, [0, 0, 0]], [6, [0, 200, 0], "inOutSine"]) }));
  const coaster = beside(plinth, sphere({ id: "orb", radius: 0.3, material: "chrome" }), "right", { gap: 0.5 });
  const shot = stage([plinth, mug, coaster], { id: "heroStage",
    camera: orbit({ target: [mug, coaster], azimuth: key([0, -20], [6, 15, "inOutSine"]), elevation: 12, fill: 0.55 }) });
  const bg = solid(rgb("#10131d"));
  const labels = vector([
    callout("Holds 62°C for 4 hours", { stage: shot, object: mug, at: "top", to: [120, -110], ...fadeIn(1.0) }),
    callout("Magnetic charging puck", { stage: shot, object: coaster, at: "top", to: [40, -120], ...fadeIn(1.6) }),
    place(card(column([text("Ember", { size: 64, weight: 700 }), text("Sensors keep your coffee at your temperature", { size: 36 })], { gap: 6, align: "left" }),
      { ...fadeUp(2.0) }), "bottom-left"),
  ], { id: "labels2" });
  return over(over(bg, shot), labels);
}

function lineup() {
  const colors = ["#e8642c", "#3a7bd5", "#f2c14e"];
  const names = ["mugA", "mugB", "mugC"];
  const mugs = colors.map((c, i) => model("../../media/mug.glb", { id: names[i], height: 1.2, color: c, material: "glossy",
    on: [(i - 1) * 1.6, 0],
    visible: key([0, 0], [0.4 + i * 0.5, 1, "step"]),
    offset: key([0.4 + i * 0.5, [0, 1, 0]], [1.1 + i * 0.5, [0, 0, 0], "outBounce"]),
    rotate: key([0, [0, -30 + i * 20, 0]], [5.5, [0, 30 + i * 20, 0]]) }));
  const shot = stage(mugs, { id: "lineStage", camera: orbit({ target: mugs, azimuth: 0, elevation: 10, fill: 0.7 }), ground: { color: "#1a1e2b" } });
  const bg = solid(rgb("#10131d"));
  const price = counter(0, 39, { start: 2.2, duration: 1.2, format: (v) => "$" + Math.round(v), size: 150, weight: 800 });
  const cta = card(text("Order Ember today", { size: 44, weight: 700, color: "#0b1020" }), { color: "#ffb36b", radius: 60, padding: [56, 26], ...fadeUp(3.4) });
  const ui = vector([
    place(price, "top-right", { margin: 100 }),
    place(cta, "bottom", { margin: 90 }),
  ], { id: "ui3" });
  return over(over(bg, shot), ui);
}

const scenes: SceneSpec[] = [
  { duration: 4.5, build: opener },
  { duration: 6, build: hero, transition: { type: "wipe-left", duration: 0.5 } },
  { duration: 5.5, build: lineup, transition: { type: "zoom", duration: 0.5 } },
];
const total = sequenceTimes(scenes).duration;

export default video({ size: [1920, 1080], fps: 30, duration: total }, () => {
  audio("../../media/music.m4a", { volume: 0.7, fadeIn: 0.5, fadeOut: 1.5 });
  return sequence(scenes, { id: "final" });
});

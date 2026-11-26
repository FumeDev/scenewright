import {
  arrow, audio, beside, card, column, counter, cylinder, fadeIn, fadeUp, key, line, model, onTopOf, orbit, over, picture,
  place, pop, row, sequence, sequenceTimes, shadow, solid, rgb, rect, sphere, stage, text, vector, video, wgsl, words, image, inset, path,
  type SceneSpec,
} from "scenewright/std";

const MUG = "../../media/mug.glb";

// ---------- scene 1: 2D opener ----------
function opener() {
  const bg = image(wgsl`
    fn image(uv: vec2f, t: f32) -> vec4f {
      let p = (uv - vec2f(0.5, 0.5)) * vec2f(1.78, 1.0);
      let n = fbm2(p * 2.5 + vec2f(t * 0.15, -t * 0.1), 4);
      let glow = exp(-length(p - vec2f(0.35, 0.15)) * 2.2);
      let base = mix(vec3f(0.004, 0.006, 0.02), vec3f(0.02, 0.012, 0.03), uv.y);
      let ember = vec3f(0.9, 0.22, 0.04) * glow * (0.35 + 0.5 * n);
      let rings = 0.5 + 0.5 * sin(length(p) * 40.0 - t * 1.5);
      let col = base + ember * 0.6 + vec3f(0.08, 0.02, 0.0) * rings * glow * 0.3;
      return vec4f(col, 1.0);
    }
  `, { id: "backdrop" });
  const logo = inset(picture("../../media/logo.png", { id: "logo0" }), { at: [960, 250], anchor: "center", width: 200, id: "logo" });
  const logoItem = place(rect({ size: [10, 10], color: "#00000000" }), "top-left");
  void logoItem;
  const title = place(column([
    words("Ember", { size: 190, weight: 800, each: (i) => fadeUp(0.9 + i * 0.25) }),
    words("the mug that keeps time", { size: 64, weight: 400, color: "#ffd9a8", each: (i) => fadeUp(1.4 + i * 0.22) }),
  ], { gap: 24, align: "center" }), "center");
  const titles = vector([title], { id: "titles1" });
  return over(over(bg, logo), shadow(titles), { id: "scene1" });
}

// ---------- scene 2: 3D hero ----------
function hero() {
  const plinth = cylinder({ id: "plinth", radius: 1.1, height: 0.25, color: "#e9e4dc", material: "matte" });
  const mug = onTopOf(plinth, model(MUG, { id: "mug", height: 1.1, color: "#ff6a2b", material: "glossy",
    rotate: key([0, [0, 0, 0]], [6, [0, 200, 0], "inOutSine"]) }));
  const orb = beside(plinth, sphere({ id: "orb", radius: 0.28, material: "chrome" }), "right", { gap: 0.5 });
  const shot = stage([plinth, mug, orb], {
    id: "shot",
    camera: orbit({ target: [mug, orb], azimuth: key([0, -25], [6, 20, "inOutSine"]), elevation: 14, fill: 0.62 }),
  });
  const bg = solid(rgb("#14101c"));
  const c1 = card(column([text("Holds 62°C", { size: 40, weight: 700 }), text("for four hours", { size: 28 })], { gap: 4, align: "left" }),
    { color: "#0b1020e6", ...fadeUp(1.0), follow: { stage: shot, object: "mug", at: "top" }, anchor: "bottom-right", offset: [-90, -60] });
  const c2 = card(column([text("Chrome timer orb", { size: 40, weight: 700 }), text("tells you when", { size: 28 })], { gap: 4, align: "left" }),
    { color: "#0b1020e6", ...fadeUp(1.6), follow: { stage: shot, object: "orb", at: "top" }, anchor: "bottom-left", offset: [90, -60] });
  const lower = place(card(column([text("Ember", { size: 54, weight: 700 }), text("Slow-cooled ceramic, built to last", { size: 30 })], { gap: 8, align: "left" }),
    { color: "#0b1020d9", ...fadeUp(2.2) }), "bottom-left");
  const l1 = path("M 0 0 L -150 -100", { anchor: "bottom-right", stroke: { color: "#ffd9a8", width: 3 }, draw: key([1.0, 0], [1.5, 1]), follow: { stage: shot, object: "mug", at: "top" } });
  const l2 = path("M 0 0 L 150 -100", { anchor: "bottom-left", stroke: { color: "#ffd9a8", width: 3 }, draw: key([1.6, 0], [2.1, 1]), follow: { stage: shot, object: "orb", at: "top" } });
  const ui = vector([l1, l2, c1, c2, lower], { id: "ui2" });
  return over(over(bg, shot), shadow(ui), { id: "scene2" });
}

// ---------- scene 3: line-up ----------
function lineup() {
  const colors = ["#ff6a2b", "#2bb7ff", "#9be15d"];
  const plates = colors.map((c, i) => model(MUG, { id: "m" + i, height: 1.1, color: c, material: "glossy",
    on: [(i - 1) * 1.6, 0], pivot: "base",
    scale: key([0.3 + i * 0.5, [0.01, 0.01, 0.01]], [1.0 + i * 0.5, [1, 1, 1], "outBack"]),
    rotate: key([0, [0, 0, 0]], [5, [0, 90, 0]]) }));
  const shot = stage(plates, { id: "shot3", camera: orbit({ target: plates, azimuth: key([0, 10], [5, -10]), elevation: 12, fill: 0.7 }) });
  const price = row([
    text("$", { size: 90, weight: 700 }),
    counter(0, 39, { start: 1.8, duration: 1.4, size: 150, weight: 800 }),
  ], { gap: 6, align: "bottom", ...fadeIn(1.6) });
  const cta = card(text("Order Ember today", { size: 48, weight: 700, color: "#14101c" }), { color: "#ffb36b", radius: 60, padding: [56, 26], ...pop(3.2) });
  const ui = vector([place(price, "top"), place(cta, "bottom")], { id: "ui3" });
  return over(over(solid(rgb("#1a1424")), shot), shadow(ui), { id: "scene3" });
}

const scenes: SceneSpec[] = [
  { duration: 4.5, build: opener },
  { duration: 6.5, build: hero, transition: { type: "fade", duration: 0.7 } },
  { duration: 5.3, build: lineup, transition: "wipe-left" },
];
const total = sequenceTimes(scenes).duration;

export default video({ size: [1920, 1080], fps: 30, duration: total }, () => {
  audio("../../media/music.m4a", { volume: 0.7, fadeIn: 0.5, fadeOut: 1.5 });
  return sequence(scenes);
});

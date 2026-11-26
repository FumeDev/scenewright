import {
  audio, boxOf, below, card, clip, column, counter, fade, fadeIn, fadeUp, fit, image, inset, key, line, over,
  picture, place, rgb, sequence, sequenceTimes, shadow, solid, text, vector, video, words, wgsl,
  type SceneSpec, type Tex,
} from "scenewright/std";

const MEDIA = "../../media";
const T = 0.5; // transition length

function titleScene(): Tex {
  const bg = image(wgsl`
fn image(uv: vec2f, t: f32) -> vec4f {
    let c = uv - vec2f(0.5 + 0.18 * sin(t * 0.8), 0.5 + 0.1 * cos(t * 0.6));
    let g = exp(-dot(c, c) * 3.0);
    return vec4f(vec3f(0.005, 0.01, 0.04) + vec3f(0.30, 0.04, 0.22) * g, 1.0);
}`, { id: "title.bg" });

  const headline = words("Launch Week", { size: 150, weight: 800, color: "#ffffff", each: (i) => fadeUp(0.2 + i * 0.3) });
  const sub = text("five days, five releases", { size: 52, color: "#ffd9a8", ...fadeUp(1.2) });
  const block = place(column([headline, sub], { gap: 24, align: "center" }), "center");
  return over(bg, shadow(vector([block], { id: "title.text" })), { id: "title" });
}

function footageScene(): Tex {
  const footage = fit(clip(`${MEDIA}/broll.mp4`, { trim: [1, 5.5] }), "cover", { id: "footage" });
  const lowerThird = place(card(
    column([text("Scenewright 0.2", { size: 56, weight: 700 }), text("rendered on the GPU", { size: 30, color: "#ffd9a8" })],
      { gap: 8, align: "left" }),
    { color: "#0b1020d9", radius: 20, ...fadeUp(0.6) }), "bottom-left");
  const logo = inset(picture(`${MEDIA}/logo.png`, { id: "logo" }), {
    at: [1840, 80], anchor: "top-right", width: 160, id: "logo.inset",
    scale: key([0.2, 0.6], [0.7, 1, "outBack"]),
    opacity: key([0.2, 0], [0.45, 1, "outCubic"]),
  });
  return over(over(footage, vector([lowerThird], { id: "lower" })), logo, { id: "footage.out" });
}

function ctaScene(): Tex {
  const count = counter(0, 250, {
    start: 0.3, duration: 2, size: 220, weight: 800, color: "#ffffff",
    format: (v) => String(Math.round(v)), id: "count",
  });
  const caption = text("teams onboard", { size: 48, color: "#ffd9a8", ...fadeIn(0.5) });
  const stat = place(column([count, caption], { gap: 0, align: "center" }), [960, 380], { anchor: "center" });
  const button = below(stat, card(text("Start free", { size: 56, weight: 700, color: "#0b1020" }), {
    color: "#7cf2c8", radius: 60, padding: [64, 28], id: "button", ...fadeUp(1.8),
  }), { gap: 60, align: "center" });
  const b = boxOf(button);
  const y = b.y + b.height + 36;
  const underline = line([b.x, y], [b.x + b.width, y], {
    color: "#7cf2c8", width: 4, draw: key([2.6, 0], [3.6, 1, "inOutCubic"]),
  });
  return over(solid(rgb("#0b1020")), vector([stat, button, underline], { id: "cta.items" }), { id: "cta" });
}

const scenes: SceneSpec[] = [
  { duration: 3.5, build: titleScene },
  { duration: 4.5, build: footageScene, transition: { type: "fade", duration: T } },
  { duration: 4.5, build: ctaScene, transition: { type: "slide-left", duration: T } },
];
const total = sequenceTimes(scenes).duration; // 11.5 s

export default video({ size: [1920, 1080], fps: 30, duration: total }, () => {
  // Music under everything; ducked while the footage scene (starts at 3.0 s, ends 7.5 s) plays.
  audio(`${MEDIA}/music.m4a`, {
    duration: total, label: "music", fadeOut: 1,
    volume: key([0, 0.7], [2.9, 0.7], [3.3, 0.25], [7.2, 0.25], [7.7, 0.7]),
  });
  const picture_ = sequence(scenes, { id: "film" });
  return fade(picture_, key([total - 0.5, 0], [total, 1, "inOutCubic"]), { id: "final" });
});

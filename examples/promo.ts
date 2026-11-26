// A three-scene promo: titles, footage with a lower third and logo, an outro with a counter.
// Scenes have their own clocks (time 0 = the scene's start); layout is done by library helpers,
// not by hand-computed coordinates.
import { audio, boxOf, clip, group, image, key, picture, rect, rgb, text, vector, video, wgsl } from "scenewright";
import {
  arrow, below, column, counter, fade, fadeIn, fadeUp, fit, inset, over, place, pop, sequence, sequenceTimes, shadow, words,
  type SceneSpec,
} from "scenewright/std";

function backdrop(a: string, b: string) {
  return image(
    wgsl`
struct Params { a: vec3f, b: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let n = fbm2(uv * vec2f(3.2, 1.8) + vec2f(t * 0.08, -t * 0.05), 4);
    let glow = smoothstep(0.9, 0.0, distance(uv, vec2f(0.5 + 0.2 * sin(t * 0.4), 0.35)));
    return vec4f(mix(p.a, p.b, n) * (0.55 + 0.6 * glow), 1.0);
}`,
    { params: { a: rgb(a), b: rgb(b) } },
  );
}

const intro: SceneSpec = {
  duration: 3.2,
  build: () => {
    const title = place(words("Meet Scenewright", { size: 136, weight: 800, each: (i) => fadeUp(0.25 + i * 0.14) }), "center");
    const sub = below(title, text("video, written as code", { size: 46, weight: 500, color: "#bcd0ff", ...fadeIn(1.1) }), { gap: 30 });
    return over(backdrop("#0b1433", "#3a1a66"), vector([title, sub], { id: "intro-titles" }));
  },
};

const footage: SceneSpec = {
  duration: 4.6,
  transition: { type: "slide-left", duration: 0.6 },
  build: () => {
    const broll = fit(clip("./media/broll.mp4", { id: "broll", trim: [1, 5.6], volume: 0.5 }), "cover", { id: "broll-fit" });

    // Lower third: a plate sized to its text.
    const labels = column(
      [text("Ray-marched b-roll", { size: 54, weight: 700 }), text("an MP4 clip, cut and placed by the script", { size: 30, color: "#d6e2ff" })],
      { gap: 10, align: "left" },
    );
    const size = boxOf(labels);
    const plate = rect({ size: [size.width + 72, size.height + 44], radius: 20, color: "#0b1020d9" });
    const card = place(group([plate, place(labels, [36, 22])], { id: "lower-third", ...fadeUp(0.7) }), "bottom-left");

    const logo = inset(picture("./media/logo.png", { id: "logo" }), { at: [1920 - 72, 72], anchor: "top-right", width: 150, ...pop(1.0) });
    return over(over(broll, logo), shadow(vector([card], { id: "footage-titles" })));
  },
};

const outro: SceneSpec = {
  duration: 3.6,
  transition: "fade",
  build: () => {
    const number = counter(0, 1349, { start: 0.3, duration: 1.4, size: 190, weight: 800, anchor: "center", id: "fps-counter" });
    const unit = text("frames per second", { size: 48, weight: 500, color: "#ffd9a8", ...fadeIn(0.5) });
    const stack = place(column([number, unit], { gap: 18 }), "center");
    const b = boxOf(stack);
    const underline = arrow([b.x, b.y + b.height + 36], [b.x + b.width, b.y + b.height + 36], { color: "#ffd9a8", width: 6, draw: key([1.4, 0], [2.2, 1, "inOutCubic"]) });
    return over(backdrop("#1a0f08", "#5a2a12"), vector([stack, underline], { id: "outro-titles" }));
  },
};

const scenes = [intro, footage, outro];
const total = sequenceTimes(scenes).duration;

export default video({ size: [1920, 1080], fps: 30, duration: total }, () => {
  // Music under everything, ducked while the footage (which has its own sound) plays.
  audio("./media/music.m4a", {
    label: "music", loop: true, fadeIn: 0.4, fadeOut: 1.2,
    volume: key([0, 0.8], [2.6, 0.8], [3.2, 0.35, "inOutSine"], [6.6, 0.35], [7.2, 0.8, "inOutSine"]),
  });
  return fade(sequence(scenes, { id: "cut" }), key([total - 0.5, 0], [total, 1, "inCubic"]), { id: "final" });
});

import { audio, boxOf, childBoxes, clip, group, image, key, line, picture, rect, rgb, text, vector, video, wgsl, type Tex } from "scenewright";
import {
  column, counter, fade, fadeIn, fadeUp, fit, inset, over, place, pop,
  sequence, sequenceTimes, shadow, solid, words, type SceneSpec,
} from "scenewright/std";

// ---------------------------------------------------------------- scene 1: title

function titleScene(): Tex {
  const bg = image(
    wgsl`
struct Params { a: vec3f, b: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let n = fbm2(uv * 3.0 + vec2f(t * 0.05, -t * 0.03), 4);
    let c = mix(p.a, p.b, clamp(uv.y + (n - 0.5) * 0.6, 0.0, 1.0));
    let d = length((uv - vec2f(0.5 + 0.15 * sin(t * 0.6), 0.45)) * vec2f(1.8, 1.0));
    let glow = exp(-d * 3.0) * 0.35;
    return vec4f(c + vec3f(glow) * vec3f(0.9, 0.5, 1.0), 1.0);
}`,
    { id: "title.bg", params: { a: rgb("#0b1020"), b: rgb("#2a1248") } },
  );
  const head = words("Launch Week", { size: 150, weight: 800, id: "headline", each: (i) => fadeUp(0.3 + i * 0.3) });
  const sub = text("five days, five releases", { size: 52, color: "#c9d6ff", id: "subline", ...fadeUp(1.2) });
  const block = column([head, sub], { gap: 24, align: "center", id: "title.block" });
  return over(bg, shadow(vector([place(block, "center")], { id: "title.text" })), { id: "title" });
}

// ---------------------------------------------------------------- scene 2: footage

function footageScene(): Tex {
  const footage = fit(clip("../../media/broll.mp4", { trim: [1, 5.5], id: "broll" }), "cover");

  const labels = column([
    text("Scenewright 0.2", { size: 56, weight: 700, id: "name" }),
    text("rendered on the GPU", { size: 30, color: "#c9d6ff", id: "role" }),
  ], { gap: 8, align: "left" });
  const b = boxOf(labels);
  const plate = rect({ size: [b.width + 64, b.height + 40], radius: 18, color: "#0b1020d9", id: "plate" });
  const card = place(group([plate, place(labels, [32, 20])], { id: "card", ...fadeUp(0.6) }), "bottom-left");
  const lower = vector([card], { id: "lower" });

  const logo = picture("../../media/logo.png", { id: "logo" });
  const p = pop(0.2);
  const logoLayer = inset(logo, {
    at: [1840, 60], anchor: "top-right", width: 160, scale: p.scale, opacity: p.opacity, id: "logo.inset",
  });

  return over(over(footage, lower, { id: "footage.lower" }), logoLayer, { id: "footage.final" });
}

// ---------------------------------------------------------------- scene 3: call to action

function ctaScene(): Tex {
  const bg = solid(rgb("#0b1020"), { id: "cta.bg" });
  const count = counter(0, 250, {
    start: 0.2, duration: 1.8, size: 220, weight: 800, color: "#ffffff",
    format: (v) => String(Math.round(v)), id: "count",
  });
  const caption = text("teams onboard", { size: 44, color: "#c9d6ff", id: "caption", ...fadeIn(0.4) });
  const btn = group([
    rect({ size: [420, 110], radius: 55, color: "#8ab4ff", id: "btn.shape", ...fadeUp(1.2) }),
    text("Start free", { size: 48, weight: 700, color: "#0b1020", at: [210, 55], anchor: "center", id: "btn.label", ...fadeIn(1.2) }),
  ], { id: "btn" });

  const block = place(column([count, caption, btn], { gap: 36, align: "center", id: "cta.block" }), "center");
  const bx = childBoxes(block)[2];
  const under = line(
    [bx.x, bx.y + bx.height + 48],
    [bx.x + bx.width, bx.y + bx.height + 48],
    { color: "#8ab4ff", width: 4, draw: key([2.0, 0], [3.0, 1, "outCubic"]), id: "underline" },
  );
  return over(bg, vector([block, under], { id: "cta.layer" }), { id: "cta" });
}

// ---------------------------------------------------------------- sequence

const scenes: SceneSpec[] = [
  { duration: 3.5, build: titleScene },
  { duration: 4.5, build: footageScene, transition: "slide-left" },
  { duration: 4.5, build: ctaScene, transition: { type: "fade", duration: 0.5 } },
];
const total = sequenceTimes(scenes).duration;

export default video({ size: [1920, 1080], fps: 30, duration: total }, () => {
  // Music sits at 0.7 and drops to 0.22 while the footage scene (3.0 s to 7.0 s) plays.
  audio("../../media/music.m4a", {
    volume: key([0, 0.7], [2.9, 0.7], [3.3, 0.22, "inOutCubic"], [6.7, 0.22], [7.2, 0.7, "inOutCubic"]),
    fadeOut: 1,
    duration: total,
    label: "music",
  });
  const pictureTex = sequence(scenes, { id: "scenes" });
  return fade(pictureTex, key([total - 0.5, 0], [total, 1]), { id: "final" });
});

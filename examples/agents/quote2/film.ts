// "Kinetic quote" — portrait 1080x1920, 30 fps, ~10 s.
import { audio, column, fadeIn, fadeUp, image, key, line, over, place, rgb, sequence, sequenceTimes, text, vector, video, wgsl, words, type SceneSpec } from "scenewright/std";

const INK = "#ffffff";
const ACCENT = "#ffb86b";
const MUTED = "#8c96aa";

// One line of words, one word at a time. The last word takes the accent color.
function kinetic(str: string, o: { size: number; start: number; gap: number; maxWidth?: number }) {
  const last = str.split(" ").length - 1;
  return words(str, {
    size: o.size, weight: 800, align: "center", lineHeight: 1.05, maxWidth: o.maxWidth, color: INK,
    each: (i) => ({ ...fadeUp(o.start + i * o.gap), ...(i === last ? { color: ACCENT } : {}) }),
  });
}

const beat = (str: string) => () =>
  vector([place(kinetic(str, { size: 170, start: 0.2, gap: 0.25, maxWidth: 940 }), "center")]);

const outro = () => {
  const lines = ["Make it work.", "Make it right.", "Make it fast."].map((s, k) =>
    kinetic(s, { size: 110, start: 0.2 + k * 0.3, gap: 0.12 }),
  );
  const attribution = text("— Kent Beck", { size: 48, color: MUTED, ...fadeIn(1.3) });
  return vector([place(column([...lines, attribution], { gap: 28 }), "center")]);
};

const scenes: SceneSpec[] = [
  { duration: 3, build: beat("Make it work.") },
  { duration: 3, build: beat("Make it right."), transition: "slide-up" },
  { duration: 3, build: beat("Make it fast."), transition: "fade" },
  { duration: 2.5, build: outro, transition: "wipe-left" },
];

const total = sequenceTimes(scenes).duration;

export default video({ size: [1080, 1920], fps: 30, duration: total }, () => {
  audio("../../media/music.m4a", { volume: 0.5, duration: total, fadeIn: 1.5, fadeOut: 2 });

  // Slowly shifting two-color gradient, behind everything.
  const bg = image(
    wgsl`
struct Params { a: vec3f, b: vec3f, speed: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let s = 0.5 + 0.5 * sin(TAU * p.speed * t);
    let m = clamp(uv.y * 0.8 + uv.x * 0.2 + 0.3 * s - 0.15, 0.0, 1.0);
    return vec4f(mix(p.a, p.b, m), 1.0);
}`,
    { id: "bg", params: { a: rgb("#0b1020"), b: rgb("#3d1a5c"), speed: 0.05 } },
  );

  // Thin progress line across the whole duration, on top of every scene.
  const progress = vector([
    line([0, 1890], [1080, 1890], { color: ACCENT, width: 6, draw: key([0, 0], [total, 1]) }),
  ], { id: "progress" });

  return over(over(bg, sequence(scenes), { id: "stage" }), progress, { id: "final" });
});

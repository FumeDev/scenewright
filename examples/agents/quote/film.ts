// "Kinetic quote" - portrait 1080x1920, 30 fps, ~10 s.
import { audio, image, key, rect, rgb, text, vector, video, wgsl, type Tex } from "scenewright";
import { column, fadeIn, fadeUp, over, place, sequence, sequenceTimes, words, type SceneSpec } from "scenewright/std";

const W = 1080, H = 1920;
const ACCENT = "#7cf2c8";
const WHITE = "#ffffff";
const MUTED = "#b9c3dc";

// Beat scenes: each line enters word by word, the last word in the accent color.
const beat = (line: string, n: number) => (): Tex =>
  vector([
    place(
      words(line, {
        size: 250, weight: 800, align: "center", maxWidth: 940,
        // Start after the incoming transition (<= 0.5 s) has finished, so the old scene's words are gone.
        each: (i) => ({ ...fadeUp(0.55 + i * 0.25), color: i === 2 ? ACCENT : WHITE }),
      }),
      "center",
    ),
  ], { id: `beat${n}` });

const beats: SceneSpec[] = [
  { duration: 2.7, build: beat("Make it work.", 1) },
  { duration: 2.7, build: beat("Make it right.", 2), transition: "slide-left" },
  { duration: 2.7, build: beat("Make it fast.", 3), transition: { type: "fade", duration: 0.4 } },
];

// Final scene: the three lines stacked, smaller, with the attribution underneath.
const finalScene = (): Tex => {
  const lines = ["Make it work.", "Make it right.", "Make it fast."].map((line, n) =>
    words(line, {
      size: 120, weight: 800, align: "center",
      // Starts after the zoom transition (0.6 s) has finished.
      each: (i) => ({ ...fadeIn(0.7 + n * 0.3 + i * 0.08, 0.5), color: i === 2 ? ACCENT : WHITE }),
    }),
  );
  const attribution = text("— Kent Beck", { size: 52, weight: 400, color: MUTED, ...fadeIn(1.4, 0.6) });
  return vector([place(column([...lines, attribution], { gap: 34, align: "center" }), "center")], { id: "endcard" });
};

const scenes: SceneSpec[] = [
  ...beats,
  { duration: 3.2, build: finalScene, transition: { type: "zoom", duration: 0.6 } },
];
const T = sequenceTimes(scenes).duration;

export default video({ size: [W, H], fps: 30, duration: T }, () => {
  // Slowly shifting two-colour gradient behind everything (image kernel, linear light).
  const bg = image(
    wgsl`
struct Params { a: vec3f, b: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let w = 0.5 + 0.5 * sin(6.2831853 * (uv.y * 0.6 + uv.x * 0.3) + t * 0.25);
    return vec4f(mix(p.a, p.b, w), 1.0);
}`,
    { id: "bg", params: { a: rgb("#0e1a3d"), b: rgb("#5b1f6e") } },
  );

  const scenesPic = sequence(scenes, { id: "scenes" });

  // Thin progress line along the bottom, drawn left to right over the whole video.
  const progress = vector([
    place(rect({ size: [W - 108, 8], radius: 4, color: WHITE, opacity: 0.18 }), "bottom-left"),
    place(rect({ size: [W - 108, 8], radius: 4, color: ACCENT, scale: key([0, [0, 1]], [T, [1, 1]]) }), "bottom-left"),
  ], { id: "progress" });

  audio("../../media/music.m4a", { trim: [0, T], volume: 0.5, fadeIn: 1.2, fadeOut: 1.5, label: "music" });

  return over(over(bg, scenesPic, { id: "withBg" }), progress, { id: "final" });
});

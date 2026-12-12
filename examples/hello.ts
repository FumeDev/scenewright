// A whole video as one TypeScript file.
// The script runs once and returns a graph; the engine evaluates that graph natively per frame.
import { video, load, image, text, key, measure, vector, type Signal, type VectorItem } from "scenewright";
import { over, tonemap } from "scenewright/std";

const DURATION = 6;

// "Easy mode" is ordinary library code, not engine magic: a model can read it, change it, or
// write its own. This is an entrance preset in six lines.
function fadeUp(start: number, distance = 40, duration = 0.7): { opacity: Signal; offset: Signal } {
  return {
    opacity: key([start, 0], [start + duration, 1, "outCubic"]),
    offset: key([start, [0, distance]], [start + duration, [0, 0], "outCubic"]),
  };
}

// Layout with real measurements: a row of words, each entering a beat after the last.
function staggeredWords(words: string[], at: [number, number], size: number, firstStart: number): VectorItem[] {
  const style = { size, weight: 750 };
  const space = measure(" ", style).width;
  let x = at[0];
  return words.map((word, i) => {
    const layer = text(word, { ...style, at: [x, at[1]], ...fadeUp(firstStart + i * 0.18) });
    x += measure(word, style).width + space;
    return layer;
  });
}

export default video({ size: [1920, 1080], fps: 30, duration: DURATION }, () => {
  // Uncapped mode: the whole 3D scene is a user-written GPU kernel; its parameters are signals.
  const scene = image(load("./kernels/orbs.wgsl"), { params: {
    sun_angle: key([0, 0.6], [DURATION, 1.5]),
    bounce: key([0, 0.5], [3, 1.3, "inOutCubic"], [DURATION, 0.7, "inOutCubic"]),
    fog: 0.0025,
    tint: key([0, [0.95, 0.45, 0.25]], [DURATION, [0.35, 0.6, 0.95], "inOutCubic"]),
  } });
  return over(tonemap(scene), vector([
    ...staggeredWords(["Written", "in", "TypeScript."], [96, 860], 96, 0.4),
    text("script → graph → GPU → MP4", { size: 34, weight: 500, at: [98, 980], ...fadeUp(1.4, 20) }),
  ]));
});

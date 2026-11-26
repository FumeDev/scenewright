import { audio, buffer, clip, draw, image, key, load, rgb, text, vector, video } from "scenewright";
import { bloom, fade, fadeUp, fit, over, place, shadow, tonemap, add } from "scenewright/std";

const DURATION = 10;
const IRIS_START = 5.0;
const IRIS_END = 6.6;

// Target points: a ring (110 pts) with a triangle inside (3 sides x 30 pts), as two closed polylines.
function figure(): number[][] {
  const pts: number[][] = [];
  const cx = 960, cy = 540;
  const R = 330, ringN = 110;
  for (let i = 0; i <= ringN; i++) {
    const a = (i / ringN) * Math.PI * 2 - Math.PI / 2;
    pts.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R, 0, i < ringN ? 1 : 0]);
  }
  const r = 200, side = 30;
  const v = [0, 1, 2].map((k) => {
    const a = (k / 3) * Math.PI * 2 - Math.PI / 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
  for (let s = 0; s < 3; s++) {
    for (let i = 0; i < side; i++) {
      const f = i / side;
      const a = v[s], b = v[(s + 1) % 3];
      pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 0, 1]);
    }
  }
  pts.push([v[0][0], v[0][1], 0, 0]);
  for (const p of pts) p[2] = Math.random() * 0.5; // arrival delay
  return pts;
}

export default video({ size: [1920, 1080], fps: 30, duration: DURATION }, () => {
  const data = figure();
  const pts = buffer(data.length, { id: "pts", data });

  const dotsK = load("./dots.wgsl");
  const linesK = load("./lines.wgsl");
  const sky = [0.004, 0.006, 0.02, 1] as [number, number, number, number];

  const dots = draw(dotsK, { id: "dots", instances: data.length, blend: "add", clear: sky, bind: { pts } });
  const lines = draw(linesK, {
    id: "lines", instances: data.length, blend: "add", bind: { pts },
    params: { prog: key([3.0, 0], [4.5, 1, "inOutQuad"]) },
  });
  const lit = add(dots, lines, { id: "lit" });
  const glow = bloom(lit, { threshold: 0.8, radius: 40, strength: 0.7, id: "glow" });
  const part1 = tonemap(glow, { exposure: 1.1, id: "part1" });

  const footage = fit(clip("../../media/broll.mp4", {
    start: IRIS_START, trim: [0, DURATION - IRIS_START],
    volume: key([IRIS_START, 0], [IRIS_START + 1, 0.9], [DURATION - 1.2, 0.9], [DURATION - 0.1, 0]),
  }), "cover", { id: "footage" });

  const iris = image(load("./iris.wgsl"), {
    id: "iris", bind: { a: part1, b: footage },
    params: { progress: key([IRIS_START, 0], [IRIS_END, 1, "inOutCubic"]), glow: rgb("#8fb8ff") },
  });

  const title = vector([
    place(text("Written as code", { size: 110, weight: 800, letterSpacing: 2, ...fadeUp(6.8) }), "bottom", { margin: 90 }),
  ], { id: "title" });
  const withTitle = over(iris, shadow(title, { radius: 22, opacity: 0.85 }), { id: "withTitle" });

  audio("../../media/music.m4a", { volume: 0.7, fadeIn: 0.5, fadeOut: 1.5, duration: DURATION });

  return fade(withTitle, key([DURATION - 1.0, 0], [DURATION, 1, "inOutCubic"]), { id: "final" });
});

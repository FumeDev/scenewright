// A 3D bar chart: bars grow from the floor (growUp) and each value label rides on
// top of its bar (follow), while the camera drifts.
import { box, counter, fadeIn, fadeUp, growUp, key, orbit, over, place, rgb, shadow, solid, stage, text, vector, video } from "scenewright/std";

const DATA = [
  { name: "Q1", value: 42, color: "#5b8cff" },
  { name: "Q2", value: 58, color: "#5b8cff" },
  { name: "Q3", value: 71, color: "#5b8cff" },
  { name: "Q4", value: 96, color: "#ffb347" },
];

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const bars = DATA.map((d, i) => {
    const start = 0.5 + i * 0.35;
    return box({
      id: `bar-${d.name}`, size: [0.7, d.value / 40, 0.7], radius: 0.03, on: [(i - 1.5) * 1.1, 0],
      color: d.color, material: "plastic", ...growUp(start),
    });
  });

  const chart = stage(bars, {
    id: "chart", lighting: "soft", ground: { color: "#20242e" },
    camera: orbit({ target: bars, azimuth: key([0, -24], [6, 12, "inOutSine"]), elevation: 16, fill: 0.5 }),
  });

  const labels = vector([
    ...DATA.map((d, i) => counter(0, d.value, {
      id: `value-${d.name}`, start: 0.5 + i * 0.35, duration: 0.9, size: 44, weight: 700,
      follow: { stage: chart, object: bars[i], at: "top" }, anchor: "bottom", offset: [0, -14],
    })),
    ...DATA.map((d, i) => text(d.name, {
      id: `name-${d.name}`, size: 34, weight: 600, color: "#aab3c5",
      follow: { stage: chart, object: bars[i], at: "bottom" }, anchor: "top", offset: [0, 18], ...fadeIn(0.3 + i * 0.1),
    })),
    place(text("Revenue by quarter", { size: 72, weight: 800, ...fadeUp(0.2) }), "top-left"),
  ], { id: "labels" });

  return over(over(solid(rgb("#12151c")), chart), shadow(labels), { id: "final" });
});

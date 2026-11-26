import { audio, clip, key, ellipse, line, path, rect, text, vector, video, rgb } from "scenewright";
import type { VectorItem } from "scenewright";
import {
  arrow, counter, fadeUp, fadeIn, inset, over, place, row, sequence, sequenceTimes, solid,
  type SceneSpec,
} from "scenewright/std";

const W = 1920, H = 1080;
const BG = "#0f1624";

const data = [
  { label: "Browser capture", fps: 15 },
  { label: "Final encode", fps: 188 },
  { label: "Draft encode", fps: 407 },
  { label: "GPU render", fps: 1347 },
];
const colors = ["#e5677d", "#f2b84b", "#4fc3a1", "#5aa9ff"];

function chartScene() {
  const baseY = 880, maxH = 520, barW = 220, gap = 100;
  const maxV = Math.max(...data.map((d) => d.fps));
  const totalW = data.length * barW + (data.length - 1) * gap;
  const x0 = (W - totalW) / 2;
  const heights = data.map((d) => maxH * Math.sqrt(d.fps / maxV)); // sqrt scale
  const cx = data.map((_, i) => x0 + i * (barW + gap) + barW / 2);
  const growStart = data.map((_, i) => 1.0 + i * 0.7);
  const growDur = 1.1;
  const arrowStart = 4.6;

  const items: VectorItem[] = [];
  items.push(place(text("Frames per second at 1080p", { size: 72, weight: 800, ...fadeUp(0.1) }), "top", { margin: 40 }));
  items.push(line([x0 - 40, baseY], [x0 + totalW + 40, baseY], { id: "axis", color: "#8794ad", width: 4, draw: key([0.3, 0, "linear"], [1.0, 1, "outCubic"]) }));

  data.forEach((d, i) => {
    const t0 = growStart[i];
    items.push(rect({
      id: `bar-${i}`, size: [barW, heights[i]], radius: 10, color: colors[i],
      at: [cx[i], baseY - 2], anchor: "bottom",
      scale: key([t0, [1, 0], "linear"], [t0 + growDur, [1, 1], "outCubic"]),
    }));
    items.push(counter(0, d.fps, {
      id: `val-${i}`, start: t0, duration: growDur, ease: "outCubic", size: 54, weight: 700,
      format: (v) => Math.round(v).toLocaleString("en-US"),
      at: [cx[i], baseY - 20], anchor: "bottom", opacity: key([t0 - 0.01, 0], [t0, 1]),
      offset: key([t0, [0, 0], "linear"], [t0 + growDur, [0, -heights[i]], "outCubic"]),
    }));
    items.push(text(d.label, { id: `lab-${i}`, size: 34, weight: 600, color: "#dbe3f3", at: [cx[i], baseY + 22], anchor: "top", ...fadeIn(t0, 0.5) }));
  });

  items.push(text("Bar height uses a square-root scale (values span 15 to 1,347)", {
    id: "axis-note", size: 28, color: "#a3aec4", at: [W / 2, baseY + 90], anchor: "top", ...fadeIn(0.6),
  }));

    // Curved arrow from the Browser bar's value toward the GPU bar (straight arrow() clipped the "188" label).
  const p0: [number, number] = [cx[0] + 20, baseY - heights[0] - 90];
  const p2: [number, number] = [cx[3] - barW / 2 - 40, baseY - heights[3] + 10];
  const c1: [number, number] = [cx[1], p2[1] - 50];
  const head = 30;
  const d = `M ${p0[0]} ${p0[1]} Q ${c1[0]} ${c1[1]} ${p2[0]} ${p2[1]} M ${p2[0] - head} ${p2[1] - head * 0.7} L ${p2[0]} ${p2[1]} L ${p2[0] - head} ${p2[1] + head * 0.7}`;
  items.push(path(d, { id: "speed-arrow", fill: false, stroke: { color: "#ffffff", width: 7 }, draw: key([arrowStart, 0], [arrowStart + 1.0, 1, "inOutCubic"]) }));
  items.push(text("90× faster", {
    id: "callout", size: 76, weight: 800, color: "#ffe08a",
    at: [880, 365], anchor: "bottom", ...fadeUp(arrowStart + 0.6, { distance: 20 }),
  }));

  return over(solid(rgb(BG)), vector(items, { id: "chart" }), { id: "chart-scene" });
}

function guaranteesScene() {
  const c = clip("../../media/counter.mp4", { id: "demo", muted: true });
  const panel = inset(c, { id: "pip", at: [110, 560], anchor: "left", width: 840, radius: 36, opacity: key([0.2, 0, "linear"], [0.8, 1, "outCubic"]) });
  const lines = ["Frame-accurate clips", "Any frame, any order", "Same pixels every time"];
  const dotColors = ["#e5677d", "#f2b84b", "#4fc3a1"];
  const bullets = lines.map((s, i) =>
    row([
      ellipse({ size: [26, 26], color: dotColors[i] }),
      text(s, { size: 54, weight: 600 }),
    ], { gap: 28, align: "center", id: `bullet-${i}`, ...fadeUp(0.9 + i * 0.9) }),
  );
  const items: VectorItem[] = [
    place(text("What the engine guarantees", { size: 76, weight: 800, ...fadeUp(0.1) }), "top", { margin: 40 }),
    ...bullets.map((b, i) => place(b, [1010, 440 + i * 140], { anchor: "left" })),
  ];
  return over(over(solid(rgb(BG)), panel, { id: "pip-layer" }), vector(items, { id: "guarantees" }), { id: "guarantees-scene" });
}

const scenes: SceneSpec[] = [
  { duration: 7, build: chartScene },
  { duration: 5.5, build: guaranteesScene, transition: { type: "wipe-right", duration: 0.5 } },
];
const total = sequenceTimes(scenes).duration;

export default video({ size: [W, H], fps: 30, duration: total }, () => {
  audio("../../media/music.m4a", { volume: 0.7, duration: total, fadeOut: 1.5, label: "music" });
  return sequence(scenes, { id: "final" });
});

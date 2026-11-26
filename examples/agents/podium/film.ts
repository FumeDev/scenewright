import { box, card, column, cone, counter, fadeIn, fadeUp, key, onTopOf, orbit, over, place, rgb, solid, sphere, stage, text, vector, video } from "scenewright/std";

const GROW = 1.0;   // seconds for a block to rise out of the floor
const DROP = 0.9;   // seconds for a trophy to fall and bounce onto its block

const SLOTS = [
  { id: "third",  name: "Grace", score: 903, x: 2.5,  h: 1.0, block: "#b87333", medal: "#cd7f32", start: 0.4 },
  { id: "second", name: "Linus", score: 941, x: -2.5, h: 1.6, block: "#c0c7cf", medal: "#e4e9ef", start: 1.6 },
  { id: "first",  name: "Ada",   score: 982, x: 0,    h: 2.3, block: "#e0a800", medal: "#ffd23f", start: 2.8 },
];

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const blocks = SLOTS.map((s) => box({
    id: s.id,
    size: [1.0, s.h, 1.0],
    radius: 0.04,
    color: s.block,
    material: "glossy",
    pivot: "base",
    on: [s.x, 0],
    scale: key([0, [1, 0.001, 1]], [s.start, [1, 0.001, 1]], [s.start + GROW, [1, 1, 1], "outCubic"]),
  }));

  // A trophy: a cone pedestal with a ball on top. Each piece holds tiny until the drop, then falls 3 m and bounces.
  const trophies = SLOTS.map((s, i) => {
    const at = s.start + GROW;
    const fall = key([0, [0, 3, 0]], [at, [0, 3, 0]], [at + DROP, [0, 0, 0], "outBounce"]);
    const shrink = key([0, 0.001], [at, 0.001], [at + 0.08, 1]);
    const pedestal = onTopOf(blocks[i], cone({ id: `${s.id}.tcone`, radius: 0.42, height: 0.85, color: s.medal, material: "metal", metallic: 1, roughness: 0.25, offset: fall, scale: shrink }));
    const ball = onTopOf(pedestal, sphere({ id: `${s.id}.tball`, radius: 0.3, color: s.medal, material: "metal", metallic: 1, roughness: 0.2, offset: fall, scale: shrink }));
    return [pedestal, ball];
  });

  const all = [...blocks, ...trophies.flat()];
  const shot = stage(all, {
    id: "shot",
    ground: { color: "#1f6a8a" },
    camera: orbit({ target: [0, 1.0, 0], azimuth: key([0, -28], [8, 28, "inOutSine"]), elevation: 14, distance: 13.5 }),
  });

  // Each label is a dark plate that follows its block; the score counts up inside it.
  const labels = SLOTS.map((s, i) => card(column([
    text(s.name, { size: 52, weight: 800, color: "#ffffff" }),
    counter(0, s.score, {
      start: s.start + GROW, duration: 1.5, size: 64, weight: 700, color: "#ffd23f",
      format: (v) => Math.round(v).toString(),
    }),
  ], { gap: 4, align: "center" }), {
    id: `${s.id}.label`, color: "#0b0f1af0", radius: 18, padding: [16, 34], ...fadeIn(s.start + GROW),
    follow: { stage: shot, object: blocks[i], at: "bottom" }, anchor: "top", offset: [0, 14],
  }));

  const titles = vector([
    place(text("Winter Code Cup — Final standings", { size: 72, weight: 800, color: "#ffffff", ...fadeUp(0.1) }), "top"),
    ...labels,
  ], { id: "titles" });

  return over(over(solid(rgb("#0b0f1a")), shot), titles, { id: "final" });
});

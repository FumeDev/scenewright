import {
  beside, box, card, column, counter, cone, cylinder, group3d, key, onTopOf, orbit, over, place, rgb, solid,
  sphere, stage, text, vector, video, fadeUp,
} from "scenewright/std";

// Podium geometry (meters). 1st is the tallest and sits in the middle.
const BLOCKS = [
  { id: "second", name: "Linus", score: 941, x: -2.1, h: 1.5, grow: 1.6, color: "#aeb6c2", trophy: "silver" },
  { id: "first",  name: "Ada",   score: 982, x: 0,    h: 2.0, grow: 2.8, color: "#2b4f8a", trophy: "gold" },
  { id: "third",  name: "Grace", score: 903, x: 2.1,  h: 1.0, grow: 0.4, color: "#a0643a", trophy: "bronze" },
];
const TROPHY_COLORS: Record<string, string> = { gold: "#e8b84a", silver: "#d9dee6", bronze: "#c7803f" };
const GROW = 1.0;     // seconds a block takes to rise out of the floor
const DROP = 0.7;     // seconds a trophy takes to fall and bounce onto its block

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const objects: any[] = [];
  const blocks: Record<string, any> = {};
  const labels: any[] = [];

  for (const b of BLOCKS) {
    const block = box({
      id: b.id,
      size: [1.3, b.h, 1.3],
      radius: 0.05,
      color: b.color,
      material: "glossy",
      on: [b.x, 0],
      pivot: "base",
      visible: key([0, 0], [b.grow, 1, "step"]),
      scale: key([b.grow, [1, 0.02, 1]], [b.grow + GROW, [1, 1, 1], "outCubic"]),
    });
    blocks[b.id] = block;
    objects.push(block);
  }

  // Trophies: each is a base disc + stem + cup, welded into one group and dropped onto its block
  // after the block has finished growing.
  for (const b of BLOCKS) {
    const c = TROPHY_COLORS[b.trophy];
    const baseDisc = cylinder({ radius: 0.24, height: 0.08, color: c, material: "metal" });
    const stem = onTopOf(baseDisc, cone({ radius: 0.12, height: 0.42, color: c, material: "metal" }));
    const cup = onTopOf(stem, sphere({ radius: 0.2, color: c, material: "metal" }));
    const landAt = b.grow + GROW;
    const trophy = onTopOf(blocks[b.id], group3d([baseDisc, stem, cup], {
      id: `trophy-${b.id}`,
      visible: key([0, 0], [landAt, 1, "step"]),
      offset: key([landAt, [0, 3, 0]], [landAt + DROP, [0, 0, 0], "outBounce"]),
    }));
    objects.push(trophy);
  }

  const shot = stage(objects, {
    id: "shot",
    ground: { color: rgb("#1f7a86") },
    camera: orbit({
      target: [blocks.first, blocks.second, blocks.third],
      azimuth: key([0, -28], [8, 28, "inOutSine"]),
      elevation: 16,
      fill: 0.5,
    }),
  });

  // Name and score labels follow their block, so they stay attached while the camera moves.
  for (const b of BLOCKS) {
    const landAt = b.grow + GROW;
    labels.push(card(
      column([
        text(b.name, { size: 46, weight: 800, color: "#ffffff" }),
        counter(0, b.score, {
          start: landAt, duration: 1.4, size: 38, weight: 700, color: "#ffe39a",
          format: (v) => String(Math.round(v)),
          id: `score-${b.id}`,
        }),
      ], { gap: 4, align: "center" }),
      { color: "#0b1020e0", padding: [18, 30], radius: 18,
        follow: { stage: shot, object: blocks[b.id], at: "bottom" }, anchor: "top", offset: [0, 18],
        id: `label-${b.id}` },
    ));
  }

  const title = place(text("Winter Code Cup — Final standings", {
    size: 72, weight: 800, color: "#ffffff", align: "center",
  }), "top");

  const layer = vector([title, ...labels], { id: "titles" });
  return over(over(solid(rgb("#0a0e1c")), shot), layer, { id: "final" });
});

import { box, card, key, onTopOf, orbit, over, place, rgb, shadow, solid, stage, text, vector, video } from "scenewright/std";
import armchair from "./elements/armchair.ts";
import floorlamp from "./elements/floorlamp.ts";
import sidetable from "./elements/sidetable.ts";
import mug from "./elements/mug.ts";
import book from "./elements/book.ts";
import plant from "./elements/plant.ts";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const backWall = box({ id: "back-wall", size: [4.8, 2.6, 0.05], position: [0.6, 1.3, -1.275], color: "#d9cbb4", material: "matte", castShadow: false, lint: false });
  const leftWall = box({ id: "left-wall", size: [0.05, 2.6, 2.3], position: [-1.825, 1.3, -0.125], color: "#cfc0a8", material: "matte", castShadow: false, lint: false });

  const chair = armchair({ id: "chair", on: [-0.7, -0.55], rotate: [0, 25, 0] });
  const table = sidetable({ id: "table", on: [0.3, -0.75] });
  const lamp = floorlamp({ id: "lamp", on: [0.95, -0.95] });
  const pot = plant({ id: "plant", on: [-1.55, -1.0] });

  const b1 = onTopOf(table, book({ id: "book-1", lint: false, color: "#2f4f6f", rotate: [0, 8, 0] }), { at: [-0.07, 0] });
  const b2 = onTopOf(b1, book({ id: "book-2", lint: false, color: "#7a2e2e", rotate: [0, -6, 0] }));
  const b3 = onTopOf(b2, book({ id: "book-3", lint: false, color: "#3f6b3a", rotate: [0, 12, 0] }));
  const cup = onTopOf(table, mug({ id: "mug", lint: false, color: "#f2efe6" }), { at: [0.12, 0.02] });
  const floorBook = book({ id: "book-floor", color: "#b0813a", on: [0.05, -0.2], rotate: [0, -20, 0] });

  const shot = stage([backWall, leftWall, chair, table, lamp, pot, b1, b2, b3, cup, floorBook], {
    id: "shot",
    lighting: "soft",
    sun: { azimuth: 35, elevation: 40, intensity: 0.9 },
    ground: { color: "#7b6450" },
    camera: orbit({
      target: key([0, [-0.2, 0.7, -0.6]], [6, [0.1, 0.7, -0.6], "inOutSine"]),
      distance: 3.3,
      azimuth: key([0, -6], [6, 22, "inOutSine"]),
      elevation: 16,
    }),
  });

  const titles = vector([
    place(card(text("The Reading Corner", { size: 40, weight: 700, color: "#fff4e0" }), { color: "#2a211acc", padding: [28, 16] }), "top-left", { margin: 60 }),
  ], { id: "titles" });
  return over(over(solid(rgb("#2a211a")), shot), shadow(titles), { id: "final" });
});

// Two colored inks rise from the bottom of a 2D fluid, curl, meet above a disc and mix.
import { card, over, place, text, vector, video } from "scenewright/std";
import { smokeFluid } from "smoke";

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const ink = smokeFluid({
    id: "ink",
    size: [1920, 1080],
    sources: [
      { at: [0.38, 0.94], radius: 0.035, color: "#ff7a2b", drift: [38, 0] },
      { at: [0.62, 0.94], radius: 0.035, color: "#2bd4ff", drift: [-38, 0] },
    ],
    obstacle: { center: [0.5, 0.62], radius: 0.1 },
    buoyancy: 70,
    vorticity: 6,
    grid: [768, 432],
  });

  const titles = vector([
    place(card(text("Ink in still water", { size: 44, weight: 600, color: "#f5f3ee" }), {
      color: "#0b1020cc", padding: [36, 20], radius: 14,
    }), "top-left"),
  ], { id: "titles" });

  return over(ink, titles, { id: "final" });
});

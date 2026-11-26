import { over, solid, rgb, video } from "scenewright/std";
import { fluid2d, liquid } from "fluid";

// A small dam break: 40 x 60 = 2,400 particles in a 160 x 80 tank, drawn at 4 px per spacing.
export default video({ size: [800, 400], fps: 30, duration: 2.2 }, () => {
  const sim = fluid2d({ tank: { width: 160, height: 80 }, block: { x: 4, y: 20, width: 40, height: 60 }, gravity: 60, id: "water" });
  const water = liquid(sim, { at: [80, 40], scale: 3.0, id: "water-pic" });
  return over(solid(rgb("#0b1424")), water, { id: "final" });
});

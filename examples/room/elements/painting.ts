// An oil painting in a walnut frame. Built in its own space: resting on y = 0, centered, the
// canvas facing +z — hang it with `position`.
import { box, element } from "scenewright/std";
import { painting, wood } from "../materials.ts";

export default element({
  name: "painting",
  size: [0.9, 0.66, 0.04],
  about: "a framed oil painting of a coast at dusk, 90 × 66 cm; hang it with `position`",
}, () => {
  const frame = wood("#3e2717", 0), frameUp = wood("#3e2717", 1);
  const W = 0.9, H = 0.66, f = 0.05, d = 0.04;
  return [
    box({ size: [W - 2 * f + 0.002, H - 2 * f + 0.002, 0.012], position: [0, H / 2, -d / 2 + 0.006], color: "#888888", shader: painting([W - 2 * f, H - 2 * f]) }),
    box({ size: [W, f, d], position: [0, f / 2, 0], radius: 0.004, color: "#3e2717", shader: frame }),
    box({ size: [W, f, d], position: [0, H - f / 2, 0], radius: 0.004, color: "#3e2717", shader: frame }),
    box({ size: [f, H, d], position: [-W / 2 + f / 2, H / 2, 0], radius: 0.004, color: "#3e2717", shader: frameUp }),
    box({ size: [f, H, d], position: [W / 2 - f / 2, H / 2, 0], radius: 0.004, color: "#3e2717", shader: frameUp }),
  ];
});

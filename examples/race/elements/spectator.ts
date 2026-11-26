// A seated spectator, simple enough to copy ten thousand times: legs, a torso in a shirt, a
// head. Built in its own space: resting on y = 0, centered, facing +Z.
import { box, element, sphere } from "scenewright/std";

export default element({
  name: "spectator",
  size: [0.46, 0.92, 0.47],
  about: "a seated spectator; `shirt` sets the shirt color, `skin` the head",
}, (o: { shirt?: string; skin?: string }) => [
  box({ size: [0.36, 0.14, 0.42], position: [0, 0.07, 0.04], radius: 0.05, color: "#2b3140", material: "matte" }),
  box({ size: [0.46, 0.5, 0.28], position: [0, 0.39, -0.08], radius: 0.1, color: o.shirt ?? "#c44a3a", material: "matte" }),
  sphere({ radius: 0.14, position: [0, 0.78, -0.06], color: o.skin ?? "#c99a7a", material: "matte" }),
]);

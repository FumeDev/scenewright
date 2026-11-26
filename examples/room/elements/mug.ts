// A stoneware mug of coffee, handle toward +x. Built in its own space: resting on y = 0, centered.
import { element, lathe, torus, cylinder } from "scenewright/std";
import { stoneware } from "../materials.ts";

export default element({
  name: "mug",
  size: [0.115, 0.095, 0.082],
  about: "glazed stoneware mug with coffee in it, handle toward +x; `color` is the glaze",
}, (o: { color?: string }) => {
  const glaze = o.color ?? "#d9d2c3";
  const ceramic = stoneware(glaze);
  return [
    lathe({ profile: [[0, 0], [0.034, 0], [0.038, 0.004], [0.041, 0.02], [0.041, 0.095], [0.037, 0.095], [0.037, 0.008], [0, 0.008]], offset: [-0.016, 0, 0], color: glaze, shader: ceramic }),
    cylinder({ radius: 0.0368, height: 0.003, position: [-0.016, 0.078, 0], color: "#1c0f07", roughness: 0.05 }),
    torus({ radius: 0.022, tube: 0.006, position: [0.03, 0.05, 0], rotate: [90, 0, 0], color: glaze, shader: ceramic }),
  ];
});

// A coffee mug: hollow lathe body, rectangular C handle on +X, a disc of coffee just under the rim.
import { box, cylinder, element, lathe } from "scenewright/std";

export default element(
  {
    name: "mug",
    size: [0.11, 0.095, 0.08],
    about: "ceramic coffee mug, handle toward +x; `color` is the mug, `coffee` the liquid",
  },
  (o: { color?: string; coffee?: string }) => {
    const mugColor = o.color ?? "#f2efe6";
    const coffeeColor = o.coffee ?? "#3b2314";

    // Body: outer radius 0.04, wall 0.004, floor 0.006. Axis at x = -0.015 so the handle balances the bbox.
    const body = lathe({
      id: "mug-body",
      on: [-0.015, 0],
      color: mugColor,
      material: "glossy",
      profile: [
        [0, 0],
        [0.04, 0],
        [0.04, 0.095],
        [0.036, 0.095],
        [0.036, 0.006],
        [0, 0.006],
      ],
    });

    // Coffee disc, 2 cm below the rim, just inside the wall.
    const coffee = cylinder({
      id: "mug-coffee",
      radius: 0.034,
      height: 0.004,
      position: [-0.015, 0.073, 0],
      color: coffeeColor,
      material: "glossy",
    });

    // Handle: a rectangular C on the +X side. Its inner ends start at x = 0.023, inside the wall
    // (wall spans x 0.021 to 0.025), so it never pokes into the cavity. Outer edge at x = 0.055.
    const handleTop = box({
      id: "mug-handle-top",
      size: [0.032, 0.006, 0.008],
      position: [0.039, 0.071, 0],
      color: mugColor,
      material: "glossy",
    });
    const handleBottom = box({
      id: "mug-handle-bottom",
      size: [0.032, 0.006, 0.008],
      position: [0.039, 0.025, 0],
      color: mugColor,
      material: "glossy",
    });
    const handleSide = box({
      id: "mug-handle-side",
      size: [0.007, 0.052, 0.008],
      position: [0.0515, 0.048, 0],
      color: mugColor,
      material: "glossy",
    });

    return [body, coffee, handleTop, handleBottom, handleSide];
  },
);

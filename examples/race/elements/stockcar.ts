// A generic stock car (its ground clearance is the rig's `rideHeight`): a low wedge body, a glasshouse set back, a rear spoiler, a number on the
// doors and roof. Built in its own space: resting on y = 0, centered, nose toward +Z. No wheels:
// the race rig adds them (they turn and steer).
import { box, element } from "scenewright/std";

export default element({
  name: "stockcar",
  size: [1.95, 0.96, 4.9],
  about: "a generic stock-car body without wheels; `paint` and `stripe` set the livery colors",
}, (o: { paint?: string; stripe?: string }) => {
  const paint = o.paint ?? "#c8312b", stripe = o.stripe ?? "#f2f2ee";
  const shell = (size: [number, number, number], position: [number, number, number], color = paint, radius = 0.06) =>
    box({ size, position, radius, color, material: "glossy" });
  return [
    // Lower body: long and low, sitting just above the road (the wheels fill the arches).
    shell([1.95, 0.55, 4.9], [0, 0.275, 0]),
    // Hood and deck fall a little toward the nose and tail.
    shell([1.8, 0.12, 1.5], [0, 0.82 - 0.22, 1.55]),
    shell([1.8, 0.1, 1.0], [0, 0.82 - 0.22, -1.85]),
    // The glasshouse: dark glass, set back from center.
    box({ size: [1.5, 0.42, 1.9], position: [0, 0.97 - 0.22, -0.25], radius: 0.12, color: "#111418", material: "glossy" }),
    // A stripe over the roof, and the spoiler.
    shell([0.4, 0.03, 1.7], [0, 1.18 - 0.015 - 0.22, -0.25], stripe, 0.01),
    shell([1.8, 0.05, 0.22], [0, 1.0 - 0.22, -2.35], stripe, 0.02),
    shell([0.05, 0.18, 0.22], [0.8, 0.9 - 0.22, -2.35], paint, 0.01),
    shell([0.05, 0.18, 0.22], [-0.8, 0.9 - 0.22, -2.35], paint, 0.01),
    // Door panels in the stripe color, where a number would go.
    shell([0.02, 0.36, 1.1], [0.985, 0.5 - 0.22, 0.1], stripe, 0.01),
    shell([0.02, 0.36, 1.1], [-0.985, 0.5 - 0.22, 0.1], stripe, 0.01),
  ];
});

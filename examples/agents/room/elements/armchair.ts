// A cosy club armchair, built in its own space: resting on y = 0, centered on x = 0 and z = 0, front (seat opening) toward +Z.
import { box, element } from "scenewright/std";

export default element({
  name: "armchair",
  size: [0.85, 0.85, 0.85],
  about: "cosy club armchair, 0.85 m wide, deep and tall; `color` is the upholstery, `legs` the wood of the feet",
}, (o: { color?: string; legs?: string }) => {
  const fabric = o.color ?? "#8a4b3c";
  const wood = o.legs ?? "#4a3220";

  // Four short legs at the corners, 0.13 m tall (slightly overlapping the frame above them).
  const leg = (x: number, z: number) =>
    box({ size: [0.06, 0.13, 0.06], position: [x, 0.065, z], radius: 0.01, color: wood, material: "glossy" });

  return [
    leg(-0.385, -0.385), leg(0.385, -0.385), leg(-0.385, 0.385), leg(0.385, 0.385),

    // Seat base: sits between the arms, from y 0.12 to 0.32.
    box({ size: [0.60, 0.20, 0.65], position: [0, 0.22, 0.075], radius: 0.03, color: fabric, material: "matte" }),

    // Seat cushion on top: y 0.32 to 0.45 (seat top at 0.45 m).
    box({ size: [0.58, 0.13, 0.64], position: [0, 0.385, 0.08], radius: 0.05, color: fabric, material: "matte" }),

    // Backrest at the back (-Z), from y 0.12 up to 0.85 m, full width.
    box({ size: [0.85, 0.73, 0.18], position: [0, 0.485, -0.335], radius: 0.06, color: fabric, material: "matte" }),

    // Rounded armrests on the left and right, from y 0.12 up to 0.62, running the full depth.
    box({ size: [0.14, 0.50, 0.80], position: [-0.355, 0.37, 0], radius: 0.05, color: fabric, material: "matte" }),
    box({ size: [0.14, 0.50, 0.80], position: [0.355, 0.37, 0], radius: 0.05, color: fabric, material: "matte" }),
  ];
});

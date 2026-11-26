// A deep upholstered armchair in heavy linen, on turned oak feet, with a cushion and a loose pillow.
// Built in its own space: resting on y = 0, centered on x = z = 0, the seat opening toward +z.
import { box, element, lathe } from "scenewright/std";
import { upholstery, wood } from "../materials.ts";

export default element({
  name: "armchair",
  size: [0.86, 0.88, 0.86],
  about: "deep linen armchair on oak feet with a loose pillow; `fabric`, `pillow` and `feet` set the colors",
}, (o: { fabric?: string; pillow?: string; feet?: string }) => {
  const fabric = o.fabric ?? "#6f7c64";
  const cloth = upholstery(fabric);
  // Upholstery is stuffing under cloth: every pad swells (`soft`), firmest at the base.
  const pad = (size: [number, number, number], position: [number, number, number], radius: number, soft: number, rotate: [number, number, number] = [0, 0, 0]) =>
    box({ size, position, radius, soft, rotate, color: fabric, material: "matte", shader: cloth });
  const oak = wood(o.feet ?? "#8a5a33", 1);
  const foot = (x: number, z: number) => lathe({
    profile: [[0.018, 0], [0.024, 0.02], [0.028, 0.06], [0.03, 0.1], [0.033, 0.11], [0, 0.11]],
    offset: [x, 0, z], color: o.feet ?? "#8a5a33", shader: oak,
  });
  return [
    foot(-0.36, -0.36), foot(0.36, -0.36), foot(-0.36, 0.36), foot(0.36, 0.36),
    pad([0.86, 0.22, 0.86], [0, 0.21, 0], 0.06, 0.12),                       // the base
    pad([0.6, 0.15, 0.66], [0, 0.39, 0.075], 0.06, 0.4),                   // seat cushion
    pad([0.86, 0.6, 0.2], [0, 0.58, -0.33], 0.09, 0.3, [-6, 0, 0]),          // back, leaning a little
    pad([0.14, 0.32, 0.84], [-0.36, 0.45, 0], 0.068, 0.2),                   // arms
    pad([0.14, 0.32, 0.84], [0.36, 0.45, 0], 0.068, 0.2),
    box({ size: [0.42, 0.36, 0.13], position: [0.08, 0.58, -0.16], radius: 0.025, soft: 0.9, rotate: [-18, 14, 6], color: o.pillow ?? "#c9a66b", material: "matte", shader: upholstery(o.pillow ?? "#c9a66b") }),
  ];
});

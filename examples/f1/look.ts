// Close-ups for checking the car's details (not part of the film): one camera per second.
import { cameras, environment, lookFrom, stage, video } from "scenewright/std";
import f1car from "./elements/f1car.ts";
import { floor, look, studio } from "./studio.ts";

export default video({ size: [1600, 900], fps: 30, duration: 6 }, () => {
  const car = f1car({ id: "car", on: [0, 0] });
  const edit = cameras([
    [0, lookFrom([1.9, 0.55, 4.3], [0.35, 0.18, 2.6], 30)],    // front wing, front three-quarter
    [1, lookFrom([0, 0.32, 4.6], [0, 0.2, 2.6], 30)],          // front wing head-on, low
    [2, lookFrom([-2.2, 1.25, -4.3], [-0.1, 0.75, -2.5], 30)], // rear wing, rear three-quarter
    [3, lookFrom([5.6, 0.5, 0.2], [0, 0.45, 0.2], 34)],        // side
    [4, lookFrom([-4.6, 1.4, -4.6], [0, 0.45, -0.3], 30)],     // rear three-quarter, whole car
    [5, lookFrom([3.4, 1.1, 4.4], [0, 0.4, 0.3], 32)],         // front three-quarter, whole car
  ]);
  return look(stage([car, floor(-1)], {
    id: "studio", render: "pathtrace", samples: 512, bounces: 6,
    environment: environment(studio()),
    ground: false, backdrop: true, tonemap: false,
    camera: { ...edit, aperture: 8 },
  }));
});

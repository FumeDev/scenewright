// The car in a dark red studio, lit like a product shoot (see studio.ts: an overhead softbox edged
// by hard strips, red rim strips, a lacquered floor), seen through a camera's look. The three views of the reference, then a slow turn.
import { cameras, environment, lookFrom, stage, video } from "scenewright/std";
import { floor, look, studio } from "./studio.ts";
import f1car from "./elements/f1car.ts";

export default video({ size: [1920, 1080], fps: 30, duration: 10 }, () => {
  const car = f1car({ id: "car", on: [0, 0] });
  const orbitAt = (az0: number, az1: number, t0: number, t1: number, dist: number, height: number) => (t: number): [number, number, number] => {
    const a = ((az0 + ((az1 - az0) * (t - t0)) / (t1 - t0)) * Math.PI) / 180;
    return [Math.sin(a) * dist, height, Math.cos(a) * dist];
  };
  const edit = cameras([
    [0, lookFrom([0.01, 9.5, 0], [0, 0.3, 0], 38)],                       // from above, nose to the left
    [2, lookFrom([0, 0.55, 6.2], [0, 0.42, 0], 30)],                      // head-on, low
    [4, lookFrom([-4.6, 1.4, -4.6], [0, 0.45, -0.3], 30)],                // rear three-quarter
    [6, lookFrom(orbitAt(-140, 40, 6, 10, 6.6, 1.5), [0, 0.45, 0], 32)], // a slow turn
    // (Past the end of the film: a still of the front three-quarter, for `sw frame --at 10.5`.)
  ]);
  const shot = stage([car, floor(2)], {
    id: "studio", render: "pathtrace", samples: 512, bounces: 6,
    environment: environment(studio()),
    ground: false, backdrop: true, tonemap: false,
    camera: { ...edit, aperture: 8 },
  });
  return look(shot, 1.1);
});

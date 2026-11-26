// A test stage for the car: body at the rig's ride height on four wheels, path-traced at sunset,
// one camera angle per second (front three-quarter, side, rear three-quarter, wheel close-up,
// cockpit through the driver's window, nose close-up).
import { group3d, key, orbit, stage, video } from "scenewright/std";
import stockcar from "./stockcar.ts";
import { wheel } from "./wheel.ts";

const RIDE = 0.12, R = 0.34, TRACK = 1.62, BASE = 2.74;

export default video({ size: [1920, 1080], fps: 24, duration: 6 }, () => {
  const body = stockcar({ id: "car", position: [0, RIDE + 0.625, 0], dirt: 0.9 });
  const w = wheel();
  const wheels = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz], k) => ({
    ...w, options: { ...w.options, id: `car.wheel-${k}`, offset: [sx * TRACK / 2, R, sz * BASE / 2], rotate: [k * 40, sx > 0 ? 0 : 180, 0] },
  }));
  void group3d;
  const at = <T,>(vals: T[]) => key(...(vals.map((v, k) => [k, v, "step"]) as never[]));
  const shot = stage([body, ...wheels as never[]], {
    id: "shot", render: "pathtrace", samples: 64, lighting: "sunset",
    sun: { azimuth: 55, elevation: 22, intensity: 1.0 },
    ground: { color: "#3b3b3d", material: "matte" }, backdrop: true,
    camera: orbit({
      target: at<[number, number, number]>([[0, 0.7, 0.2], [0, 0.7, 0], [0, 0.75, -0.3], [0.81, 0.34, 1.37], [0.5, 0.95, -0.1], [0.3, 0.45, 2.3]]),
      distance: at([7.2, 7.5, 7.0, 1.6, 1.9, 2.0]),
      azimuth: at([35, 90, 145, 72, 82, 25]),
      elevation: at([10, 4, 12, 8, 10, 8]),
      fov: 35,
    }),
  });
  return shot;
});

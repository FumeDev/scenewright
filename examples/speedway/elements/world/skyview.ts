import { box, cameras, environment, lookFrom, stage, video } from "scenewright/std";
import { sky, sunLook } from "./world.ts";
export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const K = 1.0;
  const edit = cameras([
    [0, lookFrom([0, 1.8, 0], [-238.4, 74.4, 167.0])],
    [2, lookFrom([0, 1.8, 0], [163.7, 94.5, 233.7])],
    [4, lookFrom([0, 1.8, 0], [201.3, 173.9, -141.0])],
    [6, lookFrom([0, 1.8, 0], [-191.0, 43.6, -227.6])],
  ]);
  return stage([box({ id: "block", size: [1, 1, 1], position: [0, -5, 0], lint: false })], {
    id: "sv", render: "pathtrace", backdrop: true, ground: false, samples: 16,
    sun: sunLook(K), environment: environment(sky(), { intensity: K }), camera: { ...edit, fov: 40 },
  });
});

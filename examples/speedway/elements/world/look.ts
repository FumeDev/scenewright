import { cameras, environment, lookFrom, oval, stage, trackSurface, video } from "scenewright/std";
import { atmosphere, landscape, sky, sunLook } from "./world.ts";

const K = 1.0;
export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () => {
  const track = oval({ id: "speedway", straight: 260, radius: 90, width: 20, banking: 16 });
  const edit = cameras([
    [0, lookFrom([40, 1.8, -86], [-202.0, 53.9, 83.5])],
    [2, lookFrom([40, 1.8, -86], [211.1, 33.2, 158.4])],
    [4, lookFrom([40, 1.8, -86], [285.1, 22.7, -257.7])],
    [6, lookFrom([0, 200, -380], [0, 0, 60])],
  ]);
  return stage([trackSurface(track, { id: "track", color: "#222222" }), ...landscape({ intensity: K, track })], {
    id: "look", render: "pathtrace", backdrop: true, ground: false, shadows: true, samples: 64,
    sun: sunLook(K), environment: environment(sky(), { intensity: K }), fog: atmosphere(), camera: { ...edit, fov: 40 },
  });
});
// rev

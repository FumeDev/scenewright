// What the golden pictures show: the flag at rest, mid-gust and flying.
import { cylinder, key, orbit, over, rgb, solid, stage, video } from "scenewright/std";
import { banner } from "banner";

export default video({ size: [1280, 720], fps: 30, duration: 4 }, () => {
  const flag = banner({ id: "flag", wind: key([0, 2], [1, 11, "outCubic"]), color: "#1f6f8b" });
  const pole = cylinder({ id: "pole", radius: 0.035, height: 3.6, on: [-0.04, 0], material: "metal", color: "#b8bcc4" });
  const shot = stage([flag, pole], { lighting: "sunset", sun: { azimuth: -30, elevation: 38 }, camera: orbit({ target: [1.4, 2.2, 0], distance: 7.5, azimuth: 18, elevation: 6 }) });
  return over(solid(rgb("#dfe9f2")), shot);
});

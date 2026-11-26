// Golden test: a small drape at three moments, so the package keeps producing the same cloth.
import { drape } from "drape";
import { key, orbit, over, solid, sphere, stage, video, rgb } from "scenewright/std";

const BALL = { center: [0, 0.5, 0] as [number, number, number], radius: 0.5 };

export default video({ size: [1920, 1080], fps: 30, duration: 3.6 }, () => {
  const ball = sphere({ id: "ball", radius: BALL.radius, position: BALL.center, color: "#2a5d9f", material: "glossy" });
  const cloth = drape({ id: "cloth", ball: BALL, size: 1.6, height: 1.8, points: 48, color: "#c8102e" });
  const shot = stage([ball, cloth], {
    id: "shot",
    ground: { color: "#cfc8ba", roughness: 0.9 },
    camera: orbit({ target: [0, 0.55, 0], distance: 3.0, azimuth: key([0, 20], [3.6, 60]), elevation: 22 }),
  });
  return over(solid(rgb("#1c2230")), shot, { id: "final" });
});

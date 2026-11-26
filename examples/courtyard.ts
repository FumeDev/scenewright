// 3D objects placed in a Gaussian splat capture: lit by it, reflecting it, hidden behind what is
// in front of them, shadowing its floor.
//
// The capture here is generated (no download needed):
//   .venv-ref/bin/python tools/splats/courtyard.py examples/splats/courtyard.ply
// A real capture from a 3D Gaussian Splatting trainer loads the same way.
import { beside, box, inSplats, key, loadSplats, orbit, sphere, torus, video } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 24, duration: 6 }, () => {
  // Trainers write Y-down scenes: half a turn about X stands it up.
  const yard = loadSplats("./splats/courtyard.ply", { rotate: [180, 0, 0] });

  const ball = sphere({ id: "ball", radius: 0.55, material: "chrome", on: [0, 0] });
  const block = beside(ball, box({ id: "block", size: [0.7, 0.9, 0.7], radius: 0.05, color: "#f4f1ea", material: "matte" }), "left", { gap: 0.35 });
  const ring = beside(ball, torus({ id: "ring", radius: 0.38, tube: 0.13, color: "#d8a520", material: "metal", roughness: 0.25 }), "right", { gap: 0.3 });

  const camera = orbit({ target: [0, 0.75, 0], distance: 6.2, azimuth: key([0, -47], [6, 20, "inOutSine"]), elevation: key([0, 9], [6, 13]), fov: 42 });
  return inSplats(yard, [ball, block, ring], { camera, render: "pathtrace", samples: 96 });
});

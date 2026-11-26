// The 3D example from GUIDE.md, kept here so it is checked.
import { beside, box, cylinder, key, onTopOf, orbit, over, place, rgb, solid, sphere, stage, text, vector, video } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const plinth  = cylinder({ id: "plinth", radius: 1.2, height: 0.2, color: "#e9e4dc", material: "matte" });
  const product = onTopOf(plinth, box({ id: "product", size: [0.9, 1.5, 0.9], radius: 0.08, color: "#ff5a36", material: "glossy",
    rotate: key([0, [0, 0, 0]], [6, [0, 180, 0], "inOutSine"]) }));          // a turntable spin
  const ball    = beside(plinth, sphere({ id: "ball", radius: 0.3, material: "chrome" }), "right", { gap: 0.2 });

  const shot = stage([plinth, product, ball], {
    id: "shot",
    camera: orbit({ target: product, azimuth: key([0, 15], [6, 40]), elevation: 14, fill: 0.5 }),
  });
  const titles = vector([place(text("Model One", { size: 96, weight: 800 }), "bottom-left")], { id: "titles" });
  return over(over(solid(rgb("#1a2030")), shot), titles, { id: "final" });
});

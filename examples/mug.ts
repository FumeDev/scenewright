// An imported 3D model (examples/media/mug.glb, made by tools/make_glb.py) on a turntable.
// The file is in centimeters and has two materials; `height` normalizes its size and the
// stage draws each material as its own part.
import { beside, box, key, model, orbit, over, place, rgb, shadow, solid, sphere, stage, text, vector, video, fadeUp } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const mug = model("./media/mug.glb", { id: "mug", height: 0.5, rotate: key([0, [0, -60, 0]], [6, [0, 300, 0], "inOutSine"]) });
  const cube = beside(mug, box({ id: "sugar", size: 0.12, radius: 0.015, color: "#f4f1ea", material: "matte" }), "right", { gap: 0.12 });
  const pearl = beside(mug, sphere({ id: "pearl", radius: 0.07, material: "chrome" }), "front", { gap: 0.1 });

  const shot = stage([mug, cube, pearl], {
    id: "shot", ground: { color: "#d9d4cc" },
    camera: orbit({ target: mug, azimuth: 25, elevation: key([0, 12], [6, 26, "inOutSine"]), fill: 0.62 }),
  });
  const titles = vector([place(text("Imported from a .glb file", { size: 64, weight: 700, color: "#1b1d22", ...fadeUp(0.5) }), "bottom-left")], { id: "titles" });
  return over(over(solid(rgb("#cfc9bf")), shot), titles, { id: "final" });
});

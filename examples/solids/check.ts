// Solids: a blended, cut, closed shape; queries on it; its shape checks; a bake.
import { ball, bake, block, capsule, checkShape, environment, orbit, solidShape, stage, subtract, surface, union, video, wgsl } from "scenewright/std";

export default video({ size: [960, 540], fps: 30, duration: 1 }, () => {
  const s = subtract(union([block([0, 0.25, 0], [1.2, 0.3, 0.6], 0.05), ball([0.3, 0.45, 0], 0.25), capsule([-0.5, 0.4, 0], [-0.2, 0.75, 0], 0.06)], { blend: 0.08 }),
    [capsule([0.3, 0.45, -0.5], [0.3, 0.45, 0.5], 0.09)], { blend: 0.02 });
  const part = solidShape(s, { id: "part", cell: 0.006, color: "#8a8f99", material: "glossy" });
  checkShape(part);
  const top = surface(part).raycast([0, 2, 0], [0, -1, 0]);
  if (!top || Math.abs(top.point[1] - 0.4) > 0.01) throw new Error(`top at ${JSON.stringify(top)}`);
  const baked = bake(part);
  void baked;
  return stage([part], { render: "realtime", camera: orbit({ target: [0, 0.35, 0], distance: 2.6, azimuth: 30, elevation: 20 }), ground: true });
});

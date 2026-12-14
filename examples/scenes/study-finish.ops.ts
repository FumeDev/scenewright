// sw new metal.scene.json && sw do metal.scene.json -f examples/scenes/study-finish.ops.ts
import { add, program } from "scenewright/scene";
import { studyFinish } from "scenewright/studies";

export default program(
  { op: "world", ground: false, sun: { azimuth: -44, elevation: 44, intensity: 2, size: 12 } },
  add("plinth", { shape: { kind: "box", size: [2, 0.02, 2] }, position: [0, -0.01, 0],
    material: { color: "#282423", roughness: 0.5 } }),
  ...[0, 0.46, 0.7].map((patina, i) => add("metal" + i, {
    shape: { kind: "sphere", radius: 0.055 }, position: [(i - 1) * 0.126, 0.055, 0],
    material: { base: "metal", color: "#efb253", roughness: 0.24,
      shader: studyFinish({ scale: 0.029, patina, brushing: 0.8 }) },
  })),
  { op: "camera", name: "main", position: [0, 0.18, 0.62], lookAt: [0, 0.055, 0],
    focalLengthMm: 52, sensorMm: [36, 24] },
);

import { add, field, program, ref, type Operation, type Scalar } from "scenewright/scene";

// A row of balanced arms. One time field drives both the pose and a changing finish.
const count = 13;
const arms: Operation[] = [];
for (let i = 0; i < count; ++i) {
  const id = "arm" + i;
  const phase: Scalar = { sin: { add: [ref("phase"), i * 0.43] } };
  arms.push(
    // Each arm hangs from the axle.
    add(id, { check: false, position: [(i - 6) * 0.059, 0.23, 0], drivers: { rotation: [{ mul: [52, phase] }, 0, 0] } }),
    add(id + "/bar", { shape: { kind: "box", size: [0.009, 0.283, 0.008], radius: 0.002 }, material: "brush" }),
    ...[-1, 1].map((d, j) => add(id + "/weight" + j, { position: [0, d * 0.163, 0],
      shape: { kind: "sphere", radius: 0.025 }, material: j ? "finish" : "brush" })),
  );
}

export default program(
  field("phase", { mul: ["time", Math.PI] }),
  field("texture", { fbm: [{ mul: ["position", [290, 48, 290]] }, 5] }),
  { op: "material", name: "brush", color: "#e5ba84", metallic: 0.95,
    channels: { height: { mul: [0.000025, { noise: { mul: ["position", [2400, 180, 2400]] } }] },
      roughness: { mix: [0.2, 0.4, ref("texture")] } } },
  { op: "material", name: "finish", metallic: 0.68, coat: { weight: 0.7, roughness: 0.09 },
    channels: { color: { mix: [[0.025, 0.07, 0.09], [0.04, 0.32, 0.28],
      { add: [0.5, { mul: [0.44, { sin: ref("phase") }] }] }] }, roughness: 0.27 } },
  arms,
  // Press-fit parts deliberately intersect along the axle.
  add("axle", { shape: { kind: "cylinder", height: 0.832, radius: 0.0035 }, rotation: [0, 0, 90],
    position: [0, 0.23, 0], material: "brush", check: false }),
  [-1, 1].map((d, j) => add("post" + j, { shape: { kind: "box", size: [0.016, 0.217, 0.026], radius: 0.004 },
    position: [d * 0.411, 0.1365, 0], material: "brush" })),
  add("base", { shape: { kind: "box", size: [0.87, 0.028, 0.39], radius: 0.006 },
    material: { color: "#282830", channels: { roughness: { mix: [0.34, 0.58, ref("texture")] } } } }),
  { op: "world", ground: { color: "#474044" }, environment: { field: {
    mix: [[0.08, 0.07, 0.09], [5.4, 5.6, 6.3], { smoothstep: [0.76, 0.96, { abs: { x: "position" } }] }]
  } }, sun: { elevation: 55, azimuth: 22, size: 8 } },
  { op: "camera", name: "main", target: [0, 0.17, 0], azimuth: 46, elevation: 16, distance: 2.14,
    focalLengthMm: 62, sensorMm: [36, 24], aperture: 5.6, shutterSeconds: 0.016 },
  { op: "render", duration: 2, fps: 24, camera: "main", motionSubsteps: 6, size: [960, 540], samples: 24 },
);

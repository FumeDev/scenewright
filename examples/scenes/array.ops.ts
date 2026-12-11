import { add, calc, cm, define, field, instance, mm, program, ref } from "scenewright/scene";

// A reusable two-part assembly. The generated source stays parametric after a reload.
export default program(
  field("pattern", { fbm: [{ mul: ["position", 140] }, 4] }),
  { op: "material", name: "finish", channels: {
    color: { mix: [[0.015, 0.04, 0.1], [0.04, 0.22, 0.35], ref("pattern")] },
    roughness: { mix: [0.22, 0.55, ref("pattern")] },
  }, coat: { weight: 0.4 } },
  define("unit", {
    params: { height: "length", width: { type: "length", default: mm(44) } },
    objects: {
      stem: { shape: { kind: "box", size: ["$width", "$height", "$width"], radius: 0.005 }, material: "finish" },
      cap: { shape: { kind: "cylinder", radius: 0.018, height: 0.004 }, material: { color: "#efae63", metallic: 1 },
        position: [0, calc({ add: [{ mul: [0.5, "$height"] }, 0.002] }), 0] },
    },
  }),
  Array.from({ length: 11 }, (_, i) => instance("rack/p" + i, "unit",
    { height: cm(10 + 6 * Math.sin(0.52 * i)) }, { place: { on: "ground", at: [(i - 5) * 0.055, 0] } })),
  add("base", { shape: { kind: "plane", size: [3, 3] }, material: { color: "#887663", roughness: 0.4 } }),
  { op: "world", ground: false, sun: { azimuth: -45, elevation: 29, size: 5 } },
  { op: "camera", name: "main", target: "rack", sensorMm: [36, 24], focalLengthMm: 62, aperture: 8, elevation: 20, azimuth: 26, fill: 0.75 },
  { op: "render", size: [960, 540] },
);

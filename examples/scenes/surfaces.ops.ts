import { add, material, program } from "scenewright/scene";

// Local dimensions in metres. The swatches are in library order, left to right.
// For refraction and scattering use --pathtrace on this scene.
const samples = Object.entries(material);
const columns = 7, rows = Math.ceil(samples.length / columns);
export default program(
  samples.map(([name, finish], i) => add("sample/" + name, {
    shape: { kind: "box", size: [.19, .04, .19], radius: .008 },
    position: [(i % columns - (columns - 1) / 2) * .21, .02, (Math.floor(i / columns) - (rows - 1) / 2) * .21],
    material: finish({ weathering: .46 }),
  })),
  { op: "world", lighting: "soft", ground: { color: "#45474b" }, sun: { elevation: 36, azimuth: 58 } },
  { op: "camera", name: "main", target: "sample", fill: .87, azimuth: 0, elevation: 64, fov: 28 },
  { op: "render", camera: "main", size: [1120, 640], samples: 16 },
);

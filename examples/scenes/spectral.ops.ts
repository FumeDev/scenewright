/** Three synthetic transmission spectra and a neutral reference under a
 * tabulated sun. Replace the illustrative data with measured samples in nm. */
import { add, program, type SensorResponse, type Spectrum } from "scenewright/scene";

const sensorResponse: SensorResponse = {
  red: [[400,0],[490,0.016],[540,0.102],[603,0.93],[617,1],[675,0.065],[723,0]],
  green: [[390,0],[434,0.023],[480,0.16],[539,1],[562,0.84],[611,0.085],[678,0]],
  blue: [[360,0],[417,0.31],[455,1],[474,0.87],[534,0.019],[604,0]],
};
const sun: Spectrum = [[360,0.51],[419,0.87],[466,0.96],[500,1],[571,1.05],[637,1],[727,0.91]];
const glass: Spectrum = [[360,1.662],[404,1.638],[486,1.62],[546,1.611],[589,1.606],[656,1.60],[730,1.595]];
const dyes: Spectrum[] = [
  [[350,32],[440,16],[481,5],[534,5],[564,29],[598,96],[650,261],[735,302]],
  [[350,179],[415,110],[471,84],[520,50],[547,14],[563,9],[590,5],[720,1]],
  [[350,19],[433,6],[462,8],[515,70],[542,112],[561,99],[598,28],[637,3],[735,1]],
];

export default program(
  { op: "world", ground: false, lighting: "sunset",
    ambient: { sky: "#353d4c", ground: "#2f2b27", intensity: 0.46 },
    sun: { azimuth: -115, elevation: 43, intensity: 1.04, size: 1.6, color: "#ffffff", spectrum: sun } },
  { op: "material", name: "reference", roughness: 0.66,
    channels: { color: { spectrum: [[355,0.59],[430,0.68],[540,0.69],[740,0.68]] } } },
  add("reference", { material: "reference", shape: { kind: "box", size: [2,0.06,2], radius: 0.004 },
    position: [0,-0.03,0] }),
  dyes.map((absorption, i) => add("filters/" + (i+1), {
    material: { base: "glass", roughness: 0.018, color: "#ffffff",
      channels: { ior: { spectrum: glass }, absorption: { spectrum: absorption } } },
    shape: { kind: "box", size: [0.053,0.018,0.097], radius: 0.0032 },
    position: [(i-1)*0.062,0.009,0], rotation: [0,4-4*i,0],
  })),
  { op: "camera", name: "main", position: [0.12,0.264,0.318], lookAt: [0,0.008,0],
    sensorMm: [36,24], focalLengthMm: 54, aperture: 11, focus: 0.422 },
  { op: "render", engine: "pathtrace", sensorResponse, samples: 96, bounces: 14, size: [960,540],
    caustics: { radius: 0.001, photons: 262144 }, indirectClamp: 10 },
);

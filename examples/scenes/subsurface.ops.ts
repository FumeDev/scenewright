/** Three translucent studies lit from behind. Synthetic coefficients in m⁻¹.
 * Render with the path tracer. The realtime material color is a framing aid. */
import { add, program, type Scalar, type SubsurfaceChannels, type V3 } from "scenewright/scene";

const amber: SubsurfaceChannels = {
  scattering: [330, 460, 690],
  absorption: [7.5, 37, 128],
  scatterAnisotropy: 0.48,
};
const milky: SubsurfaceChannels = {
  scattering: { spectrum: [[370, 1250], [462, 880], [580, 620], [724, 420]] },
  absorption: { spectrum: [[370, 51], [455, 22], [573, 7], [656, 5], [725, 4]] },
  scatterAnisotropy: 0.63,
};
const phase: Scalar = { add: [
  { mul: [512, { x: "position" }] },
  { mul: [7, { noise: { mul: ["position", 142] } }] },
] };
const bands: Scalar = { add: [0.84, { mul: [0.71, { sin: phase }] }] };
const veined: SubsurfaceChannels = {
  scattering: [260, 248, 405],
  absorption: { mul: [[61, 13, 23], bands] },
  scatterAnisotropy: 0.52,
};

// Each shape is a single closed solid. The milky sample tapers to a thin rim.
const sample = (path: string, x: number, z: number, r: number, color: string, channels: SubsurfaceChannels) =>
  add(path, {
    shape: { kind: "sphere", radius: r }, position: [x,r,z] as V3,
    material: { ior: 1.39, roughness: 0.265, color, channels },
  });
const softbox = `
fn radiance(d: vec3f, t: f32) -> vec3f {
  let p = d.xy / max(0.001, abs(d.z));
  let broad = (1.-smoothstep(0.94,1.,max(abs(p.x+0.81)*1.45,abs(p.y-0.41)*1.1)))*step(d.z,0.);
  let strip = (1.-smoothstep(0.31,0.37,abs(p.x-0.82)))*step(0.,d.z)*smoothstep(-0.3,0.3,p.y);
  return vec3f(0.067,0.075,0.106) + vec3f(3.1,2.85,2.48)*broad + vec3f(0.89,1.28,1.6)*strip;
}`;
const wood = `
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
  var s = base;
  let w = sw_filter_width(pt.worldDx,pt.worldDy);
  let p = pt.world;
  let curl = filtered_noise3(p*48.,w*48.);
  let grain = filtered_fbm3(vec3f(p.x*21.,p.y*120.,p.z*443.+curl*6.),w*443.,4);
  let pore = filtered_noise3(p*1880.,w*1880.);
  s.color *= 0.51 + 0.8*grain + 0.22*pore;
  s.roughness = 0.31 + 0.18*grain + 0.045*curl;
  return s;
}`;

export default program(
  { op: "world", ground: false, environment: { shader: softbox, width: 512, intensity: 0.59 },
    sun: { azimuth: -144, elevation: 23, intensity: 1.14, size: 4.6, color: "#ffe7cf" } },
  add("plinth", { shape: { kind: "box", size: [0.53,0.032,0.48], radius: 0.004 },
    position: [0,-0.016,0], material: { color: "#61412c", shader: wood } }),
  sample("amber",-0.048,0.001,0.024,"#ed9e4a",amber),
  sample("green",0.032,0.028,0.017,"#36ab7e",veined),
  add("ivory", {
    position: [0.008,0.029,-0.017],
    shape: { kind: "lathe", profile: [
      [0,0],[0.012,0],[0.015,0.0009],[0.017,0.002],[0.018,0.004],[0.018,0.006],
      [0.017,0.008],[0.013,0.011],[0.011,0.015],[0.010,0.022],[0.011,0.028],
      [0.013,0.032],[0.016,0.035],[0.021,0.039],[0.024,0.044],[0.026,0.048],
      [0.027,0.057],[0.0266,0.058],[0.025,0.058],[0.0234,0.05],[0.021,0.046],
      [0.017,0.042],[0.011,0.039],[0.006,0.038],[0,0.038],
    ] },
    material: { color: "#e6d4ba", ior: 1.45, roughness: 0.31, channels: milky },
  }),
  { op: "camera", name: "main", position: [0.095,0.123,0.326], lookAt: [-0.007,0.025,0],
    sensorMm: [36,24], focalLengthMm: 67, aperture: 9, apertureBlades: 9, focus: 0.358 },
  { op: "render", engine: "pathtrace", size: [960,540], samples: 96, bounces: 9,
    adaptiveThreshold: 0.018, indirectClamp: 7, lens: { grain: 0.011, vignette: 0.12 } },
);

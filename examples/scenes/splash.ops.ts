/** Backlit collision of two airborne ribbons of liquid. Regenerate with sw do.
 * For a sharper still, set at: 0.16, cell: 0.005 in the fluidVolume options. */
import { fluidVolume, simulateParticles } from "scenewright/particles";
import { add, program } from "scenewright/scene";

const rate = 30, duration = 0.4;
const flow = simulateParticles({
  duration, rate, radius: 0.014, substeps: 6, iterations: 4, seed: 117,
  emitters: [-1, 1].map((side) => ({
    position: [side * 0.197, 0.218 + side * 0.009, side * 0.006],
    velocity: [-side * 1.32, 1.31, side * 0.04],
    shape: { kind: "grid", cells: [7, 3, 3], spacing: 0.0276 },
    count: 63, jitter: 0.0007, spread: 0.081,
  })),
  fluid: { viscosity: 6, support: 0.057 },
  contact: { friction: 0.028 },
  colliders: [{ kind: "plane", point: [0, 0, 0], normal: [0, 1, 0], friction: 0.15 }],
});

// Large diffuse panel behind the liquid, grazing strips reflected along the rim.
const studio = `
fn radiance(d: vec3f, t: f32) -> vec3f {
  let p = d.xy / max(0.01, -d.z);
  let falloff = exp(-2.9 * dot(p, p));
  let panel = mix(vec3f(0.032,0.051,0.088), vec3f(1.46,1.26,0.94), falloff);
  let strip = (1.-smoothstep(0.09,0.12,abs(d.z+0.12))) * smoothstep(0.52,0.66,abs(d.x));
  let top = smoothstep(0.89,0.92,d.y) * (1.-smoothstep(0.16,0.18,abs(d.z)));
  return panel + vec3f(7.5,8.3,9.2)*strip + vec3f(4.4,4.,3.8)*top;
}`;
const slate = `
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
  var m = base;
  let w = sw_filter_width(pt.worldDx,pt.worldDy);
  let fissures = filtered_fbm3(pt.world*vec3f(27.,100.,80.), w*100.,5);
  let grain = filtered_noise3(pt.world * 1400., w*1400.);
  m.color *= 0.58 + 0.9*fissures + 0.24*grain;
  m.roughness = 0.20 + 0.07*grain + 0.11*fissures;
  return m;
}`;
export default program(
  { op: "world", ground: false, sun: { azimuth: -156, elevation: 28, size: 6, intensity: 0.8 },
    environment: { shader: studio, width: 512, intensity: 0.62 } },
  { op: "material", name: "tea", base: "glass", ior: 1.338, roughness: 0.007, color: "#ffffff",
    channels: { absorption: [2.6, 15.3, 42.4] } },
  add("slate", { shape: { kind: "box", size: [4, 0.042, 4], radius: 0.004 }, position: [0, -0.021, 0],
    material: { color: "#273741", shader: slate } }),
  fluidVolume("splash", flow, { material: "tea", cell: 0.012, smooth: 2 }),
  { op: "camera", name: "main", position: [0.16, 0.324, 1.34], lookAt: [0, 0.228, 0],
    sensorMm: [36, 24], focalLengthMm: 48, aperture: 9, apertureBlades: 9, focus: 1.35 },
  { op: "render", duration, fps: rate, engine: "pathtrace", size: [960, 540], samples: 48, bounces: 16,
    indirectClamp: 7, lens: { bloom: 0.035, vignette: 0.15, grain: 0.017 } },
);

import { draw, type Signal, type Tex } from "scenewright";

declare const __sw: { study(id: string): string; shaderFunction(name: string): string };

export interface StudyOptions {
  id?: string;
  scale?: number;
  speed?: Signal;
  offset?: Signal;
  opening?: Signal;
  camera?: Signal;
  light?: Signal;
}

/** Full-frame animated GLSL study in linear light. Find IDs with sw studies <words>.
 * Time in seconds is t * speed + offset. Original gallery stills use offset 1.2, speed 0.
 * opening (0–1), camera and light (integer presets) apply only where the study supports them.
 * Use scale: 0.5 to draft expensive raymarched effects. */
export function study(name: string, options: StudyOptions = {}): Tex {
  const { id, scale, speed = 1, offset = 0, opening = 0, camera = 0, light = 0 } = options;
  return draw(__sw.study(name), {
    id, scale, instances: 1, params: { speed, offset, opening, camera, light },
  });
}

/** Insert reusable WGSL into a kernel or material. Search signatures with sw studies --functions.
 * Example: shaderFunctions("curlNoise") supplies sk_curlNoise(p: vec2f) and its dependencies. */
export function shaderFunctions(...names: string[]): string {
  return [...new Set(names)].map(name => __sw.shaderFunction(name)).join("\n");
}

export interface StudyFinish {
  /** Size of oxidation patches, in local meters. Default 0.06. */
  scale?: number;
  /** Fraction of the surface to weather, from 0 to 1. */
  patina?: number;
  /** Strength of parallel machining marks and fine scratches, from 0 to 1. */
  brushing?: number;
}

/** Local-space brushed metal and verdigris for a scene material's shader field.
 * Keeps the base metal color, geometry and scene lighting. Returns WGSL source. */
export function studyFinish({ scale = 0.06, patina = 0.35, brushing = 0.6 }: StudyFinish = {}): string {
  if (![scale, patina, brushing].every(Number.isFinite) || scale <= 0 ||
      patina < 0 || patina > 1 || brushing < 0 || brushing > 1) {
    throw new Error("studyFinish expects a positive scale and patina and brushing in [0, 1]");
  }
  return shaderFunctions("valueNoise_1") + `
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let q = pt.local / f32(${scale});
    let width = sw_filter_width(pt.localDx, pt.localDy) / f32(${scale});
    let cloud = mix(sk_valueNoise_1(q), 0.5, smoothstep(0.3, 1.0, width));
    let grain = filtered_fbm3(q * 7.0, width * 7.0, 5);
    let stains = 0.54 * cloud + 0.46 * grain;
    let oxide = smoothstep(0.94, 1.06, stains + f32(${patina}));
    let freq = vec3f(3., 175., 32.);
    let fine = filtered_noise3(q * freq, sw_filter_width(pt.localDx * freq, pt.localDy * freq) / f32(${scale}));
    let brush = f32(${brushing}) * (fine - 0.5);
    let green = mix(vec3f(0.008, 0.049, 0.041), vec3f(0.075, 0.37, 0.306), grain);
    s.color = mix(base.color * (1.0 + brush * 0.36), green, oxide);
    s.roughness = mix(clamp(base.roughness + brush * 0.32, 0.04, 1.0), 0.78, oxide);
    s.metallic = base.metallic * (1.0 - oxide);
    return s;
}`;
}

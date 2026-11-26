// A terrain-and-scatter generator, written as a reusable module on top of the 3D stage.
// The engine has no terrain feature: this file is all of it.
//
//   import { terrain } from "./terrain/terrain.ts";
//   const land = terrain({ size: 60, relief: 5, trees: 900 });
//   stage(land.objects, { … })
import { cone, sheet, wgsl, type Object3D } from "scenewright/std";

export interface TerrainOptions {
  /** Side of the square patch, meters. */
  size?: number;
  /** Height of the tallest hills, meters. */
  relief?: number;
  /** How many trees to scatter. */
  trees?: number;
  /** Grid resolution per side. */
  cells?: number;
  /** Changes the landscape. */
  seed?: number;
}

/** WGSL shared by the land and everything standing on it: one height function, one source of truth. */
const heightField = (relief: number, seed: number) => `
const RELIEF: f32 = ${relief.toFixed(3)};
const SEED: vec2f = vec2f(${(seed * 17.31).toFixed(3)}, ${(seed * 7.77).toFixed(3)});
fn height(p: vec2f) -> f32 {
    let q = p * 0.055 + SEED;
    let hills = fbm2(q, 5);
    let ridges = 1.0 - abs(fbm2(q * 1.9 + 31.0, 4) * 2.0 - 1.0);
    // Flatten a valley through the middle so there is somewhere to look.
    let valley = smoothstep(0.0, 14.0, abs(p.x * 0.6 + sin(p.y * 0.12) * 4.0));
    return (hills * 0.7 + ridges * ridges * 0.45) * RELIEF * mix(0.25, 1.0, valley);
}
`;

export function terrain(options: TerrainOptions = {}): { objects: Object3D[]; ground: Object3D; trees: Object3D | null } {
  const { size = 60, relief = 5, trees = 800, cells = 220, seed = 1 } = options;
  const field = heightField(relief, seed);

  const ground = sheet({
    id: "terrain", size: [size, size], cells, normals: "flat", lint: false, material: "matte",
    shader: wgsl`${field}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f {
    return vec3f(local.x, height(local.xz), local.z);
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let h = pt.local.y / RELIEF;
    // Slope from the height field itself: steep ground is rock, flat ground is grass, peaks get snow.
    let e = 0.4;
    let slope = length(vec2f(height(pt.local.xz + vec2f(e, 0.0)) - height(pt.local.xz - vec2f(e, 0.0)),
                             height(pt.local.xz + vec2f(0.0, e)) - height(pt.local.xz - vec2f(0.0, e)))) / (2.0 * e);
    let grass = mix(vec3f(0.10, 0.22, 0.05), vec3f(0.24, 0.30, 0.08), noise2(pt.local.xz * 0.8));
    let rock = mix(vec3f(0.20, 0.18, 0.16), vec3f(0.34, 0.31, 0.28), noise2(pt.local.xz * 2.5));
    let snow = vec3f(0.85, 0.88, 0.92);
    var c = mix(grass, rock, smoothstep(0.45, 0.9, slope));
    c = mix(c, snow, smoothstep(0.62, 0.78, h + noise2(pt.local.xz * 0.5) * 0.08) * (1.0 - smoothstep(0.9, 1.5, slope)));
    s.color = c;
    s.roughness = 0.92;
    return s;
}`,
  });

  if (trees <= 0) return { objects: [ground], ground, trees: null };

  // Tree positions come from the script; their height comes from the same field on the GPU.
  const rows = [];
  for (let i = 0; i < trees; i++) {
    const x = (Math.random() - 0.5) * size * 0.94, z = (Math.random() - 0.5) * size * 0.94;
    const g = 0.55 + Math.random() * 0.45;
    rows.push({ pos: [x, 0, z] as [number, number, number], scale: 0.6 + Math.random() * 0.9, yaw: Math.random() * 360, tint: [g * 0.8, g, g * 0.75] as [number, number, number] });
  }
  const forest = cone({
    id: "trees", radius: 0.55, height: 2.1, color: "#2f6b2a", material: "matte", lint: false, instances: rows,
    shader: wgsl`${field}
fn scatter(pos: vec3f, t: f32) -> vec3f {
    let h = height(pos.xz);
    // No trees on snow or in the valley floor: sink them out of sight.
    let keep = step(h, RELIEF * 0.6) * step(RELIEF * 0.16, h);
    return vec3f(pos.x, h - (1.0 - keep) * 50.0, pos.z);
}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f {
    // A little wind in the upper part of each tree.
    let sway = sin(t * 1.7 + local.y * 2.0) * 0.04 * max(local.y + 1.0, 0.0);
    return local + vec3f(sway, 0.0, sway * 0.5);
}`,
  });
  return { objects: [ground, forest], ground, trees: forest };
}

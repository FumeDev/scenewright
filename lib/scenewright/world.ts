/**
 * Scenes as pictures.
 *
 * A scene is a document (`room.scene.json`): objects by path, materials, cameras, light. The
 * engine places everything in it (hierarchy, "on top of", "beside") and hands the result here as a
 * flat list of things to draw. This module turns that list into the stage the renderers draw —
 * the real-time rasterizer or the path tracer, the same scene either way.
 *
 * A film uses a scene as one of its layers:
 *
 *   import { world } from "scenewright/world";
 *   export default video({ size: [1920, 1080], duration: 6 }, () =>
 *     over(world("./room.scene.json", { camera: "door" }), titles));
 *
 * The command line renders a scene file directly (`sw view room.scene.json`), which is `sceneFilm`.
 */
import { image, measure, materialPages, picture, rect, rgb, scriptStack, text, uid, vector, video, videoInfo, type Signal, type Tex } from "scenewright";
import type { Operation } from "scenewright/scene";
import { passes, environment, environmentView, boxMesh, cylinderMesh, gridMesh, latheMesh, model, sphereMesh, stage, torusMesh, type Mesh, type Object3D, type ObjectOptions, type StageOptions } from "scenewright/stage";
import { solidMesh, type Solid } from "scenewright/solid";
import { deformed, type Deformation } from "scenewright/deformed";
import { skinned, type Skin } from "scenewright/character";

declare const __sw: {
  scene(file: string, from: string, view: string): string;
  inlineScene(ops: string, from: string, view: string): string;
  emit(name: string, data: string): void;
};

type V3 = [number, number, number];

/** What a picture of a scene may change without changing the scene. */
export interface View {
  /** A camera of the scene, by name. Default: the scene's own choice. */
  camera?: string;
  /** Or a fixed look at everything: "front", "back", "left", "right", "top", "persp". */
  look?: string;
  /** "realtime" or "pathtrace". Default: the scene's render.engine. */
  engine?: "realtime" | "pathtrace";
  /** Path tracer: light paths per pixel. */
  samples?: number;
  /** Every object in a flat color of its own: for telling parts apart, not for looks. */
  clay?: boolean;
  pass?: StageOptions["pass"];
  /** Objects (with everything below them) left out of the picture: `["room/ceiling"]`. */
  hide?: string[];
  /** Leave the background clear (the default inside a film, where the scene is a layer). */
  transparent?: boolean;
}

interface Lowered {
  textureBudgetMiB?: number;
  denoiseStrength?: number; adaptiveThreshold?: number; indirectClamp?: number;
  caustics?: { radius: number; photons?: number };
  sensorResponse?: StageOptions["sensorResponse"];
  pass?: StageOptions["pass"];
  size: [number, number]; fps: number; duration: number; still: boolean;
  engine: string; samples?: number; bounces?: number; shutter?: number; rollingReadout?: number; readoutBands?: number; exposure?: number;
  lens?: { vignette?: number; grain?: number; bloom?: number; balance?: V3; distortion?: number; dispersion?: number } | null;
  clay: boolean; transparent: boolean; background: string;
  environment?: { image?: string; shader?: string; intensity?: number; rotation?: number; width?: number; backdrop?: boolean };
  lighting?: string; sun?: StageOptions["sun"]; ambient?: StageOptions["ambient"]; ground?: StageOptions["ground"]; fog?: StageOptions["fog"];
  camera: { target: V3 | Signal; azimuth: Signal; elevation: Signal; distance: Signal; fov: Signal; blur?: number; aperture?: number; focus?: Signal; sensorHeightMm?: number; apertureBlades?: number };
  objects: LoweredObject[];
}

interface LoweredObject {
  deform?: Deformation;
  skin?: Skin;
  instances?: ObjectOptions["instances"];
  instanceScale?: V3;
  id: string;
  shape: { kind: string } & Record<string, unknown>;
  size: V3;
  material: { sampleEmission?: boolean; coat?: { weight?: number; roughness?: number; ior?: number }; base?: string; color?: unknown; roughness?: Signal; metallic?: Signal; emissive?: Signal; transmission?: Signal; translucency?: Signal; scatter?: number; ior?: number; shader?: string; image?: LegacyImage | MappedImage | null };
  visible?: Signal; castShadow?: boolean; lint?: boolean;
  /** Spheres: how finely to mesh it, from how large it is in the picture. */
  segments?: number;
  /** A still object: its place in the world, 3 rows of 4. */
  matrix?: number[];
  /** A moving one: where it starts, and its motion sampled once a frame. */
  motion?: { position: V3; offset: Signal; rotate: Signal; scale: Signal };
}

function read(src: string, view: object): Lowered {
  return JSON.parse(__sw.scene(src, scriptStack()[0]?.file ?? "", JSON.stringify(view)));
}

/** A mesh with its box centered on the origin: every shape's origin is the middle of its box. */
function centered(mesh: Mesh): Mesh {
  const [lo, hi] = mesh.bounds;
  const c: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  if (Math.abs(c[0]) + Math.abs(c[1]) + Math.abs(c[2]) < 1e-9) return mesh;
  const vertices = mesh.vertices.slice();
  for (let i = 0; i < vertices.length; i += 8) {
    vertices[i] -= c[0];
    vertices[i + 1] -= c[1];
    vertices[i + 2] -= c[2];
  }
  return { vertices, indices: mesh.indices, bounds: [[lo[0] - c[0], lo[1] - c[1], lo[2] - c[2]], [hi[0] - c[0], hi[1] - c[1], hi[2] - c[2]]] };
}

/** A mesh moved into the world by a 3×4 transform (rows). Normals follow the surface. */
function placed(mesh: Mesh, m: number[]): Mesh {
  // Normals turn by the inverse transpose: the cofactors of the 3×3 part.
  const co = [
    m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8],
    m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9],
    m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4],
  ];
  const flip = m[0] * co[0] + m[1] * co[1] + m[2] * co[2] < 0;
  const v = mesh.vertices, out = new Array<number>(v.length);
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += 8) {
    const x = v[i], y = v[i + 1], z = v[i + 2], nx = v[i + 4], ny = v[i + 5], nz = v[i + 6];
    const p: V3 = [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
    let n: V3 = [co[0] * nx + co[1] * ny + co[2] * nz, co[3] * nx + co[4] * ny + co[5] * nz, co[6] * nx + co[7] * ny + co[8] * nz];
    const len = (Math.hypot(n[0], n[1], n[2]) || 1) * (flip ? -1 : 1);
    n = [n[0] / len, n[1] / len, n[2] / len];
    out[i] = p[0]; out[i + 1] = p[1]; out[i + 2] = p[2]; out[i + 3] = v[i + 3];
    out[i + 4] = n[0]; out[i + 5] = n[1]; out[i + 6] = n[2]; out[i + 7] = v[i + 7];
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], p[a]);
      hi[a] = Math.max(hi[a], p[a]);
    }
  }
  let indices = mesh.indices;
  if (flip) {
    // A mirror turns every triangle inside out: wind them back.
    indices = indices.slice();
    for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  }
  return { vertices: out, indices, bounds: [lo, hi] };
}

function bytesOf(b64: string): Uint8Array {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const table = new Uint8Array(128);
  for (let i = 0; i < 64; i++) table[abc.charCodeAt(i)] = i;
  let pad = 0;
  while (pad < 2 && b64[b64.length - 1 - pad] === "=") pad++;
  const out = new Uint8Array((b64.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < b64.length; i += 4) {
    const n = (table[b64.charCodeAt(i)] << 18) | (table[b64.charCodeAt(i + 1)] << 12) | (table[b64.charCodeAt(i + 2)] << 6) | table[b64.charCodeAt(i + 3)];
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

const meshes = new Map<string, Mesh>();
const placedMeshes = new Map<string, Mesh>();

/** The mesh of a shape, before any transform, centered. The same description is meshed once. */
function meshOf(o: LoweredObject): Mesh {
  const key = (o.shape.key as string | undefined) ?? JSON.stringify(o.shape) + (o.segments ?? "");
  let mesh = meshes.get(key);
  if (mesh) return mesh;
  const s = o.shape as typeof o.shape & Record<string, never>;
  switch (o.shape.kind) {
    case "box": mesh = boxMesh(s.size, s.radius ?? 0, s.soft ?? 0); break;
    case "sphere": mesh = sphereMesh(s.radius, o.segments ?? 48); break;
    case "cylinder": mesh = cylinderMesh(s.radius, s.height, 48, s.topRadius ?? s.radius); break;
    case "cone": mesh = cylinderMesh(s.radius, s.height, 48, 0); break;
    case "torus": mesh = torusMesh(s.radius, s.tube); break;
    case "plane": mesh = gridMesh(s.size, 1); break;
    case "lathe": mesh = latheMesh(s.profile); break;
    case "mesh": {
      // Triangles the engine built from the scene's description (a sheet, or a mesh given point by point).
      const vertices = Array.from(new Float32Array(bytesOf(s.vertices as unknown as string).buffer));
      const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < vertices.length; i += 8) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], vertices[i + a]); hi[a] = Math.max(hi[a], vertices[i + a]); }
      mesh = { vertices, indices: Array.from(new Uint32Array(bytesOf(s.indices as unknown as string).buffer)), bounds: [lo, hi] };
      break;
    }
    case "solid": {
      const largest = Math.max(o.size[0], o.size[1], o.size[2]);
      mesh = solidMesh(s.tree as unknown as Solid, { cell: (s.cell as number | undefined) ?? Math.max(largest / 120, 0.001) });
      break;
    }
    default: throw new Error(`scene: "${o.id}" has a shape of kind "${o.shape.kind}", which this engine cannot draw`);
  }
  // True relief is measured from the authored base, including one-sided heights.
  if (!o.shape.preserveOrigin) mesh = centered(mesh);
  meshes.set(key, mesh);
  return mesh;
}

interface Projection { size: [number,number]; map: "box"|"uv"; bump: number }
interface LegacyImage extends Projection { file: string }
interface MapSource { tiles?:[number,string][]; priority?:number; maxSize?:number; file: string; data: boolean; channel: "r"|"g"|"b"|"a" }
interface MappedImage extends Projection {
  maps: Partial<Record<"baseColor"|"normal"|"roughness"|"metallic"|"occlusion"|"orm"|"height"|"emissive",MapSource>>;
  normalScale: number; normalY: "up"|"down"; occlusionStrength: number;
}
const mapKey = (s: MapSource) => JSON.stringify([s.data,s.file,s.maxSize ?? 0,s.priority ?? 0,s.tiles ?? null]);

// Each descriptor addresses one contiguous range of material records. Most
// contain one image. A sparse UDIM range is ordered by tile number.
type ImageRect = [number, number, number, number, number];
interface Sheet { atlas: Tex; rects: Map<string, ImageRect> }
function sheetOf(data: Lowered, id: string): Sheet | null {
  if (data.clay) return null;
  const rects = new Map<string,ImageRect>();
  const pages: {src:string; data:boolean; udim?:number; maxSize?:number; priority?:number}[] = [];
  for (const o of data.objects) {
    const img = o.material.image;
    if (!img) continue;
    // A displacement-only height map is consumed by the geometry compiler.
    // Keep it off the GPU unless the artist also requests a shading bump.
    const maps:MapSource[] = "maps" in img ? Object.entries(img.maps)
      .filter(([slot]) => !(slot === "height" && img.bump <= 0 || slot === "normal" && img.normalScale <= 0))
      .map(([,map]) => map) : [{file:img.file,data:false,channel:"r"}];
    for (const source of maps) {
      const key=mapKey(source);
      if (rects.has(key)) continue;
      const first=pages.length;
      if (source.tiles) {
        for (const [udim,src] of source.tiles) pages.push({src,udim,data:source.data,maxSize:source.maxSize,priority:source.priority});
      } else pages.push({src:source.file,data:source.data,maxSize:source.maxSize,priority:source.priority});
      rects.set(key,[first,pages.length-first,source.tiles ? 1 : 0,0,16]);
    }
  }
  return pages.length ? {atlas:materialPages(pages,id+".pages",data.textureBudgetMiB),rects} : null;
}

/** WGSL that reads a material's picture at a surface point, and the default surface that wears it. */
function imageCode(img: LegacyImage, rect: ImageRect, own: string | undefined): string {
  const r = `vec4f(${rect.slice(0,4).map((v) => v.toFixed(9)).join(", ")})`;
  const size = `vec2f(${img.size[0].toFixed(6)}, ${img.size[1].toFixed(6)})`;
  const read = img.map === "uv"
    ? `fn material_image_grad(pt: SurfacePoint, p: vec3f, n: vec3f, uv: vec2f) -> vec4f { let s = ${size}; return sw_mip_image(${r}, uv / s, pt.uvDx / s, pt.uvDy / s, ${rect[4]}.0); }`
    : `fn material_image_grad(pt: SurfacePoint, p: vec3f, n: vec3f, uv: vec2f) -> vec4f {
    // Laid on from the three pairs of sides, each weighted by how squarely the surface faces it.
    var w = pow(abs(n), vec3f(4.0));
    w = w / max(w.x + w.y + w.z, 1e-6);
    let s = ${size};
    // (Half a repeat off, so the middle of the picture, not its edge, is at the middle of the object.)
    return sw_mip_image(${r}, p.zy / s + 0.5, pt.localDx.zy / s, pt.localDy.zy / s, ${rect[4]}.0) * w.x + sw_mip_image(${r}, p.xz / s + 0.5, pt.localDx.xz / s, pt.localDy.xz / s, ${rect[4]}.0) * w.y + sw_mip_image(${r}, p.xy / s + 0.5, pt.localDx.xy / s, pt.localDy.xy / s, ${rect[4]}.0) * w.z;
}`;
  const head = `${read}
/// Legacy unfiltered lookup without a pixel footprint.
fn material_image_at(p: vec3f, n: vec3f, uv: vec2f) -> vec4f {
    var pt: SurfacePoint;
    return material_image_grad(pt, p, n, uv);
}
/// This material's picture at the point being shaded.
fn material_image(pt: SurfacePoint) -> vec4f { return material_image_grad(pt, pt.local, transpose(object_turn) * pt.normal, pt.uv); }
/// The surface wearing the picture: its color, and its relief if the material asks for one.
fn material_surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let n = transpose(object_turn) * pt.normal;
    let c = material_image_grad(pt, pt.local, n, pt.uv);
    s.color = base.color * c.rgb;
${img.bump > 0 && img.map !== "uv" ? `    let e = ${(Math.min(img.size[0], img.size[1]) / 512).toFixed(7)};
    let h = luma(c.rgb);
    let g = vec3f(luma(material_image_grad(pt, pt.local + vec3f(e, 0.0, 0.0), n, pt.uv).rgb) - h, luma(material_image_grad(pt, pt.local + vec3f(0.0, e, 0.0), n, pt.uv).rgb) - h, luma(material_image_grad(pt, pt.local + vec3f(0.0, 0.0, e), n, pt.uv).rgb) - h) / e;
    s.normal = bump(s.normal, object_turn * g, ${img.bump.toFixed(6)});` : ""}
    return s;
}
`;
  return head + (own ?? "fn surface(pt: SurfacePoint, base: Surface) -> Surface { return material_surface(pt, base); }");
}

/** A registered set uses one projection and footprint for every channel.
 * Multiple swizzles of one file share a filtered read and a single atlas tile. */
function textureCode(img: MappedImage, rects: Sheet["rects"], own: string | undefined): string {
  const {maps} = img;
  const literal = (v: number) => v.toExponential(9);
  const rect = (src: MapSource) => "vec4f(" + rects.get(mapKey(src))!.slice(0,4).map(literal).join(", ") + ")";
  const size = "vec2f(" + img.size.map(literal).join(", ") + ")";
  const levels = rects.values().next().value![4] + ".0";
  const uv = img.map === "uv";
  const planes = (r: string) => ["zy","xz","xy"].map(pair =>
    `sw_mip_image(${r}, p.${pair} / scale + 0.5, pt.localDx.${pair} / scale, pt.localDy.${pair} / scale, ${levels})`);
  const projection = uv ? `return sw_mip_image(area, uv / scale, pt.uvDx / scale, pt.uvDy / scale, ${levels});`
    : `let weights = sw_map_weights(n);
    return ${planes("area").map((v,k) => v+" * weights[" + k + "]").join(" +\n        ")};`;
  const baseLookup = maps.baseColor ? `sw_map_read(pt, ${rect(maps.baseColor)}, p, n, uv)` : "vec4f(1.0)";
  const reads = new Map<string, string>();
  const fetch = (src: MapSource) => {
    const key = mapKey(src);
    if (!reads.has(key)) reads.set(key, `sw_map_read(pt, ${rect(src)}, pt.local, n, pt.uv)`);
    return "texel" + Array.from(reads.keys()).indexOf(key);
  };
  const properties: string[] = [];
  if (maps.baseColor) {
    const c = fetch(maps.baseColor);
    properties.push(`s.color *= ${c}.rgb / max(1e-6, ${c}.a);`);
  }
  if (maps.roughness || maps.orm) {
    const m = maps.roughness ?? maps.orm!;
    properties.push(`s.roughness *= ${fetch(m)}.${maps.orm ? "g" : m.channel};`);
  }
  if (maps.metallic || maps.orm) {
    const m = maps.metallic ?? maps.orm!;
    properties.push(`s.metallic *= ${fetch(m)}.${maps.orm ? "b" : m.channel};`);
  }
  if (maps.occlusion || maps.orm) {
    const m = maps.occlusion ?? maps.orm!;
    properties.push(`s.occlusion = mix(1.0, ${fetch(m)}.${m.channel}, ${literal(img.occlusionStrength)});`);
  }
  if (maps.emissive) properties.push(`s.emissive *= ${fetch(maps.emissive)}.rgb;`);
  if (maps.normal && img.normalScale > 0) {
    const decode = (read: string) => `sw_normal_slope(${read}.rgb, ${literal(img.normalScale)}, ${img.normalY === "down" ? "-1.0" : "1.0"})`;
    if (uv) {
      properties.push(`let slope = ${decode(fetch(maps.normal))};
    s.normal = normalize(s.normal + sw_uv_slope(pt, s.tangent, slope.xy));
    s.roughness = filtered_roughness(s.roughness, slope.z);`);
    } else {
      const slopes = planes(rect(maps.normal)).map(decode);
      properties.push(`let scale = ${size};
    let p = pt.local;
    let weights = sw_map_weights(n);
    let sx = ${slopes[0]};
    let sy = ${slopes[1]};
    let sz = ${slopes[2]};
    // Reorient slopes into the frame of each box face before blending.
    let delta = weights.x*vec3f(0.,sx.y,sx.x) + weights.y*vec3f(sy.x,0.,sy.y) + weights.z*vec3f(sz.xy,0.);
    s.normal = normalize(s.normal + object_turn * (delta - n*dot(n,delta)));
    s.roughness = filtered_roughness(s.roughness, dot(weights,vec3f(sx.z,sy.z,sz.z)));`);
    }
  }
  if (maps.height && img.bump > 0) {
    const m = maps.height;
    const shifted = (axis: "Dx"|"Dy",sign: "+"|"-") =>
      uv && m.tiles
      ? `sw_mip_anchor(${rect(m)}, (pt.uv ${sign} 0.5*pt.uv${axis}) / ${size}, pt.uvDx / ${size}, pt.uvDy / ${size}, ${levels}, pt.uv / ${size}).${m.channel}`
      : `sw_map_read(pt, ${rect(m)}, pt.local ${sign} 0.5*pt.local${axis}, n, pt.uv ${sign} 0.5*pt.uv${axis}).${m.channel}`;
    properties.push(`let hx = ${shifted("Dx","+")} - ${shifted("Dx","-")};
    let hy = ${shifted("Dy","+")} - ${shifted("Dy","-")};
    s.normal = bump(s.normal, sw_height_gradient(pt,hx,hy), ${literal(img.bump)});`);
  }
  const readCode = Array.from(reads.values(),(value,i) => `let texel${i} = ${value};`);
  return `fn sw_map_weights(normal: vec3f) -> vec3f {
    let weights = pow(abs(normal), vec3f(4.0));
    return weights / max(weights.x + weights.y + weights.z, 1e-6);
}
fn sw_map_read(pt: SurfacePoint, area: vec4f, p: vec3f, n: vec3f, uv: vec2f) -> vec4f {
    let scale = ${size};
    ${projection}
}
fn material_image_grad(pt: SurfacePoint, p: vec3f, n: vec3f, uv: vec2f) -> vec4f {
    return ${baseLookup};
}
fn material_image_at(p: vec3f, n: vec3f, uv: vec2f) -> vec4f {
    var pt: SurfacePoint;
    return material_image_grad(pt,p,n,uv);
}
fn material_image(pt: SurfacePoint) -> vec4f {
    return material_image_grad(pt,pt.local,transpose(object_turn)*pt.normal,pt.uv);
}
fn material_surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let n = transpose(object_turn) * pt.normal;
    ${[...readCode,...properties].join("\n    ")}
    return s;
}
` + (own ?? "fn surface(pt: SurfacePoint, base: Surface) -> Surface { return material_surface(pt,base); }");
}


/** A flat color for an object's name: the same name, the same color. */
function clayColor(id: string): V3 {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const hue = ((h >>> 0) % 360) / 360, f = (n: number) => { const k = (n + hue * 12) % 12; return 0.62 - 0.3 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}

function look(o: LoweredObject, clay: boolean, sheet: Sheet | null = null): ObjectOptions {
  if (clay) return { id: o.id, color: clayColor(o.id), material: "matte" };
  const m = o.material, out: ObjectOptions = { id: o.id };
  if (m.base) out.material = m.base as ObjectOptions["material"];
  if (typeof m.color === "string" || Array.isArray(m.color)) out.color = m.color as string;
  else if (m.color) {
    // Keyframed colors are written as sRGB like every other color; the renderer wants them linear.
    const keys = (m.color as { keys: [number, V3, unknown][] }).keys;
    out.color = { keys: keys.map(([t, c, e]) => [t, rgb(c), e ?? "linear"]) };
  }
  for (const k of ["roughness", "metallic", "emissive", "transmission", "translucency"] as const) if (m[k] !== undefined && m[k] !== null) out[k] = m[k];
  if (m.ior) out.ior = m.ior;
  if (m.sampleEmission != null) out.sampleEmission = m.sampleEmission;
  if (m.scatter) out.scatter = m.scatter;
  if (m.shader) out.shader = { code: m.shader };
  if (m.image && !sheet && m.shader) {
    // Preserve the surface hook API when all maps are geometry-only or disabled.
    out.shader = { code: `fn material_image_grad(pt: SurfacePoint, p: vec3f, n: vec3f, uv: vec2f) -> vec4f { return vec4f(1.); }
fn material_image_at(p: vec3f, n: vec3f, uv: vec2f) -> vec4f { return vec4f(1.); }
fn material_image(pt: SurfacePoint) -> vec4f { return vec4f(1.); }
fn material_surface(pt: SurfacePoint, base: Surface) -> Surface { return base; }
` + m.shader };
  }
  if (m.image && sheet) {
    if ("maps" in m.image) {
      const maps = m.image.maps;
      out.shader = { code:textureCode(m.image, sheet.rects, m.shader) };
      // Top-level color and scalar values act as animated multipliers.
      if (maps.baseColor) out.color ??= "#ffffff";
      if (maps.roughness || maps.orm) out.roughness ??= 1;
      if (maps.metallic || maps.orm) out.metallic ??= 1;
      if (maps.emissive) {
        out.emissive ??= [1,1,1];
        out.sampleEmission ??= true;
      }
    } else {
      out.shader = { code: imageCode(m.image, sheet.rects.get(mapKey({file:m.image.file,data:false,channel:"r"}))!, m.shader) };
      if (out.color === undefined) out.color = "#ffffff";
    }
  }
  if (m.coat) {
    // Set the base before invoking authored channels or custom code so fields can modify it.
    const literal = (v: number) => v.toFixed(8);
    const c = m.coat;
    const original = out.shader?.code.replace(/\bsurface\b/g, "sw_coated_base");
    out.shader = { code: `${original ?? ""}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    s.coat = ${literal(c.weight ?? 1)};
    s.coatRoughness = ${literal(c.roughness ?? 0.1)};
    s.coatIor = ${literal(c.ior ?? 1.5)};
    return ${original ? "sw_coated_base(pt, s)" : "s"};
}` };
  }
  return out;
}

function objectsOf(data: Lowered, sheet: Sheet | null = null): Object3D[] {
  return data.objects.map((o): Object3D => {
    const options: ObjectOptions = { ...look(o, data.clay, sheet) };
    if (o.visible !== undefined && o.visible !== null) options.visible = o.visible;
    if (o.castShadow !== undefined) options.castShadow = o.castShadow;
    if (o.lint === false) options.lint = false;
    if (o.shape.kind === "model") {
      // A model file: its own parts and materials, scaled to the size the scene gives it.
      const s = o.shape as unknown as { src: string; height?: number };
      const made = model(s.src, { ...options, height: s.height, position: [0, 0, 0] });
      if (o.motion) return { ...made, position: o.motion.position, options: { ...made.options, position: undefined, offset: o.motion.offset, rotate: o.motion.rotate, scale: o.motion.scale } };
      const parts = made.parts!.map((p) => ({ ...p, mesh: placed(p.mesh, o.matrix!) }));
      const lo: V3 = [0, 1, 2].map((a) => Math.min(...parts.map((p) => p.mesh.bounds[0][a]))) as V3, hi: V3 = [0, 1, 2].map((a) => Math.max(...parts.map((p) => p.mesh.bounds[1][a]))) as V3;
      return { ...made, position: [0, 0, 0], mesh: { vertices: [], indices: [], bounds: [lo, hi] }, parts: parts.map((p) => ({ ...p, mesh: { ...p.mesh, bounds: [lo, hi] } })), options: { ...made.options, position: undefined } };
    }
    const mesh = meshOf(o);
    if (o.deform || o.skin) {
      if (o.motion) Object.assign(options, { offset: o.motion.offset, rotate: o.motion.rotate, scale: o.motion.scale });
      const position: V3 = o.motion?.position ?? [0, 0, 0];
      if (o.skin) return skinned(mesh, o.skin, { ...options, position }, o.deform);
      return deformed(mesh, o.deform!, options, position, o.matrix);
    }
    if (o.instances) return { type: "object3d", mesh, position: [0, 0, 0], options: { ...options, instances: o.instances, scale: o.instanceScale } };
    // Static meshes are baked into world coordinates, while a moving object's
    // profile axis is still the mesh's local Y.
    const round = o.shape.kind === "sphere" ? "sphere" : ["torus", "lathe", "cylinder", "cone"].includes(o.shape.kind) ? "cylinder" : undefined;
    if (o.motion) return { type: "object3d", mesh, round, position: o.motion.position, options: { ...options, offset: o.motion.offset, rotate: o.motion.rotate, scale: o.motion.scale } };
    // The same shape in the same place (another look of one sheet) is moved into the world once.
    const key = `${(o.shape.key as string | undefined) ?? JSON.stringify(o.shape)}|${o.segments ?? ""}|${o.matrix!.join(",")}`;
    let there = placedMeshes.get(key);
    if (!there) placedMeshes.set(key, (there = placed(mesh, o.matrix!)));
    return { type: "object3d", mesh: there, position: [0, 0, 0], options };
  });
}

/** Evaluate incoming radiance on the sphere once per frame. Both
 * renderers then read the same scene-linear lighting and reflections. */
function illumination(env: NonNullable<Lowered["environment"]>, id: string) {
  const width = env.width ?? 1024;
  const source = env.image ? picture(env.image, { id: `${id}.source` }) : undefined;
  const rotation = (((env.rotation ?? 0) % 360) / 360).toFixed(10);
  const pano = source && !env.rotation && !env.width ? source : image(
    `${source ? "var src: texture_2d<f32>;" : env.shader}
fn image(uv: vec2f, t: f32) -> vec4f {
    let u = fract(uv.x - (${rotation}));
    ${source ? `let half_texel = 0.5 / f32(textureDimensions(src).y);
    return textureSampleLevel(src, repeat_sampler, vec2f(u, clamp(uv.y, half_texel, 1.0 - half_texel)), 0.0);` :
    `let phi = (u - 0.5) * 6.28318530718;
    let theta = uv.y * 3.14159265359;
    let d = vec3f(sin(phi) * sin(theta), cos(theta), cos(phi) * sin(theta));
    return vec4f(clamp(radiance(d, t), vec3f(0.0), vec3f(65504.0)), 1.0);`}
}`,
    { id: `${id}.map`, size: [width, width / 2], bind: source ? { src: source } : {} });
  return environment(pano, { id, intensity: env.intensity ?? 1 });
}

function draw(data: Lowered, id: string, prefix = "", primaryPasses = false): Tex {
  // Several pictures of one scene in one film: each needs names of its own.
  if (prefix) data = { ...data, objects: data.objects.map((o) => ({ ...o, id: prefix + o.id })) };
  if (data.objects.length === 0) {
    if (data.environment && !data.clay && !data.pass && (data.environment.backdrop ?? !data.transparent)) {
      const env = illumination(data.environment, `${id}.environment`);
      return environmentView(env.map, { id, ...data.camera, exposure: data.exposure, intensity: env.intensity * (data.ambient?.intensity ?? 1) });
    }
    // Nothing to draw yet: a clear picture, so the first look at an empty scene is not an error.
    return image("fn image(uv: vec2f) -> vec4f { return vec4f(0.0); }", { id });
  }
  const cam = data.camera;
  const traced = data.engine === "pathtrace";
  const options: StageOptions = {
    id, primaryPasses,
    camera: { ...cam, target: cam.target as V3 },
    render: traced ? "pathtrace" : "realtime",
  };
  if (data.lighting) options.lighting = data.lighting as StageOptions["lighting"];
  if (data.sun) options.sun = data.sun;
  if (data.ambient) options.ambient = data.ambient;
  if (data.environment && !data.clay && !data.pass) {
    options.environment = illumination(data.environment, `${id}.environment`);
    options.backdrop = data.environment.backdrop ?? !data.transparent;
  }
  if (data.ground !== undefined && data.ground !== null) options.ground = data.ground;
  if (data.exposure) options.exposure = data.exposure;
  if (traced) {
    if (data.samples) options.samples = data.samples;
    if (data.bounces) options.bounces = data.bounces;
    if (data.caustics) options.caustics = data.caustics;
    if (data.sensorResponse) options.sensorResponse = data.sensorResponse;
    if (data.indirectClamp != null) options.clamp = data.indirectClamp;
    if (data.adaptiveThreshold != null) options.adaptive = data.adaptiveThreshold === 0 ? false : { threshold: data.adaptiveThreshold };
    if (data.denoiseStrength != null) options.denoise = data.denoiseStrength === 0 ? false : { strength: data.denoiseStrength };
    if (data.shutter) options.shutter = data.shutter;
    if (data.rollingReadout) {
      options.rollingReadout = data.rollingReadout;
      options.readoutBands = data.readoutBands ?? 32;
    }
    if (data.fog) options.fog = data.fog;
  }
  if (data.lens?.bloom) options.glow = { strength: data.lens.bloom * 1.5 };
  if (data.clay) options.lighting = "soft";
  const sheet = sheetOf(data, id);
  if (sheet) options.images = sheet.atlas;
  // Match the object ID's center sample. MSAA would mix the attributes
  // of unrelated objects near an edge, including depths in meters.
  if (data.pass) Object.assign(options, { pass: data.pass, render: "realtime", tonemap: false, shadows: false, glow: false, ground: false, msaa: 1 });
  return stage(objectsOf(data, sheet), options);
}

/** A picture over a plain color. */
function onColor(shot: Tex, color: string, id: string): Tex {
  return image(`struct Params { back: vec3f }
var shot: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let s = sample(shot, uv);
    return vec4f(p.back * (1.0 - s.a) + s.rgb, 1.0);
}`, { id, bind: { shot }, params: { back: rgb(color) } });
}

/** What a lens and sensor add to a finished picture: darker corners, grain. */
function throughLens(picture: Tex, lens: Lowered["lens"], id = "scene.lens"): Tex {
  if (!lens || !(lens.vignette || lens.grain || lens.distortion || lens.dispersion || lens.balance)) return picture;
  return image(`struct Params { vignette: f32, grain: f32, distortion: f32, dispersion: f32, red: f32, green: f32, blue: f32 }
var picture: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let axis = uv - 0.5;
    let aspect = sw.resolution.x / sw.resolution.y;
    let norm = axis * vec2f(aspect, 1.0);
    let r2 = 4.0 * dot(norm, norm) / (aspect * aspect + 1.0);
    let at = uv + axis * (r2 * p.distortion);
    var s = sample(picture, at);
    if (p.dispersion != 0.0) {
        let shift = axis * (r2 * p.dispersion);
        s.r = sample(picture, at + shift).r;
        s.b = sample(picture, at - shift).b;
    }
    // Fall-off toward the corners, as the fourth power of the cosine of the angle off the axis.
    let d = (uv - 0.5) * vec2f(sw.resolution.x / sw.resolution.y, 1.0);
    let c = 1.0 / (1.0 + dot(d, d) * 1.6);
    var rgb = s.rgb * vec3f(p.red, p.green, p.blue) * mix(1.0, c * c, p.vignette);
    // Grain: finer than a pixel is not seen, so it is per pixel; stronger in the mid-tones, different in each channel a little.
    let px = floor(uv * sw.resolution);
    let n = vec3f(hash21(px + 17.0 * floor(t * 24.0)), hash21(px + 31.7), hash21(px + 59.3)) - 0.5;
    let mid = 4.0 * luma(rgb) * (1.0 - min(luma(rgb), 1.0));
    rgb += (n.x * 0.75 + n * 0.25) * p.grain * 0.12 * (0.35 + 0.65 * mid);
    return vec4f(max(rgb, vec3f(0.0)), s.a);
}`, { id, bind: { picture }, params: {
  vignette: lens.vignette ?? 0, grain: lens.grain ?? 0, distortion: lens.distortion ?? 0, dispersion: lens.dispersion ?? 0,
  red: lens.balance?.[0] ?? 1, green: lens.balance?.[1] ?? 1, blue: lens.balance?.[2] ?? 1
} });
}

/**
 * A scene as a layer of a film: its picture from one of its cameras, clear where nothing is, the
 * film's size and length. Paths are relative to the calling script.
 *
 *   const room = world("./room.scene.json", { camera: "door" });
 */
export function world(src: string, view: View = {}): Tex {
  const film = videoInfo();
  const data = read(src, { transparent: true, ...view, size: film.size, duration: film.duration, fps: film.fps });
  const shot = draw(data, `scene:${src.replace(/^\.\//, "").replace(/\.scene\.json$/, "")}`);
  return data.transparent ? shot : onColor(shot, data.background, "scene.out");
}

/** The native renderer's output and local-to-draw transforms, retained so
 * custom passes can reuse the exact same camera and mesh buffers. */
export function nativeLayer(source: string | Operation[], view: View = {}) {
  const { size, duration, fps } = videoInfo();
  const opts = { ...view, size, duration, fps };
  // Inline drivers and physics need the containing film's clock before
  // placement, as well as the camera and renderer after placement.
  const data: Lowered = typeof source === "string" ? read(source, opts)
    : JSON.parse(__sw.inlineScene(JSON.stringify([...source, { op: "render", size, duration, fps }]),
        scriptStack()[0]?.file ?? "", JSON.stringify(opts)));
  if (!data.objects.length) throw new Error("A native layer needs at least one visible shape");
  const id = uid("world");
  const stage = draw(data, id, id);
  const picture = data.transparent || data.pass ? stage : onColor(stage, data.background, id + ".out");
  return {
    stage, picture,
    finish: (texture: Tex) => throughLens(texture, data.lens, uid(id + ".lens")),
    objects: data.objects.map(o => ({ path: o.id.slice(1), name: id + o.id, size: o.size, matrix: o.matrix })),
  };
}

/** A film of one scene alone: what `sw view`, `sw render` and `sw frame` show for a scene file. */
export function sceneFilm(src: string, view: View & { size?: [number, number] } = {}, linear = false): object {
  const data = read(src, view);
  return video({ size: data.size, fps: data.fps, duration: data.duration }, () => {
    const shot = draw(data, "scene", "", linear);
    if (linear && data.objects.length > 0) {
      // Keep the trace guides reachable for independent readback from the same render.
      // Use texel loads to preserve premultiplication, HDR and exact subpixel samples.
      const parts = passes(shot);
      return image(`var beauty: texture_2d<f32>;
var guide: texture_2d<f32>;
var tint: texture_2d<f32>;
var velocity: texture_2d<f32>;
var surface_data: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(beauty)));
    return texel(beauty, px);
}`, { id: "scene.linear", bind: { beauty: parts.color, guide: parts.primary!.normal, tint: parts.primary!.color, velocity: parts.motion, surface_data: parts.primary!.properties } });
    }
    return data.transparent ? shot : throughLens(onColor(shot, data.background, "scene.out"), data.lens);
  });
}

/**
 * Several looks at one scene in one picture, each captioned: what `sw view --looks` shows. Looks
 * are camera names or the fixed ones ("front", "right", "top", "persp"…).
 */
export function sceneSheet(src: string, looks: string[], view: View & { size?: [number, number]; cameras?: string[] } = {}): object {
  const { cameras = [], ...rest } = view;
  const all = looks.map((name) => ({ name, data: read(src, { ...rest, ...(cameras.includes(name) ? { camera: name } : { look: name }) }) }));
  const cols = Math.ceil(Math.sqrt(all.length)), rows = Math.ceil(all.length / cols);
  const [w, h] = all[0].data.size;
  return video({ size: [w, h], fps: all[0].data.fps, duration: all[0].data.duration }, () => {
    const shots = all.map(({ name, data }) => draw(data, `scene.${name}`, `${name}:`));
    const names = shots.map((_, k) => `s${k}`);
    const bind: Record<string, Tex> = {};
    shots.forEach((s, k) => (bind[names[k]] = s));
    const grid = image(`struct Params { back: vec3f }
${names.map((n) => `var ${n}: texture_2d<f32>;`).join("\n")}
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let cell = vec2f(${cols}.0, ${rows}.0);
    let at = uv * cell;
    let k = i32(floor(at.y)) * ${cols} + i32(floor(at.x));
    let f = fract(at);
    // Each picture keeps its shape inside its cell.
    let q = (f - 0.5) / vec2f(${Math.min(1, cols / rows).toFixed(6)}, ${Math.min(1, rows / cols).toFixed(6)}) + 0.5;
    var s = vec4f(0.0);
    let shown = q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0;
${names.map((n, k) => `    if (k == ${k} && shown) { s = sample(${n}, q); }`).join("\n")}
    let edge = step(f.x * cell.x, 0.004) + step(f.y * cell.y, 0.006);
    var c = p.back * (1.0 - s.a) + s.rgb;
    if (!shown || k >= ${all.length}) { c = vec3f(0.16); }
    return vec4f(mix(c, vec3f(0.08), min(edge, 1.0) * 0.6), 1.0);
}`, { id: "scene.grid", bind, params: { back: rgb(all[0].data.background) } });
    const size = Math.max(16, Math.round(h / rows / 16));
    // Captions on plates of their own, so they read over any picture.
    const labels = vector(all.flatMap(({ name }, k) => {
      const at: [number, number] = [(k % cols) * (w / cols) + size * 0.5, Math.floor(k / cols) * (h / rows) + size * 0.4];
      const box = measure(name, { size, weight: 700 });
      return [
        rect({ size: [box.width + size * 0.8, box.height + size * 0.3], at, color: "#14171c", radius: size * 0.25, lint: false }),
        text(name, { size, weight: 700, color: "#ffffff", at: [at[0] + size * 0.4, at[1] + size * 0.15], lint: false }),
      ];
    }), { id: "scene.labels" });
    return image(`var grid: texture_2d<f32>;
var labels: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let g = sample(grid, uv);
    let l = sample(labels, uv);
    return vec4f(g.rgb * (1.0 - l.a) + l.rgb, 1.0);
}`, { id: "scene.sheet", bind: { grid, labels } });
  });
}

function base64(bytes: Uint8Array): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const parts: string[] = [];
  let line = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    line += abc[(n >> 18) & 63] + abc[(n >> 12) & 63] + (i + 1 < bytes.length ? abc[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? abc[n & 63] : "=");
    if (line.length > 65536) { parts.push(line); line = ""; }
  }
  parts.push(line);
  return parts.join("");
}

/**
 * A scene's geometry and materials as they stand at rest, handed to the engine to write as a
 * .glb file (`sw export room.scene.json -o room.glb`): one vertex buffer per part, shared by its copies.
 */
export function sceneExport(src: string): object {
  const data = read(src, { rest: true });
  return video({ size: [16, 16], fps: 1, duration: 1 }, () => {
    const chunks: Uint8Array[] = [];
    let offset = 0;
    const put = (arr: Float32Array | Uint32Array) => { const at = offset; chunks.push(new Uint8Array(arr.buffer)); offset += arr.byteLength; return { offset: at, length: arr.length }; };
    const parts: object[] = [];
    for (const obj of objectsOf({ ...data, clay: false })) {
      const o = obj.options;
      const pieces = obj.parts ?? [{ mesh: obj.mesh, name: o.id ?? "object", color: undefined, metallic: undefined, roughness: undefined, emissive: undefined, transmission: undefined }];
      pieces.forEach((piece, k) => {
        const v = piece.mesh.vertices, n = v.length / 8;
        const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
          pos[i * 3] = v[i * 8]; pos[i * 3 + 1] = v[i * 8 + 1]; pos[i * 3 + 2] = v[i * 8 + 2];
          nrm[i * 3] = v[i * 8 + 4]; nrm[i * 3 + 1] = v[i * 8 + 5]; nrm[i * 3 + 2] = v[i * 8 + 6];
          uv[i * 2] = v[i * 8 + 3]; uv[i * 2 + 1] = v[i * 8 + 7];
        }
        const still = (s: unknown) => (typeof s === "number" || Array.isArray(s) ? s : undefined);
        parts.push({
          name: obj.parts && obj.parts.length > 1 ? `${o.id}:${piece.name ?? k}` : o.id,
          base: o.material ?? null,
          instances: o.instances, instanceScale: o.instances ? o.scale : undefined,
          color: typeof o.color === "string" || Array.isArray(o.color) ? rgb(o.color as string) : piece.color ?? null,
          metallic: still(o.metallic) ?? piece.metallic ?? null, roughness: still(o.roughness) ?? piece.roughness ?? null,
          emissive: still(o.emissive) ?? piece.emissive ?? null, transmission: still(o.transmission) ?? piece.transmission ?? null,
          position: put(pos), normal: put(nrm), uv: put(uv), index: put(Uint32Array.from(piece.mesh.indices)),
        });
      });
    }
    const all = new Uint8Array(offset);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    __sw.emit("scene.json", JSON.stringify({ parts }));
    __sw.emit("scene.bin", base64(all));
    return image("fn image(uv: vec2f) -> vec4f { return vec4f(0.0, 0.0, 0.0, 1.0); }", { id: "export" });
  });
}

// Materials for the room: procedural surface() shaders, one function per material.
// Every shader works in meters on the surface's world position (`pt.world`) or the element's
// own space (`pt.local`), so detail stays the same size whatever the shape. Each returns a full
// kernel (helpers included), because every object's shader is compiled on its own.
import { rgb, type ColorInput, type Kernel } from "scenewright/std";

const v3 = (c: ColorInput) => {
  const [r, g, b] = rgb(c);
  return `vec3f(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};
const kernel = (code: string): Kernel => ({ code });

// Shared helpers: 3D value noise with a few octaves, and bump mapping from a height function.
const LIB = /* wgsl */ `
fn m_hash(p: vec3f) -> f32 {
    let q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
    let r = q + dot(q, q.yxz + 33.33);
    return fract((r.x + r.y) * r.z);
}
fn m_noise(p: vec3f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(m_hash(i), m_hash(i + vec3f(1.0, 0.0, 0.0)), u.x),
                   mix(m_hash(i + vec3f(0.0, 1.0, 0.0)), m_hash(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y),
               mix(mix(m_hash(i + vec3f(0.0, 0.0, 1.0)), m_hash(i + vec3f(1.0, 0.0, 1.0)), u.x),
                   mix(m_hash(i + vec3f(0.0, 1.0, 1.0)), m_hash(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
fn m_fbm(p: vec3f, octaves: i32) -> f32 {
    var sum = 0.0;
    var amp = 0.5;
    var q = p;
    for (var k = 0; k < octaves; k++) {
        sum += amp * m_noise(q);
        q = q * 2.03 + vec3f(1.7, 9.2, 3.1);
        amp *= 0.5;
    }
    return sum;
}
/// Tilt a normal by the slope of a height field: \`g\` is the height's gradient in world units.
fn m_bump(n: vec3f, g: vec3f, strength: f32) -> vec3f {
    let along = g - n * dot(g, n);
    return normalize(n - along * strength);
}
`;

/** Oak floorboards: staggered planks, grain along their length, darker seams, worn varnish. */
export function oakFloor(): Kernel {
  return kernel(`${LIB}
fn floor_height(p: vec3f) -> f32 {
    let w = 0.142;
    let row = floor(p.z / w);
    let shift = m_hash(vec3f(row, 3.0, 7.0)) * 1.4;
    let len = 1.2 + m_hash(vec3f(row, 11.0, 2.0)) * 0.6;
    let u = fract((p.x + shift) / len) * len;
    let v = fract(p.z / w) * w;
    let seam = min(min(u, len - u), min(v, w - v));
    let groove = smoothstep(0.0, 0.0016, seam);
    let grain = m_fbm(vec3f(p.x * 6.0, p.z * 140.0, row * 3.1), 4);
    return groove * 0.6 + grain * 0.04;
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let w = 0.142;
    let row = floor(p.z / w);
    let shift = m_hash(vec3f(row, 3.0, 7.0)) * 1.4;
    let len = 1.2 + m_hash(vec3f(row, 11.0, 2.0)) * 0.6;
    let col = floor((p.x + shift) / len);
    let id = m_hash(vec3f(row, col, 5.0));
    let u = fract((p.x + shift) / len) * len;
    let v = fract(p.z / w) * w;
    let seam = min(min(u, len - u), min(v, w - v));
    // Grain: long streaks along the plank, slow rings, and a few darker figure lines.
    let streak = m_fbm(vec3f(p.x * 2.2 + id * 40.0, p.z * 160.0, id * 9.0), 5);
    let rings = sin((p.z * 90.0 + m_fbm(vec3f(p.x * 1.3, p.z * 7.0, id * 5.0), 3) * 9.0 + id * 30.0)) * 0.5 + 0.5;
    let figure = smoothstep(0.62, 0.8, m_fbm(vec3f(p.x * 0.8 + id * 13.0, p.z * 45.0, 1.0), 3));
    let light = vec3f(0.53, 0.33, 0.17);
    let dark = vec3f(0.27, 0.15, 0.07);
    var c = mix(dark, light, clamp(streak * 1.1 + rings * 0.25 - figure * 0.3, 0.0, 1.0));
    // Each plank was cut from a different board: its own tone.
    c *= 0.78 + 0.4 * id;
    c = mix(c, c * vec3f(1.05, 0.95, 0.85), m_hash(vec3f(row, col, 9.0)));
    // Seams are dark and catch dust.
    c *= mix(0.25, 1.0, smoothstep(0.0, 0.0018, seam));
    s.color = c;
    // Varnish: glossy, dulled where feet walk (a broad patch) and in the seams.
    let wear = m_fbm(vec3f(p.x * 0.7, 0.0, p.z * 0.7), 3);
    s.roughness = mix(0.18, 0.5, smoothstep(0.35, 0.75, wear)) + (1.0 - smoothstep(0.0, 0.002, seam)) * 0.4;
    s.metallic = 0.0;
    let e = 0.0006;
    let h = floor_height(p);
    let g = vec3f(floor_height(p + vec3f(e, 0.0, 0.0)) - h, 0.0, floor_height(p + vec3f(0.0, 0.0, e)) - h) / e;
    s.normal = m_bump(s.normal, g, 0.0035);
    return s;
}`);
}

/** Lime plaster: a soft painted wall with slow cloudy variation and a fine trowelled texture. */
export function plaster(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn wall_height(p: vec3f) -> f32 {
    return m_fbm(p * 9.0, 4) * 0.6 + m_fbm(p * 70.0, 2) * 0.15;
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let cloud = m_fbm(p * 1.6, 4);
    s.color = ${v3(color)} * (0.9 + 0.16 * cloud) * (0.97 + 0.06 * m_fbm(p * 25.0, 2));
    s.roughness = 0.88;
    s.metallic = 0.0;
    let e = 0.0015;
    let h = wall_height(p);
    let g = vec3f(wall_height(p + vec3f(e, 0.0, 0.0)) - h, wall_height(p + vec3f(0.0, e, 0.0)) - h, wall_height(p + vec3f(0.0, 0.0, e)) - h) / e;
    s.normal = m_bump(s.normal, g, 0.0016);
    return s;
}`);
}

/** Satin paint on woodwork (skirting, window frame): smooth with a faint brush texture. */
export function satinPaint(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    s.color = ${v3(color)} * (0.97 + 0.05 * m_fbm(p * 30.0, 3));
    s.roughness = 0.32 + 0.1 * m_fbm(p * vec3f(200.0, 8.0, 200.0), 3);
    s.metallic = 0.0;
    return s;
}`);
}

/**
 * Woven upholstery (a heavy linen): a fine weave in the color, slubs along the threads, soft puckers,
 * slow color drift, and the soft bright rim fabric has at grazing angles.
 */
export function upholstery(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let slub = m_fbm(vec3f(p.x * 240.0, p.y * 30.0, p.z * 240.0), 3);
    let drift = m_fbm(p * 4.0, 3);
    var c = ${v3(color)} * (0.84 + 0.22 * drift) * (0.88 + 0.22 * slub);
    // Sheen: woven fabric scatters light back toward a grazing viewer.
    let ndv = abs(dot(normalize(s.normal), normalize(pt.view)));
    c *= 1.0 + 0.45 * pow(1.0 - ndv, 3.0);
    // The weave itself (2.4 mm) is smaller than a pixel at any normal distance, so it is left out:
    // as a bump it was noise no denoiser removes, as color it aliased into a regular dot grid.
    s.color = c;
    s.roughness = 0.92;
    s.metallic = 0.0;
    // Only shapes larger than a pixel bend the light: soft puckers in the stuffing.
    let e = 0.004;
    let pucker = m_fbm(p * 18.0, 3);
    let g = vec3f(m_fbm((p + vec3f(e, 0.0, 0.0)) * 18.0, 3) - pucker, m_fbm((p + vec3f(0.0, e, 0.0)) * 18.0, 3) - pucker, m_fbm((p + vec3f(0.0, 0.0, e)) * 18.0, 3) - pucker) / e;
    s.normal = m_bump(s.normal, g, 0.004);
    return s;
}`);
}

/**
 * Oiled wood for furniture. `along` is the direction the grain runs in the element's own space
 * (0 = x, 1 = y, 2 = z); rings wrap around it.
 */
export function wood(color: ColorInput, along: 0 | 1 | 2 = 1): Kernel {
  const swiz = ["p.yzx", "p.xzy", "p.xyz"][along];
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let q = ${swiz};
    // q.z runs along the grain; rings are distance from a wandering center line.
    let wander = vec2f(m_fbm(vec3f(q.z * 1.5, 1.0, 0.0), 3), m_fbm(vec3f(q.z * 1.5, 7.0, 0.0), 3)) * 0.08;
    let r = length(q.xy + vec2f(0.21, -0.37) + wander);
    // Growth rings ~2.5 cm apart, unevenly, and only a little darker: real wood under a finish
    // is a low-contrast figure, not stripes (the old 2× swing every 18 mm read as painted lines).
    let rings = fract(r * 40.0 + m_fbm(q * vec3f(9.0, 9.0, 1.5), 4) * 2.4);
    let late = smoothstep(0.5, 0.95, rings) * (0.6 + 0.4 * m_fbm(q * vec3f(3.0, 3.0, 0.4), 2));
    let pores = m_fbm(q * vec3f(500.0, 500.0, 20.0), 2);
    let tone = 0.92 + 0.16 * m_fbm(q * vec3f(4.0, 4.0, 0.8), 3);
    var c = ${v3(color)} * tone * mix(1.06, 0.8, late) * (0.94 + 0.12 * pores);
    s.color = c;
    s.roughness = 0.34 + 0.18 * late;
    s.metallic = 0.0;
    return s;
}`);
}

/** Glazed stoneware: glossy glaze with flecks of iron and a slightly darker unglazed foot. */
export function stoneware(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let flecks = smoothstep(0.82, 0.9, m_noise(p * 900.0));
    var c = ${v3(color)} * (0.94 + 0.08 * m_fbm(p * 60.0, 3));
    c = mix(c, vec3f(0.22, 0.14, 0.09), flecks * 0.7);
    s.color = c;
    s.roughness = 0.06 + 0.04 * m_fbm(p * 200.0, 2);
    s.metallic = 0.0;
    return s;
}`);
}

/** Book cloth: a fine woven cover, rubbed lighter at the edges and corners. */
export function bookCloth(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let k = 6.2831853 / 0.0007;
    let weave = sin(p.x * k) * sin(p.z * k) * 0.5 + 0.5;
    let edge = max(smoothstep(0.1, 0.11, abs(p.x)), smoothstep(0.07, 0.08, abs(p.z)));
    var c = ${v3(color)} * (0.85 + 0.15 * weave) * (0.92 + 0.12 * m_fbm(p * 80.0, 3));
    c = mix(c, c * 1.5 + vec3f(0.04), edge * 0.6);
    s.color = c;
    s.roughness = 0.78;
    s.metallic = 0.0;
    return s;
}`);
}

/** The edges of a book's pages: cream paper in thin layers. */
export function pageEdges(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let layers = sin(p.y * 6.2831853 / 0.00025) * 0.5 + 0.5;
    s.color = ${v3(color)} * (0.86 + 0.1 * layers) * (0.95 + 0.08 * m_fbm(p * 120.0, 2));
    s.roughness = 0.9;
    s.metallic = 0.0;
    return s;
}`);
}

/**
 * A leaf (the plant's leaves are flattened ellipsoids: long along y, wide along z, thin along x):
 * a pale midrib, side veins, darker toward the base, waxy.
 */
export function leaf(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    // Leaves are separate pieces welded into one plant: their coordinates are the plant's, so the
    // veins follow the leaf's own shading normal and surface position instead.
    let p = pt.world;
    let mottled = m_fbm(p * 40.0, 4);
    let veins = smoothstep(0.85, 1.0, sin((p.x + p.z) * 180.0 + p.y * 260.0 + mottled * 4.0) * 0.5 + 0.5);
    var c = ${v3(color)} * (0.75 + 0.45 * mottled);
    c = mix(c, c * vec3f(1.5, 1.6, 1.1), veins * 0.35);
    s.color = c;
    s.roughness = 0.38;
    s.metallic = 0.0;
    return s;
}`);
}

/** Terracotta: rough fired clay with grog specks and uneven firing. */
export function terracotta(color: ColorInput): Kernel {
  return kernel(`${LIB}
fn clay_height(p: vec3f) -> f32 {
    return m_fbm(p * 220.0, 3);
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let fire = m_fbm(p * 7.0, 4);
    let grog = smoothstep(0.78, 0.86, m_noise(p * 700.0));
    var c = ${v3(color)} * (0.78 + 0.35 * fire);
    c = mix(c, vec3f(0.55, 0.45, 0.36), grog * 0.6);
    s.color = c;
    s.roughness = 0.93;
    s.metallic = 0.0;
    let e = 0.0004;
    let h = clay_height(p);
    let g = vec3f(clay_height(p + vec3f(e, 0.0, 0.0)) - h, clay_height(p + vec3f(0.0, e, 0.0)) - h, clay_height(p + vec3f(0.0, 0.0, e)) - h) / e;
    s.normal = m_bump(s.normal, g, 0.0004);
    return s;
}`);
}

/** Damp potting soil. */
export function soil(): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let crumbs = m_fbm(p * 400.0, 3);
    s.color = vec3f(0.045, 0.03, 0.02) * (0.6 + 0.8 * crumbs);
    s.roughness = 0.95;
    s.metallic = 0.0;
    return s;
}`);
}

/** Brushed brass: fine streaks along the part's length (y), a little tarnish. */
export function brass(): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let brushed = m_fbm(vec3f(p.x * 2000.0, p.y * 6.0, p.z * 2000.0), 2);
    let tarnish = smoothstep(0.55, 0.8, m_fbm(p * 9.0, 4));
    s.color = mix(vec3f(0.86, 0.62, 0.32), vec3f(0.5, 0.36, 0.2), tarnish * 0.5);
    s.metallic = 1.0;
    s.roughness = 0.22 + 0.16 * brushed + 0.15 * tarnish;
    return s;
}`);
}

/** A linen lamp shade, lit from inside: the weave shows as the light passes through it. */
export function lampShade(color: ColorInput, glow: number): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let k = 6.2831853 / 0.0012;
    let weave = (sin(p.y * k) * 0.5 + 0.5) * (sin((p.x + p.z) * k) * 0.5 + 0.5);
    let slub = m_fbm(vec3f(p.x * 300.0, p.y * 40.0, p.z * 300.0), 3);
    let c = ${v3(color)};
    s.color = c * (0.9 + 0.15 * slub);
    // Light through linen from a warm bulb: tinted amber, not the linen's own color.
    s.emissive = c * vec3f(1.0, 0.74, 0.45) * ${glow.toFixed(3)} * (0.75 + 0.25 * weave) * (0.85 + 0.3 * slub);
    s.roughness = 0.9;
    s.metallic = 0.0;
    return s;
}`);
}

/**
 * A wool rug: a woven pattern (border bands, a field of diamonds), tufted pile you can feel in the
 * light, and soft wear. The rug lies flat; its own space has x and z across it.
 */
export function rug(field: ColorInput, motif: ColorInput, border: ColorInput, size: [number, number]): Kernel {
  return kernel(`${LIB}
fn pile(p: vec3f) -> f32 {
    return m_noise(p * vec3f(900.0, 0.0, 900.0)) * 0.7 + m_fbm(p * 60.0, 2) * 0.3;
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let half = vec2f(${(size[0] / 2).toFixed(4)}, ${(size[1] / 2).toFixed(4)});
    let q = p.xz;
    // Distance in from the edge: bands near the border.
    let inward = min(half.x - abs(q.x), half.y - abs(q.y));
    var c = ${v3(field)};
    let band = step(0.06, inward) * (1.0 - step(0.17, inward));
    let thin = step(0.2, inward) * (1.0 - step(0.225, inward));
    // A field of diamonds, each with a small cross inside.
    let cell = vec2f(0.24, 0.32);
    let g = (fract(q / cell) - 0.5) * cell;
    let diamond = abs(g.x) / cell.x + abs(g.y) / cell.y;
    let ring = step(0.32, diamond) * (1.0 - step(0.4, diamond));
    let cross = step(abs(g.x), 0.012) * step(abs(g.y), 0.06) + step(abs(g.y), 0.012) * step(abs(g.x), 0.05);
    if (inward > 0.25) { c = mix(c, ${v3(motif)}, clamp(ring + cross, 0.0, 1.0)); }
    c = mix(c, ${v3(border)}, band);
    c = mix(c, ${v3(motif)}, thin);
    if (inward < 0.06) { c = ${v3(border)} * 0.8; }
    // Hand-dyed wool: abrash (slow tone shifts) and fibre-level speckle.
    c *= 0.8 + 0.3 * m_fbm(vec3f(q.x * 3.0, 0.0, q.y * 12.0), 3);
    c *= 0.85 + 0.3 * m_noise(p * 1200.0);
    s.color = c;
    s.roughness = 1.0;
    s.metallic = 0.0;
    let e = 0.0004;
    let h = pile(p);
    let gr = vec3f(pile(p + vec3f(e, 0.0, 0.0)) - h, 0.0, pile(p + vec3f(0.0, 0.0, e)) - h) / e;
    s.normal = m_bump(s.normal, gr, 0.00035);
    return s;
}`);
}

/**
 * An oil painting of a coastline at dusk, made of horizontal bands broken by brush strokes.
 * The canvas faces +z in its own space; x and y run across it.
 */
export function painting(size: [number, number]): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let uv = vec2f(pt.local.x / ${size[0].toFixed(4)} + 0.5, pt.local.y / ${size[1].toFixed(4)} + 0.5);
    let stroke = m_fbm(vec3f(uv.x * 30.0, uv.y * 120.0, 0.0), 4);
    let y = uv.y + (stroke - 0.5) * 0.05;
    let sky = mix(vec3f(0.62, 0.38, 0.22), vec3f(0.18, 0.24, 0.42), smoothstep(0.55, 1.0, y));
    let sea = mix(vec3f(0.05, 0.1, 0.16), vec3f(0.2, 0.28, 0.33), smoothstep(0.2, 0.42, y));
    let headland = smoothstep(0.02, 0.0, y - 0.45 - 0.12 * smoothstep(0.55, 0.15, uv.x) - 0.03 * m_fbm(vec3f(uv.x * 9.0, 2.0, 0.0), 3));
    var c = select(sky, sea, y < 0.44);
    c = mix(c, vec3f(0.07, 0.06, 0.05), headland * step(uv.x, 0.62));
    c *= 0.85 + 0.3 * stroke;
    // The sun's reflection on the water.
    c += vec3f(0.6, 0.35, 0.15) * smoothstep(0.03, 0.0, abs(uv.x - 0.72)) * step(y, 0.43) * stroke;
    s.color = c;
    s.roughness = 0.45 + 0.3 * stroke;
    s.metallic = 0.0;
    return s;
}`);
}

/**
 * Scenewright reference renderer: a path tracer, written as library code.
 *
 * The engine knows nothing about ray tracing. This file uses three general things the core
 * provides — `image` kernels that run many samples per frame, `live` buffers of keyframed
 * values, and `traceMeshes()` (bounding volume hierarchies as buffers) — and the WGSL below does
 * the rest: ray/scene intersection, materials, light transport, a thin-lens camera, fog.
 * `stage(objects, { render: "pathtrace" })` calls into here. Copy it, change it, or write a
 * different integrator on the same nodes.
 *
 * What is physically based: energy-conserving diffuse + GGX surfaces, metals, glass with
 * refraction, soft sun shadows, light bouncing between objects, emissive objects that really
 * light the scene, depth of field, motion blur (the shutter), and participating fog.
 */
import { buffer, compute, derive, hardwareRays, image, layerOf, traceMeshes, type Buf, type Kernel, type LiveGroup, type Signal, type Tex } from "scenewright";
import type { Spectrum, SensorResponse } from "scenewright/scene";

type V3 = [number, number, number];

/** One thing to trace: a mesh with a transform and a material. Models contribute one per material. */
export interface TraceItem {
  name: string;
  /** Object index (1-based), shared by the parts of one object. */
  index: number;
  mesh: { vertices: number[]; indices: number[]; bounds: [V3, V3] };
  position: V3;
  offset: Signal;
  rotate: Signal;
  scale: Signal;
  color: Signal;
  emissive: Signal;
  metallic: Signal;
  roughness: Signal;
  transmission: Signal;
  /** 0 to 1: light passing through a thin surface to light its far side. */
  translucency?: Signal;
  /** Meters light travels inside the body between changes of direction (0: it does not go in). */
  scatter?: number;
  ior: number;
  visible: Signal;
  castShadow: boolean;
  /** Whether it may give off light (its `emissive` is not always zero): such objects are sampled directly. */
  light: boolean;
  /** WGSL defining `fn surface(pt: SurfacePoint, base: Surface) -> Surface`. */
  shader?: string;
  /**
   * A mesh whose vertices GPU code rewrites every frame (blend shapes, simulations): the buffer
   * it writes (`struct MeshVertex { pos_u: vec4f, normal_v: vec4f }`, one per mesh vertex), and
   * `pad`, the most any vertex moves from `mesh` in meters. The tracer rebuilds the mesh's
   * triangles from it each frame.
   */
  live?: Buf;
  pad?: number;
}

export interface FogOptions {
  /** How thick: the chance per meter that light is scattered. 0.02 is a light haze, 0.3 is dense smoke. */
  density: number;
  /** Color of the fog itself (what fraction of light it scatters rather than absorbs). Default near-white. */
  color?: V3;
  /** The fog fills a ball of this radius (meters) around `center`. Default: three times the scene. */
  radius?: number;
  center?: V3;
  /** −1…1: how strongly light keeps going forward when scattered. 0.6 gives visible shafts toward the sun. Default 0.3. */
  anisotropy?: number;
  /** WGSL defining `fn fog_density(p: vec3f, t: f32) -> f32` (0…1, multiplies `density`): clouds, ground mist, smoke. */
  shader?: Kernel;
}

export interface TraceSetup {
  sensorResponse?: SensorResponse;
  sunSpectrum?: Spectrum;
  primaryPasses?: boolean;
  caustics?: { radius: number; photons?: number };
  id: string;
  size: [number, number];
  items: TraceItem[];
  /** Camera and light values shared with the real-time stage (cam_*, sun_*, sky_color, ground_color, env, env_intensity). */
  shared: Record<string, Signal>;
  /** Video frame rate, for the motion buffer. */
  fps: number;
  /** Trace at this fraction of the video's resolution (0.5 = a quarter of the pixels) and scale the result up. */
  resolution: number;
  floor: { mode: 0 | 1 | 2 | 3; color: V3; roughness: number; metallic: number; radius: number; center: V3 };
  sceneCenter: V3;
  sceneRadius: number;
  samples: number;
  bounces: number;
  shutter: number;
  rollingReadout: number;
  readoutBands: number;
  /** Angular radius of the sun in degrees: bigger = softer shadows. */
  sunSize: number;
  lens: { blur: Signal; fnumber: Signal; sensorHeightMm: Signal; blades: Signal; focusPoint: Signal; focusDistance: Signal };
  fog?: FogOptions;
  /** Largest brightness an indirect bounce may contribute (suppresses "fireflies"). 0 = unlimited. */
  clamp: number;
  /** Show the environment behind the objects instead of leaving it transparent. */
  backdrop: boolean;
  /**
   * A panorama (equirectangular, scene-linear) that lights the scene in place of the built-in sky
   * or studio, and the same blurred to what a matte surface facing each direction receives.
   */
  environment?: { map: Tex; soft: Tex; cdf?: Tex };
  /** A sheet of pictures surface() hooks read with scene_image(rect, uv). */
  images?: Tex;
  denoise: false | { strength: number };
  /**
   * Fast mode: take a fraction of `samples` each frame and reuse earlier frames' samples for the
   * rest (see REPROJECT). Many times quicker; light that changes quickly lags a little.
   */
  fast: boolean;
  /**
   * Stop sampling pixels that are already clean: every pixel gets a quarter of `samples`, and
   * only those still grainier than `threshold` (grain as a share of brightness) get the rest.
   */
  adaptive: false | { threshold: number };
  /** Times of camera cuts: the fast mode starts its history afresh there. */
  cuts?: number[];
}

const results = new Map<string, TraceResult>();

/**
 * The extra pictures a path-traced stage makes besides its color, for your own effects:
 * `guide` (normal + distance), `albedo` (base color + object index) and `motion` (pixels moved
 * since the previous frame). Pass the texture stage() returned.
 */
export function passes(stage: Tex): TraceResult {
  const r = results.get(stage.id);
  if (!r) throw new Error("passes(): this is not a path-traced stage — it needs stage(objects, { render: \"pathtrace\" })");
  return r;
}

/** (For the stage library: remember which final texture belongs to which traced result.) */
export function remember(final: Tex, result: TraceResult): void {
  results.set(final.id, result);
}

export interface TraceResult {
  /** Actual pinhole first-hit buffers, unaffected by denoiser demodulation or specular relays. */
  primary?: { normal: Tex; color: Tex; properties: Tex };
  /** Scene-linear, premultiplied, denoised picture (transparent where nothing is). */
  color: Tex;
  /** rgb = world normal of the first surface, a = its distance (0 = nothing). */
  guide: Tex;
  /** rgb = base color of the first surface, a = object index (0 = nothing). */
  albedo: Tex;
  /** rg = how far the surface moved since the previous frame, in video pixels; b = 1 where valid. */
  motion: Tex;
}

// ---------------------------------------------------------------- WGSL

/** Shared WGSL available to surface() in rasterized and path-traced scenes. */
export const SURFACE_WGSL = /* wgsl */ `
/// Common interface for scene hooks on both the raster and tracing paths. The
/// two derivative vectors span one pixel, in the coordinates indicated. Traced
/// rays use the axes of a projected ray cone, not horizontal/vertical neighbors.
struct SurfacePoint {
    world: vec3f, local: vec3f, normal: vec3f, uv: vec2f, time: f32, view: vec3f,
    worldDx: vec3f, worldDy: vec3f, localDx: vec3f, localDy: vec3f,
    uvDx: vec2f, uvDy: vec2f, footprint: f32,
}
struct Surface {
    color: vec3f, metallic: f32, roughness: f32, emissive: vec3f, normal: vec3f, opacity: f32,
    transmission: f32, ior: f32, translucency: f32, scatter: f32,
    coat: f32, coatRoughness: f32, coatIor: f32, anisotropy: f32, tangent: vec3f,
    conductorEta: vec3f, conductorK: vec3f, absorption: vec3f,
    abbe: f32, filmNm: f32, filmIor: f32, occlusion: f32,
    scattering: vec3f, scatterAnisotropy: f32, coefficientWalk: bool,
}

// Vector spectra fit a packet. A scalar wavelength-dependent parameter
// (such as refractive index) requests three separate propagation walks.
var<private> tr_waves: vec3f = vec3f(610.0, 550.0, 460.0);
var<private> tr_disperse: bool;
var<private> tr_nm: f32 = 587.56;
fn sw_wavelengths() -> vec3f { return tr_waves; }
fn sw_wavelength() -> f32 {
    tr_disperse = true;
    return tr_nm;
}

// The raster view and diagnostic passes use the mean parameters. During a
// path event choose the same substrate for both NEE and continuation.
var<private> sw_lobe_sample: bool;
var<private> sw_lobe_seed: u32;
fn sw_lobe_weight(p: f32, slot: u32) -> f32 {
    if (!sw_lobe_sample) { return p; }
    let h = hash_u32(sw_lobe_seed ^ (slot * 0x9e3779b9u));
    return select(0.0, 1.0, f32(h >> 8u) * (1.0/16777216.0) < p);
}

fn sw_tangent(n: vec3f, dir: vec3f) -> vec3f {
    let t = dir - dot(dir, n) * n;
    if (dot(t, t) > 1e-16) { return normalize(t); }
    return normalize(cross(n, select(vec3f(0.,1.,0.), vec3f(1.,0.,0.), abs(n.y) > 0.95)));
}

fn sw_uv_tangent(n: vec3f, x: vec3f, y: vec3f, du: vec2f, dv: vec2f) -> vec3f {
    let det = du.x * dv.y - du.y * dv.x;
    return sw_tangent(n, (x * dv.y - y * du.y) * sign(det));
}

fn sw_base(color: vec3f, metallic: f32, roughness: f32, emission: vec3f,
    normal: vec3f, opacity: f32, transmission: f32, ior: f32, translucency: f32, scatter: f32) -> Surface {
    var s: Surface;
    s.color = color;
    s.metallic = metallic;
    s.roughness = roughness;
    s.emissive = emission;
    s.normal = normal;
    s.opacity = opacity;
    s.transmission = transmission;
    s.ior = ior;
    s.translucency = translucency;
    s.scatter = scatter;
    s.coatRoughness = 0.1;
    s.coatIor = 1.5;
    s.filmIor = 1.38;
    s.occlusion = 1.0;
    return s;
}

/// Largest singular value of the local coordinate transform, in input units
/// per pixel. Includes changes in direction as well as scale.
fn sw_filter_width(dx: vec3f, dy: vec3f) -> f32 {
    let a = dot(dx, dx);
    let c = dot(dy, dy);
    return sqrt(0.5 * (a + c + length(vec2f(a - c, 2.0*dot(dx,dy)))));
}
/// Box-filter a sinusoid with approximately linear phase. Fade its side
/// lobes beyond the first zero rather than reintroducing faint aliases.
fn sw_wave_axis(delta: f32) -> f32 {
    let half_width = min(abs(delta) * 0.5, 3.14159265);
    if (half_width < 0.001) { return 1.0; }
    return max(0.0, sin(half_width) / half_width);
}
fn sw_wave_filter(dx: f32, dy: f32) -> f32 { return sw_wave_axis(dx) * sw_wave_axis(dy); }
fn sw_wave_filter3(dx: vec3f, dy: vec3f) -> vec3f {
    return vec3f(sw_wave_filter(dx.x, dy.x), sw_wave_filter(dx.y, dy.y), sw_wave_filter(dx.z, dy.z));
}

/// Pixel width in the same units as q. Converge to mean value instead of
/// aliasing when the oscillation frequency crosses the Nyquist limit.
fn filtered_noise2(q: vec2f, width: f32) -> f32 {
    return mix(noise2(q), 0.5, smoothstep(0.35, 1.5, width));
}
fn filtered_noise3(q: vec3f, width: f32) -> f32 {
    return mix(noise3(q), 0.5, smoothstep(0.35, 1.5, width));
}
fn filtered_fbm2(pos: vec2f, width: f32, octaves: i32) -> f32 {
    var q = pos;
    var w = width;
    var sum = 0.0;
    var amp = 0.5;
    for (var i = 0; i < octaves; i++) {
        if (w >= 1.5) { return sum + amp * (1.0 - exp2(f32(i - octaves))); }
        sum += amp * filtered_noise2(q, w);
        q = q * 2.02 + vec2f(13.7, 7.1);
        w *= 2.02;
        amp *= 0.5;
    }
    return sum;
}
fn filtered_fbm3(pos: vec3f, width: f32, octaves: i32) -> f32 {
    var q = pos;
    var w = width;
    var sum = 0.0;
    var amp = 0.5;
    for (var i = 0; i < octaves; i++) {
        if (w >= 1.5) { return sum + amp * (1.0 - exp2(f32(i - octaves))); }
        sum += amp * filtered_noise3(q, w);
        q = q * 2.02 + vec3f(13.7, 7.1, 3.3);
        w *= 2.02;
        amp *= 0.5;
    }
    return sum;
}
/// Approximate the variance of unresolved normal slopes in the squared
/// roughness parameter. This is a compensation model, not another bump map.
fn filtered_roughness(roughness: f32, slope_variance: f32) -> f32 {
    let a = roughness * roughness;
    return sqrt(sqrt(clamp(a * a + max(slope_variance, 0.0), 0.0, 1.0)));
}

/// Keep the mean vector length before normalization so unresolved normal
/// variation can broaden the reflection.
fn sw_normal_slope(data: vec3f, strength: f32, green: f32) -> vec3f {
    let n = data * 2.0 - 1.0;
    let variance = max(0.0, 1.0-length(n)) * strength*strength * 0.25;
    return vec3f(strength*n.xy*vec2f(1.0,green) / max(0.1,n.z), variance);
}
fn sw_uv_slope(pt: SurfacePoint, tangent: vec3f, slope: vec2f) -> vec3f {
    let det = pt.uvDx.x * pt.uvDy.y - pt.uvDx.y * pt.uvDy.x;
    let orientation = dot(cross(pt.worldDx,pt.worldDy),pt.normal) * det;
    let bitangent = cross(pt.normal,tangent) * select(-1.0,1.0,orientation >= 0.0);
    return tangent*slope.x + bitangent*slope.y;
}
fn sw_height_gradient(pt: SurfacePoint, hx: f32, hy: f32) -> vec3f {
    let x = cross(pt.worldDy,pt.normal);
    let y = cross(pt.normal,pt.worldDx);
    let det = dot(pt.worldDx,x);
    if (abs(det) < 1e-18) { return vec3f(0.0); }
    return (hx*x + hy*y)/det;
}

/// Exact unpolarized Fresnel of a conductor relative to the incident medium.
/// eta and k are real and imaginary parts at three sampled wavelengths.
fn conductor_fresnel(cosine: f32, eta: vec3f, k: vec3f) -> vec3f {
    let c = clamp(cosine, 0.0, 1.0);
    let s2 = 1.0 - c*c;
    let u = eta * eta - k * k - s2;
    let v = 2.0 * eta * k;
    let g = sqrt(u*u + v*v);
    let b = 2.0 * c * sqrt(max(0.5 * (g + u), vec3f(0.0)));
    let rs = (g + c*c - b) / max(g + c*c + b, vec3f(1e-12));
    let d = g * (c*c) + s2*s2;
    let rp = rs * ((d - b*s2) / max(d + b*s2, vec3f(1e-12)));
    return clamp(0.5 * (rs + rp), vec3f(0.0), vec3f(1.0));
}
fn sw_metal_reflectance(m: Surface, c: f32) -> vec3f {
    if (any(m.conductorEta > vec3f(0.0))) {
        return conductor_fresnel(c, max(m.conductorEta, vec3f(0.0)), max(m.conductorK, vec3f(0.0)));
    }
    return m.color + (vec3f(1.0) - m.color) * pow(max(1.0 - c, 0.0), 5.0);
}
fn sw_spec_frame(n: vec3f, tangent: vec3f) -> mat3x3f {
    let x = sw_tangent(n, tangent);
    return mat3x3f(x, cross(n, x), n);
}
fn sw_spec_axes(alpha: f32, elongation: f32) -> vec2f {
    let aspect = sqrt(1.0 - 0.99 * min(abs(elongation), 0.99));
    let axes = max(vec2f(0.0025), vec2f(alpha / aspect, alpha * aspect));
    return select(axes, axes.yx, elongation < 0.0);
}
fn sw_spec_ndf(h: vec3f, axes: vec2f) -> f32 {
    let q = vec3f(h.xy / axes, h.z);
    let d = dot(q, q);
    return 1.0 / max(3.14159265 * axes.x * axes.y * d*d, 1e-15);
}
fn sw_spec_lambda(v: vec3f, axes: vec2f) -> f32 {
    let r = v.xy * axes;
    return 0.5 * (sqrt(1.0 + dot(r,r) / max(v.z*v.z, 1e-8)) - 1.0);
}


// Virtual material pages. The descriptor table is stored in unfiltered
// half-float texels. Integers over 1024 use two words to retain every bit.
fn sw_directory(i: u32) -> vec4u {
//IMAGES    let width = textureDimensions(SURFACE_IMAGES).x;
//IMAGES    if (true) { return vec4u(textureLoad(SURFACE_IMAGES, vec2i(vec2u(i % width, i / width)), 0)); }
    return vec4u(0);
}
fn sw_page_word(p: vec2u) -> u32 { return p.x + p.y * 1024u; }
fn sw_page_filter(table: u32, size: vec2u, uv: vec2f) -> vec4f {
    let p = uv * vec2f(size);
    let block = min(vec2u(p), size - 1u) / 126u;
    let page = table + block.y * ((size.x + 125u) / 126u) + block.x;
    let address = vec2f(sw_directory(page).xy * 8u + 1u) + p - vec2f(block * 126u);
//IMAGES    if (true) { return textureSampleLevel(SURFACE_IMAGES, linear_sampler, address / vec2f(textureDimensions(SURFACE_IMAGES)), 0.0); }
    return vec4f(1.0);
}
// Resolve an exact UV boundary to an existing adjacent tile. Samples
// shifted for a texture derivative stay in the central hit's tile.
fn sw_udim_lookup(rect: vec4f, cell: vec2i) -> u32 {
    if (cell.x < 0 || cell.x >= 10 || cell.y < 0 || cell.y >= 100) { return 0xffffffffu; }
    let tile = u32(1001 + cell.x + cell.y * 10);
    var first = u32(rect.x);
    var end = first + u32(rect.y);
    for (var i=0; i<10 && first<end; i++) {
        let middle = (first + end) >> 1u;
        if (sw_directory(middle*18u + 1u).w < tile) { first=middle+1u; } else { end=middle; }
    }
    if (first >= u32(rect.x + rect.y) || sw_directory(first*18u + 1u).w != tile) { return 0xffffffffu; }
    return first;
}
fn sw_mip_anchor(rect: vec4f, uv: vec2f, dx: vec2f, dy: vec2f, levels: f32, anchor: vec2f) -> vec4f {
    var first = u32(rect.x);
    let tiled = rect.z != 0.;
    var cell = floor(anchor);
    if (tiled) {
        first = sw_udim_lookup(rect, vec2i(cell));
        if (first == 0xffffffffu && any(anchor == cell)) {
            let low = ceil(anchor) - 1.;
            let high = cell;
            for (var i=1u; i<4u; i++) {
                cell = select(high, low, (vec2u(i) & vec2u(2,1)) != vec2u(0));
                first = sw_udim_lookup(rect, vec2i(cell));
                if (first != 0xffffffffu) { break; }
            }
        }
        if (first == 0xffffffffu) { return vec4f(1.,0.,1.,1.); }
    }
    let record = first * 18u;
    let shape = sw_directory(record);
    let dims = vec2u(sw_page_word(shape.xy), sw_page_word(shape.zw));
    let extent = vec2f(dims);
    let x = dx * extent;
    let y = dy * extent;
    // Principal axes of the UV footprint in texels, from the eigenvalues of J J^T.
    let a = x.x*x.x + y.x*y.x;
    let b = x.x*x.y + y.x*y.y;
    let c = x.y*x.y + y.y*y.y;
    let disc = length(vec2f(a - c, 2.*b));
    let major = sqrt(max(0., 0.5*(a + c + disc)));
    let minor = sqrt(max(0., 0.5*(a + c - disc)));
    // Limit grazing-angle cost to eight trilinear samples. Widen the minor
    // axis too when capped so the taps never leave gaps in the footprint.
    let width = max(1., max(minor, major * 0.125));
    let taps = i32(clamp(ceil(major / width), 1., 8.));
    let limit = min(levels, f32(sw_directory(record+1u).z));
    let lod = min(limit, log2(width));
    let fine = sw_page_word(sw_directory(record + 1u + u32(floor(lod))).xy);
    let coarse = sw_page_word(sw_directory(record + 1u + u32(ceil(lod))).xy);
    let size0 = max(vec2u(1), dims >> vec2u(u32(floor(lod))));
    let size1 = max(vec2u(1), dims >> vec2u(u32(ceil(lod))));
    var span = vec2f(0.);
    if (taps > 1) {
        let angle = 0.5 * atan2(2.*b, a - c);
        span = vec2f(cos(angle), sin(angle)) * major / extent;
    }
    var sum = vec4f(0.);
    for (var i = 0; i < taps; i++) {
        let q = uv + span * ((f32(i) + 0.5) / f32(taps) - 0.5);
        let local = clamp(q - cell, vec2f(0.), vec2f(1.));
        let coord = select(fract(q), vec2f(local.x, 1.-local.y), tiled);
        var sample_rgb = sw_page_filter(fine, size0, coord);
        if (fract(lod) > 0.001) {
            sample_rgb = mix(sample_rgb, sw_page_filter(coarse, size1, coord), fract(lod));
        }
        sum += sample_rgb;
    }
    return sum / f32(taps);
}
fn sw_mip_image(rect: vec4f, uv: vec2f, dx: vec2f, dy: vec2f, levels: f32) -> vec4f {
    return sw_mip_anchor(rect, uv, dx, dy, levels, uv);
}
`;

// Binary inversion of the spherical map's CDF. Within each cell sample
// uniformly in azimuth and cos(theta), not in equirectangular UV.
const ENVIRONMENT_SAMPLER = /* wgsl */ `
var tr_cdf: texture_2d<f32>;
fn tr_env_range(cell: vec2i) -> vec4f {
    let hi = texel(tr_cdf, cell).rg;
    let lo = vec2f(select(0.0, texel(tr_cdf, cell - vec2i(1, 0)).r, cell.x > 0),
                   select(0.0, texel(tr_cdf, cell - vec2i(0, 1)).g, cell.y > 0));
    return vec4f(lo, hi - lo);
}
fn tr_env_pdf(d: vec3f) -> f32 {
    let uv = vec2f(fract(atan2(d.x, d.z) / 6.2831853 + 0.5), acos(clamp(d.y, -1.0, 1.0)) / 3.14159265);
    let size = vec2i(textureDimensions(tr_cdf));
    let cell = min(vec2i(uv * vec2f(size)), size - vec2i(1));
    let r = tr_env_range(cell);
    let theta = 3.14159265 / f32(size.y);
    let area = 6.2831853 / f32(size.x) * (cos(f32(cell.y) * theta) - cos(f32(cell.y + 1) * theta));
    return r.z * r.w / max(area, 1e-12);
}
fn tr_env_dir(u: vec2f) -> vec3f {
    let size = vec2i(textureDimensions(tr_cdf));
    var lo = vec2i(0);
    var hi = size - vec2i(1);
    while (lo.y < hi.y) {
        let k = (lo.y + hi.y) / 2;
        if (texel(tr_cdf, vec2i(0, k)).g <= u.y) { lo.y = k + 1; } else { hi.y = k; }
    }
    while (lo.x < hi.x) {
        let k = (lo.x + hi.x) / 2;
        if (texel(tr_cdf, vec2i(k, lo.y)).r <= u.x) { lo.x = k + 1; } else { hi.x = k; }
    }
    let r = tr_env_range(lo);
    let f = clamp((u - r.xy) / max(r.zw, vec2f(1e-12)), vec2f(1e-5), vec2f(0.99999));
    let phi = ((f32(lo.x) + f.x) / f32(size.x) - 0.5) * 6.2831853;
    let theta = 3.14159265 / f32(size.y);
    let y = mix(cos(f32(lo.y) * theta), cos(f32(lo.y + 1) * theta), f.y);
    let radial = sqrt(max(1.0 - y * y, 0.0));
    return vec3f(sin(phi) * radial, y, cos(phi) * radial);
}
`;

const TRACE_WGSL = /* wgsl */ `
// Layout note (as in the stage): vec3s first, then a vec2 pad, then scalars.
struct Params {
    cam_target: vec3f, prev_cam_target: vec3f, focus_point: vec3f, sun_dir: vec3f, sun_color: vec3f, sky_color: vec3f,
    ground_color: vec3f, floor_color: vec3f, floor_center: vec3f, fog_color: vec3f, fog_center: vec3f,
    pad: vec2f,
    cam_azimuth: f32, cam_elevation: f32, cam_distance: f32, cam_fov: f32,
    prev_cam_azimuth: f32, prev_cam_elevation: f32, prev_cam_distance: f32, prev_cam_fov: f32,
    lens_blur: f32, lens_fnumber: f32, focus_distance: f32, gate_height_mm: f32, blades: f32,
    env: f32, env_intensity: f32, sun_angle: f32,
    floor_mode: f32, floor_roughness: f32, floor_metallic: f32, floor_radius: f32,
    fog_density: f32, fog_radius: f32, fog_anisotropy: f32, fog_uniform: f32, watch_shadows: f32,
    bounces: f32, clamp_indirect: f32, backdrop: f32, seed: f32, lights: f32, shutter: f32, rolling_readout: f32, readout_bands: f32,
    cache: f32, cache_cell: f32, cache_keep: f32,
    /// 1 on the first frame after a cut (and on frame 0): nothing from before belongs to it.
    fresh: f32,
}

/// One row per traced mesh. Every field is a signal, so anything here can be keyframed.
struct TraceObject {
    position: vec4f, offset: vec4f, rotate: vec4f, scale: vec4f,
    color: vec4f, emissive: vec4f, lo: vec4f, hi: vec4f,
    metallic: f32, roughness: f32, transmission: f32, ior: f32,
    node: f32, tri: f32, hook: f32, shadow: f32,
    visible: f32, index: f32, light: f32, translucency: f32,
    scatter: f32, passes_light: f32, pad3: f32, pad4: f32,
}
struct BvhNode { lo: vec3f, a: u32, hi: vec3f, b: u32 }
struct BvhTri { v0: vec4f, e1: vec4f, e2: vec4f, n0: vec4f, n1: vec4f, n2: vec4f }
var<storage, read> tr_objects: array<TraceObject>;
var<storage, read> tr_nodes: array<BvhNode>;
var<storage, read> tr_tris: array<BvhTri>;

/// The same types the real-time stage gives a surface() hook, so one hook serves both renderers.
${SURFACE_WGSL.replace(/SURFACE_IMAGES/g, "tr_images")}
var<private> object_origin: vec3f;
var<private> object_turn: mat3x3f;
//IMAGES var tr_images: texture_2d<f32>;
fn scene_image(rect: vec4f, uv: vec2f) -> vec4f {
//IMAGES    let size = vec2f(textureDimensions(tr_images)) * rect.zw;
//IMAGES    let at = rect.xy + clamp(fract(uv), 0.5 / size, 1.0 - 0.5 / size) * rect.zw;
//IMAGES    if (true) { return textureSampleLevel(tr_images, linear_sampler, at, 0.0); }
    return vec4f(1.0);
}
var<private> camera_eye: vec3f;
/// Set tr_have and tr_given when the camera ray's first surface is already known: tr_path()
/// then starts from it instead of looking for it again.
var<private> tr_have: bool;
var<private> tr_given: TrHit;
/// Set tr_start and tr_start_surf to begin tr_path() ON a surface instead of at a camera: it
/// then returns the light that surface sends back along the ray it was given.
var<private> tr_start: bool;
var<private> tr_start_surf: TrSurf;
var<private> tr_start_t: f32;
/// Fast mode: set tr_split, and tr_path() also leaves in tr_other the part of its light that did
/// NOT come through the first surface's own color — haze in front of it, its highlight and
/// what that reflects, its glow, the sky where there is no surface. The rest did.
var<private> tr_split: bool;
/// The light cache keeps only light that has bounced (see CACHE_FILL): set tr_indirect, and a
/// path started with tr_start leaves out the light that reaches its first surface straight from
/// the sun, the softboxes and the lamps — a reader of the cache adds those itself, exactly.
var<private> tr_indirect: bool;
var<private> tr_other: vec3f;

struct TrHit { t: f32, obj: i32, tri: u32, bary: vec2f }
struct TrSurf { pos: vec3f, ng: vec3f, mat: Surface }
/// f: what the surface sends toward v of light from l (cosine included); diffuse: the part of f
/// that went through the surface's own color (its colored base, not its highlight).
struct TrEval { f: vec3f, pdf: f32, diffuse: vec3f }
struct TrSample { dir: vec3f, weight: vec3f, pdf: f32, delta: bool, ok: bool, diffuse: bool }
struct TrCam { eye: vec3f, right: vec3f, up: vec3f, forward: vec3f, tan_half: f32 }

// ---- random numbers ----

fn tr_rand(state: ptr<function, u32>) -> f32 {
    let s = *state * 747796405u + 2891336453u;
    *state = s;
    let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return f32(((w >> 22u) ^ w) >> 8u) / 16777216.0;
}

// Which set of sample points this pixel uses, which pass this is, and how many there are.
var<private> tr_pattern: u32;
var<private> tr_index: u32;
var<private> tr_total: u32;

/// A shuffled position for i among l items; p picks the shuffle. (Kensler, "Correlated Multi-Jittered Sampling", 2013.)
fn tr_permute(i_in: u32, l: u32, p: u32) -> u32 {
    var w = l - 1u;
    w |= w >> 1u; w |= w >> 2u; w |= w >> 4u; w |= w >> 8u; w |= w >> 16u;
    var i = i_in;
    loop {
        i ^= p; i *= 0xe170893du;
        i ^= p >> 16u;
        i ^= (i & w) >> 4u;
        i ^= p >> 8u; i *= 0x0929eb3fu;
        i ^= p >> 23u;
        i ^= (i & w) >> 1u; i *= 1u | (p >> 27u);
        i *= 0x6935fa69u;
        i ^= (i & w) >> 11u; i *= 0x74dcb303u;
        i ^= (i & w) >> 2u; i *= 0x9e501cc3u;
        i ^= (i & w) >> 2u; i *= 0xc860a3dfu;
        i &= w;
        i ^= i >> 5u;
        if (i < l) { break; }
    }
    return (i + p) % l;
}

fn tr_jitter(i_in: u32, p: u32) -> f32 {
    var i = i_in ^ p;
    i ^= i >> 17u; i ^= i >> 10u; i *= 0xb36534e5u;
    i ^= i >> 12u; i ^= i >> 21u; i *= 0x93fc4795u;
    i ^= 0xdf6e307fu; i ^= i >> 17u; i *= 1u | (p >> 18u);
    return f32(i) * (1.0 / 4294967808.0);
}

/// Point number s of a set of total points spread evenly over the unit square: one point in
/// each of total horizontal bands, and the columns of an m × n grid filled as equally as the
/// count allows, each point jittered inside its cell. Evenly spread points estimate an average
/// far better than the same number of independent random ones. (Kensler's form for any count:
/// which columns get one point more is shuffled per set, so on average every place is equally likely.)
fn tr_spread(s_in: u32, total: u32, p: u32) -> vec2f {
    let m = u32(max(1.0, floor(sqrt(f32(total)))));
    let n = (total + m - 1u) / m;
    let s = tr_permute(s_in, total, p * 0x51633e2du);
    let sx = tr_permute(s % m, m, p * 0x682f01bbu);
    let sy = tr_permute(s / m, n, p * 0x6a61fe2bu);
    let jx = tr_jitter(s, p * 0x967a889bu);
    let jy = tr_jitter(s, p * 0x368cc8b7u);
    return vec2f((f32(sx) + (f32(sy) + jx) / f32(n)) / f32(m), (f32(s) + jy) / f32(total));
}

/// Two numbers in 0..1 for decision number dim along this light path. The first decisions
/// (where in the pixel, where on the lens, which way to bounce and which point of each light for
/// the first four bounces) each draw from their own evenly spread set, shuffled per pixel so
/// they do not line up with each other; later ones are plain random numbers.
fn tr_pair(dim: u32, rng: ptr<function, u32>) -> vec2f {
    if (dim < 24u && tr_total > 1u) { return tr_spread(tr_index, tr_total, tr_pattern + dim * 0x9e3779b9u); }
    return vec2f(tr_rand(rng), tr_rand(rng));
}

fn tr_disk(u: vec2f) -> vec2f {
    let r = sqrt(u.x);
    let a = 6.2831853 * u.y;
    return vec2f(r * cos(a), r * sin(a));
}

/// Orthonormal basis whose third column is n.
fn tr_basis(n: vec3f) -> mat3x3f {
    let s = select(-1.0, 1.0, n.z >= 0.0);
    let a = -1.0 / (s + n.z);
    let b = n.x * n.y * a;
    return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}

fn tr_cosine(n: vec3f, u: vec2f) -> vec3f {
    let d = tr_disk(u);
    return tr_basis(n) * vec3f(d, sqrt(max(0.0, 1.0 - dot(d, d))));
}

/// A direction inside the cone of half-angle acos(cos_max) around axis, uniformly by solid angle.
fn tr_cone(axis: vec3f, cos_max: f32, u: vec2f) -> vec3f {
    let c = 1.0 - u.x * (1.0 - cos_max);
    let s = sqrt(max(0.0, 1.0 - c * c));
    let a = 6.2831853 * u.y;
    return tr_basis(axis) * vec3f(s * cos(a), s * sin(a), c);
}

// ---- geometry ----

fn tr_rotation(deg: vec3f) -> mat3x3f {
    let r = radians(deg);
    let cx = cos(r.x); let sx = sin(r.x); let cy = cos(r.y); let sy = sin(r.y); let cz = cos(r.z); let sz = sin(r.z);
    let rx = mat3x3f(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
    let ry = mat3x3f(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
    let rz = mat3x3f(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
    return ry * rx * rz;
}

fn tr_scale(i: i32) -> vec3f {
    let s = tr_objects[i].scale.xyz;
    return select(s, vec3f(1e-6), abs(s) < vec3f(1e-6));
}

//GEOMETRY
//PHOTONS
var<private> tr_photon_width: f32;

//HOOKS

// Pixel cone hitting a triangle. Project an orthogonal cross section onto
// the geometric plane. Solve for barycentric derivatives there, then transfer
// them through the UV parameterization. No extra scene queries are needed.
fn tr_uv_grad(dp: vec3f, e1: vec3f, e2: vec3f, g: vec3f, a: vec2f, b: vec2f) -> vec2f {
    return (a * dot(cross(dp, e2), g) + b * dot(cross(e1, dp), g)) / max(1e-30, dot(g,g));
}
var<private> tr_travel: f32;
var<private> tr_cone_spread: f32;
/// Position, normals and material of what a ray hit.
fn tr_surface(hit: TrHit, o: vec3f, d: vec3f, time: f32, p: Params) -> TrSurf {
    let pos = o + d * hit.t;
    if (hit.obj == -2) {
        let up = vec3f(0.0, 1.0, 0.0);
        return TrSurf(pos, up, sw_base(p.floor_color, p.floor_metallic, p.floor_roughness, vec3f(0.0), up, 1.0, 0.0, 1.5, 0.0, 0.0));
    }
    let i = hit.obj;
    let k = hit.tri;
    let w = 1.0 - hit.bary.x - hit.bary.y;
    let n_local = tr_tris[k].n0.xyz * w + tr_tris[k].n1.xyz * hit.bary.x + tr_tris[k].n2.xyz * hit.bary.y;
    let g_local = cross(tr_tris[k].e1.xyz, tr_tris[k].e2.xyz);
    let uv = vec2f(tr_tris[k].v0.w * w + tr_tris[k].e1.w * hit.bary.x + tr_tris[k].e2.w * hit.bary.y,
                   tr_tris[k].n0.w * w + tr_tris[k].n1.w * hit.bary.x + tr_tris[k].n2.w * hit.bary.y);
    let rot = tr_rotation(tr_objects[i].rotate.xyz);
    let s = tr_scale(i);
    let origin = tr_objects[i].position.xyz + tr_objects[i].offset.xyz;
    var ng = normalize(rot * (g_local / s));
    var n = rot * (n_local / s);
    n = select(ng, normalize(n), dot(n, n) > 1e-12);
    // Mesh winding and vertex normals may disagree; the vertex normals say which side is "out".
    if (dot(n, ng) < 0.0) { ng = -ng; }
    let local = (transpose(rot) * (pos - origin)) / s;
    var base = sw_base(tr_objects[i].color.rgb, tr_objects[i].metallic, tr_objects[i].roughness, tr_objects[i].emissive.rgb, n, 1.0,
                       tr_objects[i].transmission, tr_objects[i].ior, tr_objects[i].translucency, tr_objects[i].scatter);
    object_origin = origin;
    object_turn = rot;
    let du = vec2f(tr_tris[k].e1.w - tr_tris[k].v0.w, tr_tris[k].n1.w - tr_tris[k].n0.w);
    let dv = vec2f(tr_tris[k].e2.w - tr_tris[k].v0.w, tr_tris[k].n2.w - tr_tris[k].n0.w);
    let left = tr_tris[k].e1.xyz;
    let right = tr_tris[k].e2.xyz;
    base.tangent = sw_uv_tangent(n, rot*(s*left), rot*(s*right), du, dv);
    let minor = sw_tangent(ng, cross(ng, d));
    let pixel_angle = 2.0 * tan(0.5 * radians(p.cam_fov)) / max(sw.physical.y, 1.);
    let diameter = select(pixel_angle * (tr_travel + hit.t) + tr_cone_spread * hit.t, tr_photon_width, tr_photon_width > 0.0);
    let dx = minor * diameter;
    let dy = cross(ng, minor) * (diameter / max(1e-4, abs(dot(d,ng))));
    let lx = (transpose(rot) * dx) / s;
    let ly = (transpose(rot) * dy) / s;
    var m = tr_hook(i32(tr_objects[i].hook),
        SurfacePoint(pos, local, n, uv, time, -d, dx, dy, lx, ly,
            tr_uv_grad(lx, left, right, g_local, du, dv),
            tr_uv_grad(ly, left, right, g_local, du, dv), length(dy)), base);
    m.normal = normalize(m.normal);
    m.coat = clamp(m.coat, 0.0, 1.0);
    m.coatRoughness = clamp(m.coatRoughness, 0.0, 1.0);
    m.coatIor = clamp(m.coatIor, 1.0, 4.0);
    m.color = clamp(m.color, vec3f(0.0), vec3f(1.0));
    return TrSurf(pos, ng, m);
}

// ---- materials ----

fn tr_lambda(cos_t: f32, a2: f32) -> f32 {
    let c2 = cos_t * cos_t;
    return (-1.0 + sqrt(1.0 + a2 * (1.0 - c2) / max(c2, 1e-8))) * 0.5;
}

/// Reflectance of a clear surface seen head-on, from its index of refraction.
fn tr_f0(ior: f32) -> f32 {
    let r = (ior - 1.0) / (ior + 1.0);
    return r * r;
}

/// Exact Fresnel reflectance of a clear boundary; eta = index outside / index inside the far side.
fn tr_fresnel(cos_i: f32, eta: f32) -> f32 {
    let sin2 = eta * eta * (1.0 - cos_i * cos_i);
    if (sin2 >= 1.0) { return 1.0; }
    let cos_t = sqrt(1.0 - sin2);
    let rs = (eta * cos_i - cos_t) / (eta * cos_i + cos_t);
    let rp = (cos_i - eta * cos_t) / (cos_i + eta * cos_t);
    return 0.5 * (rs * rs + rp * rp);
}

/// Schlick's Fresnel curve for a clear coat. An index of refraction of 1 means no coat at all.
fn tr_fres(f0: f32, c: f32) -> f32 {
    if (f0 <= 0.0) { return 0.0; }
    return f0 + (1.0 - f0) * pow(1.0 - c, 5.0);
}

/// Chance of following the glossy coat instead of the colored base on a non-metal: in
/// proportion to how much light each sends on. A dark glossy floor is nearly all coat, so
/// nearly all its samples should go there; white paint is nearly all base.
fn tr_coat_chance(fv: f32, base_color: vec3f) -> f32 {
    if (fv <= 0.0) { return 0.0; }
    return clamp(fv / (fv + (1.0 - fv) * max(luma(base_color), 1e-4)), 0.1, 0.95);
}

/// A microfacet normal visible from ve (in the surface's own frame), GGX roughness alpha.
fn tr_vndf(ve: vec3f, axes: vec2f, u: vec2f) -> vec3f {
    let vh = normalize(vec3f(axes * ve.xy, ve.z));
    let lensq = vh.x * vh.x + vh.y * vh.y;
    var t1 = vec3f(1.0, 0.0, 0.0);
    if (lensq > 1e-12) { t1 = vec3f(-vh.y, vh.x, 0.0) / sqrt(lensq); }
    let t2 = cross(vh, t1);
    let r = sqrt(u.x);
    let phi = 6.2831853 * u.y;
    let p1 = r * cos(phi);
    var p2 = r * sin(phi);
    let s = 0.5 * (1.0 + vh.z);
    p2 = (1.0 - s) * sqrt(max(0.0, 1.0 - p1 * p1)) + s * p2;
    let nh = p1 * t1 + p2 * t2 + sqrt(max(0.0, 1.0 - p1 * p1 - p2 * p2)) * vh;
    return normalize(vec3f(axes * nh.xy, max(1e-6, nh.z)));
}

/// How much light from l leaves toward v (already times the cosine), and the chance
/// tr_sample() would have picked l. Covers everything except the see-through part of glass.
fn tr_eval_substrate(m: Surface, n: vec3f, v: vec3f, l: vec3f) -> TrEval {
    let ndl = dot(n, l);
    let ndv = dot(n, v);
    let through = clamp(m.translucency, 0.0, 1.0);
    if (ndl < 0.0 && ndv > 0.0 && through > 0.0) {
        // Light on the far side of a thin surface: what passes through leaves evenly, colored by it.
        let fv0 = tr_fres(tr_f0(m.ior), ndv);
        let back = (1.0 - m.metallic) * (1.0 - m.transmission) * through;
        let passed = back * (1.0 - fv0) * m.color / 3.14159265;
        return TrEval(passed * -ndl, back * (1.0 - tr_coat_chance(fv0, m.color)) * -ndl / 3.14159265, passed * -ndl);
    }
    if (ndl <= 0.0 || ndv <= 0.0) { return TrEval(vec3f(0.0), 0.0, vec3f(0.0)); }
    let h = normalize(v + l);
    let vdh = max(dot(v, h), 0.0);
    let alpha = max(m.roughness * m.roughness, 0.0025);
    let axes = sw_spec_axes(alpha, m.anisotropy);
    let to_local = transpose(sw_spec_frame(n, m.tangent));
    let D = sw_spec_ndf(to_local * h, axes);
    let lv = sw_spec_lambda(to_local * v, axes);
    let ll = sw_spec_lambda(to_local * l, axes);
    let spec = D / ((1.0 + lv + ll) * 4.0 * ndl * ndv);
    let pdf_spec = D / ((1.0 + lv) * 4.0 * ndv);
    let f0 = tr_f0(m.ior);
    let fc = sw_metal_reflectance(m, vdh);
    let fd = tr_fres(f0, vdh);
    let fv = tr_fres(f0, ndv);
    let ps = tr_coat_chance(fv, m.color);
    let base = (1.0 - m.metallic) * (1.0 - m.transmission);
    let diffuse = base * (1.0 - through) * (1.0 - fv) * m.color / 3.14159265;
    let f = m.metallic * fc * spec + base * vec3f(fd * spec) + diffuse;
    let pdf = m.metallic * pdf_spec + base * (ps * pdf_spec + (1.0 - ps) * (1.0 - through) * ndl / 3.14159265);
    return TrEval(f * ndl, pdf, diffuse * ndl);
}

/// Pick the direction light continues in after hitting a surface.
/// u picks the direction; picks makes the choices (which kind of surface this sample treats
/// it as, then which layer or which side). Both come from evenly spread sets, so over a pixel's
/// samples each choice is taken its fair number of times instead of by coin flips.
fn tr_sample_substrate(m: Surface, n: vec3f, v: vec3f, entering: bool, u: vec2f, picks: vec2f) -> TrSample {
    var out = TrSample(vec3f(0.0), vec3f(0.0), 0.0, false, false, false);
    let alpha = max(m.roughness * m.roughness, 0.0025);
    let axes = sw_spec_axes(alpha, m.anisotropy);
    let basis = sw_spec_frame(n, m.tangent);
    let to_local = transpose(basis);
    let ve = to_local * v;
    let ndv = max(ve.z, 1e-5);
    let lv = sw_spec_lambda(ve, axes);
    let f0 = tr_f0(m.ior);
    // One number decides metal / glass / coated base, in proportion to the material's mix.
    var kind = picks.x;
    if (kind < m.metallic) {
        // Metal: a tinted mirror, blurred by roughness.
        let h = basis * tr_vndf(ve, axes, u);
        let l = reflect(-v, h);
        let ndl = dot(n, l);
        if (ndl <= 0.0) { return out; }
        let fc = sw_metal_reflectance(m, dot(v, h));
        out.dir = l;
        out.weight = fc * (1.0 + lv) / (1.0 + lv + sw_spec_lambda(to_local * l, axes));
        out.pdf = tr_eval(m, n, v, l).pdf;
        out.ok = true;
        return out;
    }
    kind = (kind - m.metallic) / max(1.0 - m.metallic, 1e-6);
    if (kind < m.transmission) {
        // Glass: reflect or refract at a microfacet. Fresnel says what share of the light does
        // each; the share of SAMPLES sent to the reflection is kept at a fifth or more from
        // outside, because the few percent that glass reflects are its highlights — the
        // brightest things on it — and too few samples there is what makes glass sparkle.
        let h = basis * tr_vndf(ve, axes, u);
        let eta = select(m.ior, 1.0 / m.ior, entering);
        let cos_i = max(dot(v, h), 0.0);
        let fresnel = tr_fresnel(cos_i, eta);
        var chance = fresnel;
        if (entering) { chance = max(fresnel, 0.2); }
        var l = reflect(-v, h);
        var tint = vec3f(fresnel / max(chance, 1e-6));
        if (picks.y >= chance) {
            l = refract(-v, h, eta);
            if (dot(l, l) < 0.5 || dot(n, l) >= 0.0) { return out; }
            tint = m.color * ((1.0 - fresnel) / max(1.0 - chance, 1e-6));
        } else if (dot(n, l) <= 0.0) {
            return out;
        }
        out.dir = normalize(l);
        out.weight = tint * (1.0 + lv) / (1.0 + lv + sw_spec_lambda(to_local * out.dir, axes));
        out.delta = true;
        out.ok = true;
        return out;
    }
    let fv = tr_fres(f0, ndv);
    let ps = tr_coat_chance(fv, m.color);
    if (picks.y < ps) {
        // The clear coat every non-metal has: a white highlight.
        let h = basis * tr_vndf(ve, axes, u);
        let l = reflect(-v, h);
        let ndl = dot(n, l);
        if (ndl <= 0.0) { return out; }
        let fd = tr_fres(f0, max(dot(v, h), 0.0));
        out.dir = l;
        out.weight = vec3f(fd * (1.0 + lv) / (1.0 + lv + sw_spec_lambda(to_local * l, axes)) / ps);
    } else {
        // The colored base scatters light evenly — back the way it came, or, for the share a
        // thin translucent surface lets through, out of its far side.
        let goes_through = (picks.y - ps) / max(1.0 - ps, 1e-6) < clamp(m.translucency, 0.0, 1.0);
        out.dir = tr_cosine(select(n, -n, goes_through), u);
        out.weight = (1.0 - fv) * m.color / (1.0 - ps);
        out.diffuse = true;
    }
    out.pdf = tr_eval(m, n, v, out.dir).pdf;
    out.ok = out.pdf > 0.0;
    return out;
}

// A separately sampled GGX dielectric over an opaque substrate. The
// substrate loses the light reflected at the two boundary crossings.
// This first-order approximation omits internal inter-reflections.
// Air / transparent film / dielectric coat. Interference between the two
// reflected amplitudes, averaged over s and p polarizations at three bands.
fn tr_airy(a: f32, b: f32, phase: vec3f) -> vec3f {
    let pair = 2.0 * a * b * phase;
    return (vec3f(a*a + b*b) + pair) / max(vec3f(1e-6), vec3f(1.0 + a*a*b*b) + pair);
}
fn tr_coat_reflect(m: Surface, c: f32) -> vec3f {
    if (m.filmNm <= 0.0) { return vec3f(tr_fres(tr_f0(m.coatIor), c)); }
    let a = max(c, 0.00001);
    let n = clamp(m.filmIor, 1.00001, 4.0);
    let k = max(1.00001, m.coatIor);
    let b = sqrt(1.0 - (1.0 - a*a)/(n*n));
    let d = sqrt(1.0 - (1.0 - a*a)/(k*k));
    let phase = cos(12.5663706 * n * b * min(m.filmNm, 1e5) / tr_waves);
    let es = tr_airy((a - n*b)/(a + n*b), (n*b - k*d)/(n*b + k*d), phase);
    let ep = tr_airy((n*a - b)/(n*a + b), (k*b - n*d)/(k*b + n*d), phase);
    return clamp(0.5 * (es + ep), vec3f(0.0), vec3f(1.0));
}
fn tr_film_pass(m: Surface, nv: f32, nl: f32) -> vec3f {
    return mix(vec3f(1.0), (vec3f(1.0) - tr_coat_reflect(m, nv)) * (vec3f(1.0) - tr_coat_reflect(m, nl)), m.coat);
}
fn tr_film_chance(m: Surface, nv: f32) -> f32 {
    if (m.coat <= 0.0 || m.coatIor <= 1.0 || m.transmission > 0.0 || m.scatter > 0.0) { return 0.0; }
    return tr_coat_chance(m.coat * luma(tr_coat_reflect(m, nv)), m.color);
}
fn tr_eval(m: Surface, n: vec3f, v: vec3f, l: vec3f) -> TrEval {
    let base = tr_eval_substrate(m, n, v, l);
    let nv = clamp(dot(n, v), 1e-5, 1.0);
    let chance = tr_film_chance(m, nv);
    if (chance == 0.0) { return base; }
    let nl = dot(n, l);
    let passed = tr_film_pass(m, nv, min(abs(nl), 1.0));
    var result = TrEval(base.f * passed, base.pdf * (1.0 - chance), base.diffuse * passed);
    if (nl > 0.0) {
        let h = normalize(v + l);
        let nh = clamp(dot(n, h), 0.0, 1.0);
        let alpha = max(m.coatRoughness * m.coatRoughness, 0.0025);
        let a2 = alpha * alpha;
        let den = nh * nh * (a2 - 1.0) + 1.0;
        let g = a2 / (3.14159265 * den * den * 4.0 * nv);
        let lambda = 1.0 + tr_lambda(nv, a2);
        result.f += vec3f(m.coat * tr_coat_reflect(m, clamp(dot(v, h), 0.0, 1.0)) * g / (lambda + tr_lambda(nl, a2)));
        result.pdf += chance * g / lambda;
    }
    return result;
}
fn tr_sample(m: Surface, n: vec3f, v: vec3f, entering: bool, u: vec2f, picks: vec2f) -> TrSample {
    let nv = clamp(dot(n, v), 1e-5, 1.0);
    let chance = tr_film_chance(m, nv);
    if (picks.x < chance) {
        let basis = tr_basis(n);
        let alpha = max(m.coatRoughness * m.coatRoughness, 0.0025);
        let h = basis * tr_vndf(transpose(basis) * v, vec2f(alpha), u);
        let l = reflect(-v, h);
        let nl = dot(n, l);
        if (nl <= 0.0) { return TrSample(l, vec3f(0.0), 0.0, false, false, false); }
        let lambda = 1.0 + tr_lambda(nv, alpha * alpha);
        let fr = tr_coat_reflect(m, clamp(dot(v, h), 0.0, 1.0));
        let weight = m.coat * fr * lambda / (chance * (lambda + tr_lambda(nl, alpha * alpha)));
        return TrSample(l, vec3f(weight), tr_eval(m, n, v, l).pdf, false, true, false);
    }
    let remap = vec2f((picks.x - chance) / (1.0 - chance), picks.y);
    var base = tr_sample_substrate(m, n, v, entering, u, remap);
    if (chance > 0.0 && base.ok) {
        base.weight *= tr_film_pass(m, nv, min(abs(dot(n, base.dir)), 1.0)) / (1.0 - chance);
    }
    return base;
}

// ---- light ----

fn tr_softbox(dir: vec3f, center: vec3f, half_angle: f32, softness: f32) -> f32 {
    let d = acos(clamp(dot(dir, normalize(center)), -1.0, 1.0));
    return 1.0 - smoothstep(half_angle - softness, half_angle + softness, d);
}

//ENVMAP var tr_envmap: texture_2d<f32>;
//ENVMAP var tr_envsoft: texture_2d<f32>;
/// Light arriving from direction d, apart from the sun. env 0 = photo studio, 1 = open sky.
fn tr_env(d: vec3f, p: Params) -> vec3f {
//ENVMAP    // A panorama: longitude across, latitude down, +Z in the middle.
//ENVMAP    let size = vec2f(textureDimensions(tr_envmap));
//ENVMAP    let at = vec2f(atan2(d.x, d.z) / 6.2831853 + 0.5, clamp(acos(clamp(d.y, -1.0, 1.0)) / 3.14159265, 0.5 / size.y, 1.0 - 0.5 / size.y));
//ENVMAP    if (true) { return textureSampleLevel(tr_envmap, repeat_sampler, at, 0.0).rgb * p.env_intensity; }
    let up = d.y * 0.5 + 0.5;
    var c = mix(p.ground_color, p.sky_color, smoothstep(0.35, 0.65, up));
    if (p.env < 0.5) {
        c = c * 0.6;
        c += vec3f(2.6, 2.55, 2.45) * tr_softbox(d, vec3f(-0.55, 0.62, 0.55), 0.42, 0.06);
        c += vec3f(0.9, 0.95, 1.05) * tr_softbox(d, vec3f(0.75, 0.3, 0.45), 0.3, 0.06);
        c += vec3f(1.3, 1.3, 1.3) * tr_softbox(d, vec3f(0.0, 1.0, -0.15), 0.3, 0.06);
    } else {
        c += p.sun_color * tr_sun_power * 0.08 * pow(1.0 - abs(d.y), 6.0);
    }
    return c * p.env_intensity;
}

/// The studio's three softboxes as lights: xyz = direction to the middle, w = cosine of the half-angle (edge included).
fn tr_studio_box(k: i32) -> vec4f {
    if (k == 0) { return vec4f(normalize(vec3f(-0.55, 0.62, 0.55)), cos(0.48)); }
    if (k == 1) { return vec4f(normalize(vec3f(0.75, 0.3, 0.45)), cos(0.36)); }
    return vec4f(normalize(vec3f(0.0, 1.0, -0.15)), cos(0.36));
}

/// How often each softbox is aimed at: by its brightness times its size.
fn tr_studio_share(k: i32) -> f32 {
    let w0 = 2.553 * (1.0 - cos(0.48));
    let w1 = 0.947 * (1.0 - cos(0.36));
    let w2 = 1.3 * (1.0 - cos(0.36));
    if (k == 0) { return w0 / (w0 + w1 + w2); }
    if (k == 1) { return w1 / (w0 + w1 + w2); }
    return w2 / (w0 + w1 + w2);
}

//DIRECTION_SAMPLER

/// The chance per solid angle that tr_direct_dir() picks direction d.
fn tr_direct_pdf(d: vec3f) -> f32 {
//CDF    if (true) { return tr_env_pdf(d); }
    var sum = 0.0;
    for (var k = 0; k < 3; k++) {
        let box = tr_studio_box(k);
        if (dot(d, box.xyz) >= box.w) { sum += tr_studio_share(k) / (6.2831853 * (1.0 - box.w)); }
    }
    return sum;
}

/// A direction toward one of the softboxes.
fn tr_direct_dir(u: vec2f, pick: f32) -> vec3f {
//CDF    if (true) { return tr_env_dir(u); }
    var k = 2;
    if (pick < tr_studio_share(0)) { k = 0; } else if (pick < tr_studio_share(0) + tr_studio_share(1)) { k = 1; }
    let box = tr_studio_box(k);
    return tr_cone(box.xyz, box.w, u);
}

fn tr_max3(c: vec3f) -> f32 {
    return max(c.r, max(c.g, c.b));
}

/// Limit how bright one indirect bounce may be, so a rare lucky path does not leave a white speck.
fn tr_clamp(c: vec3f, depth: i32, p: Params) -> vec3f {
    if (p.clamp_indirect <= 0.0 || depth == 0) { return c; }
    return c * min(1.0, p.clamp_indirect / max(tr_max3(c), 1e-6));
}

// ---- objects that give off light ----

/// A ball around object i in the world: xyz = center, w = radius.
fn tr_ball(i: i32) -> vec4f {
    let s = tr_scale(i);
    let mid = (tr_objects[i].lo.xyz + tr_objects[i].hi.xyz) * 0.5;
    let half = (tr_objects[i].hi.xyz - tr_objects[i].lo.xyz) * 0.5;
    var c = mid * s;
    let rot = tr_objects[i].rotate.xyz;
    if (any(rot != vec3f(0.0))) { c = tr_rotation(rot) * c; }
    return vec4f(tr_objects[i].position.xyz + tr_objects[i].offset.xyz + c, length(half * s));
}

/// Light-giving objects are the first p.lights rows of the table.
fn tr_is_light(i: i32, p: Params) -> bool {
    return i < i32(p.lights) && tr_objects[i].visible >= 0.5;
}

/// The chance per solid angle that tr_light_dir(x) picks direction d.
fn tr_light_pdf(x: vec3f, d: vec3f, p: Params) -> f32 {
    var lights = 0.0;
    var sum = 0.0;
    let count = i32(p.lights);
    for (var i = 0; i < count; i++) {
        if (tr_objects[i].visible < 0.5) { continue; }
        lights += 1.0;
        let ball = tr_ball(i);
        let to = ball.xyz - x;
        let d2 = dot(to, to);
        let r2 = ball.w * ball.w;
        if (d2 <= r2) {
            sum += 1.0 / 12.5663706;
        } else {
            let cos_max = sqrt(1.0 - r2 / d2);
            if (dot(d, to) >= cos_max * sqrt(d2)) { sum += 1.0 / (6.2831853 * (1.0 - cos_max)); }
        }
    }
    if (lights < 0.5) { return 0.0; }
    return sum / lights;
}

/// A direction from x toward one of the light-giving objects (zero vector if there are none).
fn tr_light_dir(x: vec3f, u: vec2f, rng: ptr<function, u32>, p: Params) -> vec3f {
    var lights = 0;
    let count = i32(p.lights);
    for (var i = 0; i < count; i++) {
        if (tr_objects[i].visible >= 0.5) { lights++; }
    }
    if (lights == 0) { return vec3f(0.0); }
    var pick = min(i32(tr_rand(rng) * f32(lights)), lights - 1);
    for (var i = 0; i < count; i++) {
        if (tr_objects[i].visible < 0.5) { continue; }
        if (pick == 0) {
            let ball = tr_ball(i);
            let to = ball.xyz - x;
            let d2 = dot(to, to);
            if (d2 <= ball.w * ball.w) {
                // Inside the ball: any direction.
                let z = 1.0 - 2.0 * u.x;
                let r = sqrt(max(0.0, 1.0 - z * z));
                return vec3f(r * cos(6.2831853 * u.y), r * sin(6.2831853 * u.y), z);
            }
            return tr_cone(to / sqrt(d2), sqrt(1.0 - ball.w * ball.w / d2), u);
        }
        pick--;
    }
    return vec3f(0.0);
}

// ---- fog ----

//FOGHOOK

/// The part of a ray that lies inside the fog ball: (start, end), start > end if none.
fn tr_fog_span(o: vec3f, d: vec3f, tmax: f32, p: Params) -> vec2f {
    let oc = o - p.fog_center;
    let b = dot(oc, d);
    let c = dot(oc, oc) - p.fog_radius * p.fog_radius;
    let disc = b * b - c;
    if (disc <= 0.0) { return vec2f(1.0, 0.0); }
    let s = sqrt(disc);
    return vec2f(max(-b - s, 0.0), min(-b + s, tmax));
}

/// Distance at which the fog scatters this ray, or -1 if it passes through.
fn tr_fog_scatter(o: vec3f, d: vec3f, tmax: f32, rng: ptr<function, u32>, time: f32, p: Params) -> f32 {
    let span = tr_fog_span(o, d, tmax, p);
    if (span.x >= span.y) { return -1.0; }
    var t = span.x;
    for (var i = 0; i < 128; i++) {
        t += -log(1.0 - tr_rand(rng)) / p.fog_density;
        if (t >= span.y) { return -1.0; }
        if (p.fog_uniform > 0.5 || tr_rand(rng) < fog_density(o + d * t, time)) { return t; }
    }
    // A sparse, high-majorant volume can use up all null-collision trials.
    // Invert its remaining optical depth instead of treating it as empty.
    let dt = (span.y - t) / 128.0;
    var goal = -log(1.0 - tr_rand(rng));
    for (var i = 0; i < 128; i++) {
        let x = t + f32(i)*dt;
        let extinction = p.fog_density * clamp(fog_density(o + d*(x + tr_rand(rng)*dt), time), 0.0, 1.0);
        if (goal < extinction*dt) { return x + goal / extinction; }
        goal -= extinction*dt;
    }
    return -1.0;
}

/// Fraction of light that survives the fog along a ray.
fn tr_fog_through(o: vec3f, d: vec3f, tmax: f32, rng: ptr<function, u32>, time: f32, p: Params) -> f32 {
    if (p.fog_density <= 0.0) { return 1.0; }
    let span = tr_fog_span(o, d, tmax, p);
    if (span.x >= span.y) { return 1.0; }
    if (p.fog_uniform > 0.5) { return exp(-p.fog_density * (span.y - span.x)); }
    // Integrate shadow transmittance in independently jittered strata.
    // Allocate more evaluations to optically thick segments, and stop once
    // the path has become opaque at display precision.
    let width = span.y - span.x;
    let count = i32(clamp(ceil(width*p.fog_density*6.0), 12.0, 96.0));
    let dt = width / f32(count);
    var tau = 0.0;
    for (var i = 0; i < count; i++) {
        let sample_at = span.x + (f32(i) + tr_rand(rng)) * dt;
        tau += p.fog_density * dt * clamp(fog_density(o + d * sample_at, time), 0.0, 1.0);
        if (tau > 16.0) { return 0.0; }
    }
    return exp(-tau);
}

/// Henyey–Greenstein: how much light turning by this cosine keeps (integrates to 1 over the sphere).
fn tr_phase(cos_t: f32, g: f32) -> f32 {
    let d = max(1e-7, 1.0 + g * g - 2.0 * g * clamp(cos_t, -1.0, 1.0));
    return (1.0 - g * g) / (12.5663706 * d * sqrt(max(d, 1e-6)));
}

fn tr_phase_sample(d: vec3f, g: f32, u: vec2f) -> vec3f {
    var c = 1.0 - 2.0 * u.x;
    if (abs(g) > 1e-3) {
        let s = (1.0 - g * g) / (1.0 - g + 2.0 * g * u.x);
        c = (1.0 + g * g - s * s) / (2.0 * g);
    }
    c = clamp(c, -1.0, 1.0);
    let sn = sqrt(max(0.0, 1.0 - c * c));
    let a = 6.2831853 * u.y;
    return tr_basis(d) * vec3f(sn * cos(a), sn * sin(a), c);
}

// ---- camera ----

fn tr_camera(target_point: vec3f, azimuth: f32, elevation: f32, dist: f32, fov: f32) -> TrCam {
    let az = radians(azimuth);
    let el = radians(elevation);
    let eye = target_point + dist * vec3f(sin(az) * cos(el), sin(el), cos(az) * cos(el));
    var up_hint = vec3f(0.0, 1.0, 0.0);
    if (abs(elevation) > 89.0) { up_hint = vec3f(-sin(az), 0.0, -cos(az)) * sign(elevation); }
    let f = normalize(target_point - eye);
    let r = normalize(cross(f, up_hint));
    return TrCam(eye, r, cross(r, f), f, tan(radians(fov) * 0.5));
}

// A regular polygon is a fan of equal-area triangles. Uniformly choose
// an edge, then use the square root mapping for area in its triangle.
fn tr_aperture(u: vec2f, blades: f32) -> vec2f {
    if (blades < 3.0) { return tr_disk(u); }
    let sector = u.x * blades;
    let step_angle = 6.28318530718 / blades;
    let a = floor(sector) * step_angle;
    let b = a + step_angle;
    return sqrt(u.y) * mix(vec2f(cos(a), sin(a)), vec2f(cos(b), sin(b)), fract(sector));
}

/// The ray through a point of the picture (uv: 0,0 top-left) and a point of the lens.
fn tr_ray(cam: TrCam, uv: vec2f, lens: vec2f, p: Params) -> mat2x3f {
    let aspect = sw.resolution.x / sw.resolution.y;
    let dir = normalize(cam.forward + cam.right * (uv.x * 2.0 - 1.0) * cam.tan_half * aspect + cam.up * (1.0 - uv.y * 2.0) * cam.tan_half);
    var focus = p.focus_distance;
    if (focus <= 0.0) { focus = max(dot(p.focus_point - cam.eye, cam.forward), 0.01); }
    // Lens radius in meters: from a blur given as a share of the frame, and/or a physical f-number and gate height.
    var radius = p.lens_blur * focus * cam.tan_half;
    if (p.lens_fnumber > 0.0) { radius += (0.0005 * p.gate_height_mm) / cam.tan_half / (2.0 * p.lens_fnumber); }
    if (radius <= 0.0) { return mat2x3f(cam.eye, dir); }
    let sharp = cam.eye + dir * (focus / dot(dir, cam.forward));
    let lens_point = cam.eye + (cam.right * lens.x + cam.up * lens.y) * radius;
    return mat2x3f(lens_point, normalize(sharp - lens_point));
}

/// The direction a camera without a lens looks through a point of the picture.
fn tr_ray_through(cam: TrCam, uv: vec2f) -> vec3f {
    let aspect = sw.resolution.x / sw.resolution.y;
    return normalize(cam.forward + cam.right * (uv.x * 2.0 - 1.0) * cam.tan_half * aspect + cam.up * (1.0 - uv.y * 2.0) * cam.tan_half);
}

/// Where a world point lands on screen, in video pixels (z = distance in front of the camera).
fn tr_project(cam: TrCam, q: vec3f) -> vec3f {
    let aspect = sw.resolution.x / sw.resolution.y;
    let d = q - cam.eye;
    let z = dot(d, cam.forward);
    let x = dot(d, cam.right) / (z * cam.tan_half * aspect);
    let y = dot(d, cam.up) / (z * cam.tan_half);
    return vec3f((x * 0.5 + 0.5) * sw.resolution.x, (0.5 - y * 0.5) * sw.resolution.y, z);
}

// ---- guides ----

struct TrFirst { surf: TrSurf, dist: f32, first: i32, found: bool }

/// The first surface that is not a mirror or clear glass, following reflections and refractions.
/// Denoising is guided by this, so what a mirror shows stays as sharp as the mirror's own edge.
fn tr_first(o_in: vec3f, d_in: vec3f, time: f32, p: Params) -> TrFirst {
    var o = o_in;
    var d = d_in;
    var out: TrFirst;
    out.found = false;
    out.first = -1;
    var dist = 0.0;
    for (var k = 0; k < 4; k++) {
        let hit = tr_scene(o, d, 1e30, p);
        if (hit.obj == -1) {
            // A mirror or a lens showing the lighting environment: what it shows depends on the
            // direction the ray leaves in, so that direction stands in for the surface normal
            // (and a far, fixed distance for the depth). Neighbours then average only where
            // they look at nearly the same part of the sky.
            if (k > 0) {
                out.surf.mat.normal = d;
                out.dist = 60000.0;
            }
            break;
        }
        tr_travel = dist;
        let s = tr_surface(hit, o, d, time, p);
        dist += hit.t;
        if (k == 0) { out.first = hit.obj; }
        out.surf = s;
        out.dist = dist;
        out.found = true;
        if (hit.obj < 0 || s.mat.roughness > 0.25 || (s.mat.metallic < 0.5 && s.mat.transmission < 0.5)) { break; }
        var n = s.mat.normal;
        if (dot(n, d) > 0.0) { n = -n; }
        let eps = select(2e-4 * (1.0 + hit.t), tr_ray_bias(s.pos, hit.t), s.mat.transmission > 0.0);
        if (s.mat.metallic >= 0.5) {
            d = reflect(d, n);
            o = s.pos + n * eps;
        } else {
            let eta = select(s.mat.ior, 1.0 / s.mat.ior, dot(s.ng, d) < 0.0);
            let r = refract(d, n, eta);
            if (dot(r, r) < 0.5) {
                d = reflect(d, n);
                o = s.pos + n * eps;
            } else {
                d = r;
                o = s.pos - n * eps;
            }
        }
    }
    return out;
}

// ---- the light cache (fast mode) ----
//
// Bounced light changes slowly across a surface and hardly at all between frames, yet every
// path used to find it again from nothing. The cache is a table of small cells of space (one
// per \`cache_cell\` meters, per facing): each holds the average light that a white matte
// surface there would send back. A compute kernel fills it with a few hundred thousand
// samples a frame; paths read it at their second surface and stop.
//CACHEDECL
fn tr_cache_slot(pos: vec3f, ng: vec3f, p: Params) -> vec2u {
    let c = vec3i(floor(pos / p.cache_cell));
    let a = abs(ng);
    var face = 0u;
    var side = ng.x;
    if (a.y >= a.x && a.y >= a.z) { face = 2u; side = ng.y; } else if (a.z >= a.x) { face = 4u; side = ng.z; }
    if (side < 0.0) { face += 1u; }
    let h = hash_u32((bitcast<u32>(c.x) * 73856093u) ^ (bitcast<u32>(c.y) * 19349663u) ^ (bitcast<u32>(c.z) * 83492791u) ^ (face * 2654435761u));
    return vec2u(h % TR_CELLS, hash_u32(h + 0x9e3779b9u + face) | 1u);
}

/// The light a white matte surface here sends back (a = 0 if the cache does not know yet).
fn tr_cache_read(pos: vec3f, ng: vec3f, rng: ptr<function, u32>, p: Params) -> vec4f {
//CACHEREAD
    return vec4f(0.0);
}

// ---- the integrator ----

// A few ray-space ULPs plus a short minimum for small tabletop scenes.
// In particular, a skip cannot routinely jump over a thin glass wall.
fn tr_ray_bias(x: vec3f, t: f32) -> f32 {
    return max(0.000004, 2.0e-6 * max(t, tr_max3(abs(x))));
}

// Each path integrates over three continuous, overlapping sensor responses.
// Inverting their triangular CDFs keeps a white spectrum neutral even at 1 spp.
fn tr_sensor(u: f32, lo: f32, peak: f32, hi: f32) -> f32 {
    let span = hi - lo;
    if (span*u < peak-lo) { return lo + sqrt(u * span * (peak-lo)); }
    return hi - sqrt((1.0-u) * span * (hi-peak));
}
//SPECTRAL
var<private> tr_sun_power: vec3f = vec3f(1.0);
fn tr_index_at(ior: f32, abbe: f32, nm: f32) -> f32 {
    if (abbe <= 0.0 || nm < 1.0) { return ior; }
    // Fit n(lambda) = A + B / lambda² from n_d and the F-C interval.
    let spread = (ior - 1.0) / max(abbe, 1.0);
    let factor = (1.0/(nm*nm) - 1.0/(587.56*587.56)) / (1.0/(486.13*486.13) - 1.0/(656.27*656.27));
    return max(1.0, ior + spread * factor);
}

// Explicit coefficient fields remain ballistic in spectral regions with
// zero scattering. A hand-written hook can also enable this zero limit.
fn tr_solid_body(m: Surface) -> bool {
    return TR_SOLID && (m.coefficientWalk || any(m.scattering > vec3f(0.0)));
}

// Homogeneous coefficients sampled at the entry. A separate bounded walk
// keeps interior collisions from exhausting the scene's surface bounce budget.
struct TrSolidExit {
    pos: vec3f, normal: vec3f, outgoing: vec3f, energy: vec3f,
    distance: f32, scattered: bool,
}

fn tr_solid_walk(id: i32, entry: vec3f, direction: vec3f, m: Surface,
                 initial: vec3f, rng: ptr<function, u32>, time: f32, p: Params) -> TrSolidExit {
    var result: TrSolidExit;
    let sigma_s = clamp(m.scattering, vec3f(0.0), vec3f(1e6));
    let sigma_t = sigma_s + clamp(m.absorption, vec3f(0.0), vec3f(1e9));
    let g = clamp(m.scatterAnisotropy, -0.999, 0.999);
    var energy = initial;
    var at = entry;
    var dir = direction;
    for (var k = 0; k < 128; k++) {
        // Choose a flight from a mixture of three exponentials. Proposal
        // weights follow the surviving packet, so a near-black channel
        // cannot drive large weights on later flights.
        let total = dot(energy, vec3f(1.0));
        if (total <= 1e-12) { break; }
        let probability = energy / total;
        let pick = tr_rand(rng);
        let rate = select(select(sigma_t.b, sigma_t.g, pick < probability.r + probability.g),
                          sigma_t.r, pick < probability.r);
        var flight = 1e30;
        if (rate > 0.0) { flight = min(1e30, -log(max(1.0 - tr_rand(rng), 5e-8)) / rate); }
        let h = tr_scene(at, dir, flight, p);
        let boundary = h.obj != -1;
        if (boundary && h.obj != id) { break; }
        let distance = select(flight, h.t, boundary);
        let survive = exp(-sigma_t * distance);
        // The PDF is a survival probability at an interface and a density
        // at a collision. Sigma_s / sigma_t is the local scattering albedo.
        let normalizer = select(sigma_t * survive, survive, boundary);
        let mass = dot(probability, normalizer);
        if (mass <= 1e-30) { break; }
        energy = energy * select(sigma_s * survive, survive, boundary) / mass;
        if (tr_max3(energy) <= 1e-12) { break; }
        result.distance += distance;
        if (boundary) {
            let s = tr_surface(h, at, dir, time, p);
            if (dot(s.ng, dir) <= 0.0) { break; }
            let cosine = clamp(dot(s.ng, dir), 1e-6, 1.0);
            let exit_dir = refract(dir, -s.ng, m.ior);
            if (tr_rand(rng) >= tr_fresnel(cosine, m.ior) && dot(exit_dir, exit_dir) > 0.5) {
                result.pos = s.pos;
                result.normal = s.ng;
                result.energy = energy;
                result.outgoing = normalize(exit_dir);
                return result;
            }
            // A Fresnel reflection (including total internal reflection)
            // leaves the packet inside the solid. Its probability paid for it.
            dir = reflect(dir, s.ng);
            at = s.pos - s.ng * tr_ray_bias(s.pos, h.t);
        } else {
            result.scattered = true;
            at += dir * flight;
            dir = normalize(tr_phase_sample(dir, g, vec2f(tr_rand(rng), tr_rand(rng))));
        }
        if (k >= 3) {
            let keep = clamp(tr_max3(energy), 0.05, 1.0);
            if (tr_rand(rng) >= keep) { break; }
            energy /= keep;
        }
    }
    // Zero residual energy for an invalid, absorbed or truncated path.
    return result;
}

// Direct connections to a fixed light sample keep their straight visibility
// segment. A separate Snell direction provides the local Fresnel angle at
// subsequent interfaces, including oblique rays through a parallel slab.
// The photon estimator replaces this approximation for concentrated sunlight.
fn tr_shadow(o: vec3f, d: vec3f, tmax: f32, p: Params, time: f32, opaque_glass: bool) -> vec3f {
    if (d.y < -1e-6 && o.y > 0.0 && p.floor_mode > 0.5 && p.floor_mode < 2.5) {
        let t = -o.y / d.y;
        if (t < tmax && distance((o + d*t).xz, p.floor_center.xz) < p.floor_radius*5.5) { return vec3f(0.0); }
    }
    if (!TR_GLASS) {
        return vec3f(select(1.0, 0.0, tr_shadow_hit(o, d, tmax, true).obj >= 0));
    }
    var through = vec3f(1.0);
    var medium = vec4f(0.0, 0.0, 0.0, 1.0);
    var outer: array<vec4f, 8>;
    var layers = 0;
    var direction = d;
    var last = 0.0;
    var cursor = 0.0;
    for (var k = 0; k < 48; k++) {
        var h = tr_shadow_hit(o + d*cursor, d, tmax - cursor, false);
        if (h.obj < 0) {
            // The source can itself be inside a dielectric.
            if (layers > 0 && tmax < 1e29) { through *= exp(-medium.rgb * (tmax-last)); }
            return through;
        }
        if (tr_objects[h.obj].passes_light < 0.5) { return vec3f(0.0); }
        h.t += cursor;
        let s = tr_surface(h, o, d, time, p);
        var m = s.mat;
        // Direct rays through scattering solids carry only ballistic light.
        let solid = tr_solid_body(m);
        if (solid) {
            m.transmission = 1.0;
            m.absorption = max(m.absorption, vec3f(0.0)) + clamp(m.scattering, vec3f(0.0), vec3f(1e6));
            m.color = vec3f(1.0);
        }
        if (TR_DISPERSE && m.abbe > 0.0 && m.transmission > 0.0) {
            m.ior = tr_index_at(m.ior, m.abbe, tr_nm);
            tr_disperse = true;
        }
        let glass = clamp(m.transmission * (1.0 - m.metallic), 0.0, 1.0);
        if (layers > 0) { through *= exp(-medium.rgb * (h.t-last)); }
        if (glass <= 0.0) {
            through *= m.color * clamp(m.translucency * (1.0-m.metallic), 0.0, 1.0);
        } else {
            if (opaque_glass && !solid) { return vec3f(0.0); }
            let enter = dot(d, s.ng) < 0.0;
            var ni = medium.a;
            var nt = max(m.ior, 0.0001);
            if (enter) {
                if (layers >= 8) { return vec3f(0.0); }
                outer[layers] = medium;
                layers++;
                medium = vec4f(max(m.absorption, vec3f(0.0)), nt);
            } else if (layers > 0) {
                layers--;
                medium = outer[layers];
                nt = medium.a;
            } else {
                // Shadow origin inside a transparent object.
                ni = nt;
                nt = 1.0;
                through *= exp(-max(m.absorption, vec3f(0.0)) * (h.t-last));
            }
            var normal = m.normal;
            if (dot(direction, normal) > 0.0) { normal = -normal; }
            let eta = ni/nt;
            let fresnel = tr_fresnel(clamp(-dot(direction, normal), 1e-5, 1.0), eta);
            through *= m.color * (glass * (1.0 - fresnel));
            direction = refract(direction, normal, eta);
        }
        if (tr_max3(through) <= 1e-6) { return vec3f(0.0); }
        last = h.t;
        cursor = h.t + tr_ray_bias(s.pos, h.t);
        if (cursor >= tmax) { return through; }
    }
    // An exhausted walk must never leak light through additional blockers.
    return vec3f(0.0);
}

// Multiple importance sampling for volume scattering. A small light or
// bright region in a panorama is rarely found by sampling the phase alone.
fn tr_volume_weight(phase: f32, pdf: f32, follow: bool) -> f32 {
    if (pdf <= 0.0) { return 0.0; }
    if (!follow) { return phase / pdf; }
    return phase * pdf / (pdf*pdf + phase*phase);
}

fn tr_volume_direct(x: vec3f, d: vec3f, rng: ptr<function, u32>, time: f32,
                    p: Params, environment: bool, follow: bool) -> vec3f {
    var radiance = vec3f(0.0);
    if (environment) {
        let ed = tr_direct_dir(vec2f(tr_rand(rng), tr_rand(rng)), tr_rand(rng));
        let pe = tr_direct_pdf(ed);
        let phase = tr_phase(dot(d, ed), p.fog_anisotropy);
        let reach = tr_shadow(x, ed, 1e30, p, time, false) * tr_fog_through(x, ed, 1e30, rng, time, p);
        radiance += tr_env(ed, p) * reach * tr_volume_weight(phase, pe, follow);
    }
    if (p.lights > 0.5) {
        let ld = tr_light_dir(x, vec2f(tr_rand(rng), tr_rand(rng)), rng, p);
        if (dot(ld,ld) > 0.5) {
            let hit = tr_nearest_light(x, ld, p);
            if (hit.obj >= 0) {
                let emitter = tr_surface(hit, x, ld, time, p);
                let end = max(0.0, hit.t - tr_ray_bias(emitter.pos, hit.t));
                let reach = tr_shadow(x, ld, end, p, time, false) * tr_fog_through(x, ld, hit.t, rng, time, p);
                let phase = tr_phase(dot(d,ld), p.fog_anisotropy);
                radiance += emitter.mat.emissive * reach * tr_volume_weight(phase, tr_light_pdf(x, ld, p), follow);
            }
        }
    }
    return radiance;
}

/// An invisible floor shows only how much light the objects take away from it.
fn tr_catcher(x: vec3f, rng: ptr<function, u32>, p: Params, time: f32) -> f32 {
    let up = vec3f(0.0, 1.0, 0.0);
    let o = x + up * 2e-3;
    let sun = normalize(p.sun_dir);
    let es = luma(p.sun_color * tr_sun_power) * max(sun.y, 0.0);
    var vs = 0.0;
    if (es > 0.0) {
        let ls = tr_cone(sun, cos(radians(max(p.sun_angle, 0.05))), vec2f(tr_rand(rng), tr_rand(rng)));
        vs = luma(tr_shadow(o, ls, 1e30, p, time, false));
    }
    let dir = tr_cosine(up, vec2f(tr_rand(rng), tr_rand(rng)));
    let ea = 3.14159265 * luma(tr_env(dir, p));
    let ve = luma(tr_shadow(o, dir, 1e30, p, time, false));
//ENVMAP    // A panorama is bright in some directions and dark in others, so each direction counts by
//ENVMAP    // its share of all the light the floor receives (the blurred panorama, looking up, is that total).
//ENVMAP    let all = es + 3.14159265 * luma(textureSampleLevel(tr_envsoft, repeat_sampler, vec2f(0.5, 0.0), 0.0).rgb) * p.env_intensity;
//ENVMAP    if (true) { return clamp((es * (1.0 - vs) + ea * (1.0 - ve)) / max(all, 1e-4), 0.0, 4.0) * step(1e-4, all); }
    return clamp(1.0 - (es * vs + ea * ve) / max(es + ea, 1e-6), 0.0, 1.0);
}

/// Light arriving along one camera ray: premultiplied color and coverage.
fn tr_path(o_in: vec3f, d_in: vec3f, rng: ptr<function, u32>, time: f32, p: Params) -> vec4f {
    if (TR_WAVE) {
        let count = max(1u, tr_total);
        let perm = tr_permute(tr_index, count, tr_pattern ^ 0x36223b15u);
        tr_waves = tr_wavelengths((f32(perm) + tr_jitter(tr_index, tr_pattern ^ 0x21d23b15u)) / f32(count));
    }
    tr_sun_power = tr_illuminant(tr_waves);
    if (!TR_DISPERSE) { return tr_trace_band(o_in, d_in, rng, time, p); }
    let seed_in = *rng;
    var result = vec4f(0.0);
    var other = vec3f(0.0);
    tr_disperse = false;
    // Reuse all the random decisions up to the first dispersive boundary.
    // An ordinary ray costs a single walk even with dispersive objects in view.
    for (var band = 0u; band < 3u; band++) {
        tr_nm = tr_waves[band];
        *rng = seed_in;
        let sample_rgb = tr_trace_band(o_in, d_in, rng, time, p);
        if (!tr_disperse) { return sample_rgb; }
        result[band] = sample_rgb[band];
        result.a += sample_rgb.a / 3.0;
        other[band] = tr_other[band];
    }
    tr_other = other;
    return result;
}
fn tr_trace_band(o_in: vec3f, d_in: vec3f, rng: ptr<function, u32>, time: f32, p: Params) -> vec4f {
    var o = o_in;
    var d = d_in;
    var light = vec3f(0.0);
    var thr = vec3f(1.0);
    // Beer-Lambert absorption in nested dielectric solids. Leave the state
    // unchanged on internal reflection. The exterior is air, without a tint.
    var medium = vec4f(0.0, 0.0, 0.0, 1.0);
    var outer: array<vec4f, 8>;
    var layers = 0;
    // How the previous step chose this ray, which decides how light found by flying into it counts:
    // 0 = camera or mirror-like (count it fully), 1 = a surface that also sampled lights directly
    // (weigh the two against each other by prev_pdf), 2 = a fog particle with phase sampling.
    var prev_kind = 0;
    var prev_pdf = 0.0;
    // A diffuse bounce followed by transmission is sampled by the sun
    // photon map. Do not count the same path again when it hits the sun.
    var from_diffuse = false;
    var photon_path = false;
    // Cavity maps describe unresolved indirect visibility. Keep explicit
    // lights, including emissive surfaces, unattenuated.
    var prev_occlusion = 1.0;
    // True while the ray has only passed straight through clear glass: what it then finds
    // behind the stage (nothing, or the invisible floor) should show through, like the 2D backdrop does.
    var see_through = true;
    // How solid the first thing seen is (the floor thins out far away).
    var cover = 1.0;
    let sun = normalize(p.sun_dir);
    let cos_max = cos(radians(max(p.sun_angle, 0.05)));
    let omega = 6.2831853 * (1.0 - cos_max);
    let max_depth = i32(p.bounces);
    let sample_env = (p.env < 0.5 || TR_PANORAMA) && p.env_intensity > 0.0;
    // (tr_split) Light added at the first surface that is not its colored base's; whether
    // everything after it is "other" too (haze before it, or the bounce took the highlight);
    // and how much light there was once the first surface was done.
    var other0 = vec3f(0.0);
    var all_other = false;
    var rest_other = false;
    var after0 = vec3f(0.0);
    tr_other = vec3f(0.0);
    tr_travel = 0.0;
    tr_cone_spread = 0.0;
    for (var depth = 0; depth <= max_depth; depth++) {
        // Which evenly spread sets this bounce draws from (see tr_pair).
        var dim = 1000u;
        if (depth < 4) { dim = 2u + u32(depth) * 5u; }
        var hit: TrHit;
        let placed = depth == 0 && tr_start;
        if (placed) { hit = TrHit(tr_start_t, -3, 0u, vec2f(0.0)); } else if (depth == 0 && tr_have) { hit = tr_given; } else { hit = tr_scene(o, d, 1e30, p); }

        if (layers > 0) {
            if (hit.obj != -1) { thr *= exp(-medium.rgb * hit.t); }
        } else if (p.fog_density > 0.0 && !placed) {
            let ts = tr_fog_scatter(o, d, hit.t, rng, time, p);
            if (ts >= 0.0) {
                thr *= prev_occlusion;
                prev_occlusion = 1.0;
                if (depth == 0) { all_other = true; }
                let x = o + d * ts;
                if (tr_max3(p.fog_color) <= 0.0) { break; }
                var scatter_light = tr_volume_direct(x, d, rng, time, p, sample_env, depth < max_depth);
                if (tr_max3(p.sun_color) > 0.0) {
                    let ls = tr_cone(sun, cos_max, vec2f(tr_rand(rng), tr_rand(rng)));
                    let reach = tr_shadow(x, ls, 1e30, p, time, false) * tr_fog_through(x, ls, 1e30, rng, time, p);
                    scatter_light += tr_phase(dot(d, ls), p.fog_anisotropy) * p.sun_color * tr_sun_power * reach;
                }
                light += tr_clamp(thr * p.fog_color * scatter_light, depth + 1, p);
                let turned = tr_phase_sample(d, p.fog_anisotropy, vec2f(tr_rand(rng), tr_rand(rng)));
                prev_pdf = tr_phase(dot(d,turned), p.fog_anisotropy);
                tr_travel += ts;
                tr_cone_spread = 0.25;
                d = turned;
                o = x;
                thr *= p.fog_color;
                prev_kind = 2;
                from_diffuse = false;
                photon_path = false;
                see_through = false;
                if (depth >= 2) {
                    let q = clamp(tr_max3(thr), 0.05, 1.0);
                    if (tr_rand(rng) > q) { break; }
                    thr /= q;
                }
                continue;
            }
        }

        // Under a panorama the invisible floor only catches shadows: light bounced toward it
        // sees the panorama's own ground instead of a grey stand-in.
        if (hit.obj == -1 || (hit.obj == -2 && !see_through && p.floor_mode > 2.5)) {
            if (depth == 0) { all_other = true; }
            if (see_through && p.backdrop < 0.5) { tr_other = light; return vec4f(light, 1.0 - clamp(luma(thr), 0.0, 1.0)); }
            var arriving = tr_env(d, p) * prev_occlusion;
            // (Straight from the cache's surface: the sun and the softboxes are its reader's to add.)
            let direct_only = tr_indirect && depth == 1 && prev_kind == 1;
            if (sample_env && prev_kind != 0) {
                // The softboxes were also sampled directly at the last surface: share the credit.
                let pe = tr_direct_pdf(d);
                arriving *= prev_pdf * prev_pdf / (prev_pdf * prev_pdf + pe * pe);
                if (direct_only && pe > 0.0) { arriving = vec3f(0.0); }
            }
            if (dot(d, sun) > cos_max && prev_kind != 2 && !direct_only && !photon_path) {
                var w = 1.0;
                if (prev_kind == 1) { w = prev_pdf * prev_pdf / (prev_pdf * prev_pdf + 1.0 / (omega * omega)); }
                arriving += p.sun_color * tr_sun_power / omega * w;
            }
            light += tr_clamp(thr * arriving, depth, p);
            break;
        }

        var s: TrSurf;
        sw_lobe_sample = true;
        sw_lobe_seed = tr_pattern ^ hash_u32(tr_index * 16777619u + u32(depth));
        if (placed) { s = tr_start_surf; } else { s = tr_surface(hit, o, d, time, p); }
        sw_lobe_sample = false;
        var m = s.mat;
        if (TR_DISPERSE && m.abbe > 0.0 && (m.transmission > 0.0 || tr_solid_body(m))) {
            m.ior = tr_index_at(m.ior, m.abbe, tr_nm);
            tr_disperse = true;
        }
        if (hit.obj == -2 && see_through) {
            if (p.floor_mode < 1.5 || p.floor_mode > 2.5) {
                let shade = tr_catcher(s.pos, rng, p, time);
                tr_other = light;
                return vec4f(light, 1.0 - clamp(luma(thr), 0.0, 1.0) * (1.0 - shade));
            }
            // A visible floor has no edge: it thins out with distance. (As a weight on the
            // sample, not a coin flip: the far floor is where the camera sees the most of it.)
            if (depth == 0) {
                cover = 1.0 - smoothstep(p.floor_radius * 2.2, p.floor_radius * 5.5, distance(s.pos.xz, p.floor_center.xz));
                if (cover <= 0.0) { return vec4f(0.0); }
            }
        }
        var v = -d;
        var ng = s.ng;
        let entering = dot(ng, v) > 0.0;
        if (!entering) { ng = -ng; }
        var n = m.normal;
        if (dot(n, ng) < 0.0) { n = -n; }
        if (dot(n, v) <= 1e-4) { n = ng; }
        var eps = select(2e-4 * (1.0 + hit.t), tr_ray_bias(s.pos, hit.t), m.transmission > 0.0);

        // Coefficient-driven subsurface transport. Keep the dielectric skin's
        // glossy lobe apart from the random walk (one sample, two estimators).
        if (tr_solid_body(m) && entering && hit.obj >= 0) {
            m.ior = clamp(m.ior, 1.0, 16.0);
            let fin = tr_fresnel(clamp(dot(n, v), 1e-5, 1.0), 1.0 / m.ior);
            let skin = select(0.0, clamp(fin, 0.08, 0.96), m.ior > 1.0);
            m.scatter = 0.0;
            eps = tr_ray_bias(s.pos, hit.t);
            if (tr_rand(rng) < skin) {
                m.color = vec3f(0.0);
                m.scattering = vec3f(0.0);
                m.coefficientWalk = false;
                thr /= skin;
            } else {
                var inside = refract(-v, n, 1.0 / m.ior);
                if (dot(inside, ng) >= 0.0) { inside = refract(-v, ng, 1.0 / m.ior); }
                let energy = thr * ((1.0 - fin) / (1.0 - skin));
                let walk = tr_solid_walk(hit.obj, s.pos - ng * eps, normalize(inside), m, energy, rng, time, p);
                if (tr_max3(walk.energy) <= 0.0) { break; }
                thr = walk.energy;
                ng = walk.normal;
                eps = tr_ray_bias(walk.pos, walk.distance);
                tr_travel += walk.distance;
                if (!walk.scattered) {
                    // Unscattered light preserves the Snell direction, including
                    // possible internal reflections. No diffuse exit for clear paths.
                    o = walk.pos + ng * eps;
                    d = walk.outgoing;
                    tr_travel += hit.t;
                    if (depth == 0) { all_other = true; }
                    continue;
                }
                // Diffusion approximation only for the angular distribution
                // after escape. Direct lights are sampled at the exit point.
                n = ng;
                v = ng;
                m = sw_base(vec3f(1.0), 0.0, 1.0, vec3f(0.0), n, 1.0, 0.0, 1.0, 0.0, 0.0);
                s = TrSurf(walk.pos, ng, m);
                tr_cone_spread = 0.25;
            }
        }

        // A body light goes into: wax, fruit, marble, skin. What does not bounce off its skin
        // enters, wanders inside — a step, a change of direction, a little color taken each time —
        // and leaves somewhere else. From there on the path carries on as from a matte white
        // surface at the place it came out; the color is what the wandering left of the light.
        if (m.scatter > 0.0 && entering && hit.obj >= 0 && m.metallic < 0.5 && m.transmission < 0.5) {
            let fin = tr_fres(tr_f0(m.ior), max(dot(n, v), 1e-4));
            let skin = clamp(tr_coat_chance(fin, m.color), 0.02, 0.98);
            if (tr_rand(rng) < skin) {
                // This sample is the skin's own highlight: no base under it.
                m.color = vec3f(0.0);
                m.scatter = 0.0;
                thr /= skin;
            } else {
                thr *= (1.0 - fin) / (1.0 - skin);
                // The share of light each change of direction keeps, such that the body as a whole shows its color (van de Hulst).
                let c = clamp(m.color, vec3f(0.0), vec3f(0.999));
                let q = vec3f(4.09712) + 4.20863 * c - sqrt(vec3f(9.59217) + 41.6808 * c + 17.7126 * c * c);
                let keep = vec3f(1.0) - q * q;
                var at = s.pos - ng * eps;
                var dir = tr_cosine(-n, vec2f(tr_rand(rng), tr_rand(rng)));
                var out_hit = TrHit(0.0, -1, 0u, vec2f(0.0));
                var found = false;
                for (var k = 0; k < 64; k++) {
                    let step_len = -log(max(1.0 - tr_rand(rng), 1e-6)) * m.scatter;
                    let h = tr_scene(at, dir, step_len, p);
                    if (h.obj != -1) { out_hit = h; found = true; break; }
                    at += dir * step_len;
                    thr *= keep;
                    let z = 1.0 - 2.0 * tr_rand(rng);
                    let rr = sqrt(max(1.0 - z * z, 0.0));
                    let phi = 6.2831853 * tr_rand(rng);
                    dir = vec3f(rr * cos(phi), z, rr * sin(phi));
                }
                if (!found) { break; }
                s = tr_surface(out_hit, at, dir, time, p);
                ng = s.ng;
                if (dot(ng, dir) < 0.0) { ng = -ng; }
                n = ng;
                v = ng;
                eps = 2e-4 * (1.0 + out_hit.t);
                m = sw_base(vec3f(1.0), 0.0, 1.0, vec3f(0.0), n, 1.0, 0.0, 1.0, 0.0, 0.0);
            }
        }

        if (tr_max3(m.emissive) > 0.0) {
            var w = 1.0;
            if (prev_kind != 0 && hit.obj >= 0 && p.lights > 0.5) {
                if (tr_is_light(hit.obj, p)) {
                    let pl = tr_light_pdf(o, d, p);
                    w = prev_pdf * prev_pdf / (prev_pdf * prev_pdf + pl * pl);
                    if (tr_indirect && depth == 1) { w = 0.0; }
                }
            }
            let glow = tr_clamp(thr * m.emissive * w, depth, p);
            light += glow;
            if (depth == 0) { other0 += glow; }
        }

        thr *= prev_occlusion;
        if (placed) { m.occlusion = 1.0; }

        // Fast mode: the bounced light arriving at this surface is already known (the light
        // cache), so the path ends here, once the direct light below has been added. Only after
        // a wide bounce — through a sharp reflection the cache's cells would show. (The direct
        // light then takes all the credit: no bounce follows to share it with.)
        var cached = vec3f(0.0);
        var stop = false;
        if (p.cache > 0.5 && depth >= 1 && (prev_kind == 2 || (prev_kind == 1 && prev_pdf < 1.0)) && m.metallic < 0.5 && m.transmission < 0.5) {
            let known = tr_cache_read(s.pos, ng, rng, p);
            if (known.a > 0.5) {
                cached = known.rgb;
                stop = true;
            }
        }
        // The cache's own paths: no direct light at the surface they start on.
        let lit = !(tr_indirect && placed);

        // Objects that give off light, sampled directly: aim at one and see what the ray meets.
        if (p.lights > 0.5 && lit) {
            let ld = tr_light_dir(s.pos, tr_pair(dim + 2u, rng), rng, p);
            if (dot(ld, ld) > 0.5 && (dot(ng, ld) > 0.0 || m.translucency > 0.0)) {
                let e2 = tr_eval(m, n, v, ld);
                if (e2.pdf > 0.0) {
                    let start = s.pos + ng * eps * sign(dot(ng, ld));
                    // Is the nearest surface along this ray a light-giving one, and which? The same
                    // answer as tr_scene's, found cheaply: the nearest hit among the (few) lights,
                    // then a test that stops at the first other thing in the way.
                    var lh = tr_nearest_light(start, ld, p);
                    let end = max(0.0, lh.t - tr_ray_bias(start + ld*lh.t, lh.t));
                    if (lh.obj >= 0) {
                        if (tr_is_light(lh.obj, p)) {
                            let ls2 = tr_surface(lh, start, ld, time, p);
                            let pl = tr_light_pdf(s.pos, ld, p);
                            let reach = tr_shadow(start, ld, end, p, time, false) * tr_fog_through(start, ld, lh.t, rng, time, p);
                            var share = pl / (pl * pl + e2.pdf * e2.pdf);
                            if (stop) { share = 1.0 / pl; }
                            let add = tr_clamp(thr * e2.f * ls2.mat.emissive * (reach * share), depth, p);
                            light += add;
                            if (depth == 0) { other0 += add * tr_highlight_share(e2); }
                        }
                    }
                }
            }
        }

        // The studio softboxes or environment cells, sampled directly: they are small and bright, and a bounce
        // finds them only by luck.
        if (sample_env && lit) {
            let ed = tr_direct_dir(tr_pair(dim + 1u, rng), tr_rand(rng));
            var ee = tr_eval(m, n, v, ed);
            ee.f -= ee.diffuse * (1.0 - m.occlusion);
            ee.diffuse *= m.occlusion;
            if (ee.pdf > 0.0 && (dot(ng, ed) > 0.0 || m.translucency > 0.0)) {
                let start = s.pos + ng * eps * sign(dot(ng, ed));
                // The floor hides what lies below the horizon.
                var open = true;
                if (ed.y < -1e-6 && start.y > 0.0 && p.floor_mode > 0.5 && p.floor_mode < 2.5) {
                    let reach_floor = start + ed * (-start.y / ed.y);
                    open = distance(reach_floor.xz, p.floor_center.xz) >= p.floor_radius * 5.5;
                }
                if (open) {
                    let reach = tr_shadow(start, ed, 1e30, p, time, false) * tr_fog_through(start, ed, 1e30, rng, time, p);
                    // Weighed against the chance a bounce would have gone this way. Written so that a
                    // direction that falls a hair outside every softbox (pe = 0) counts for nothing
                    // instead of dividing by zero.
                    let pe = tr_direct_pdf(ed);
                    var share = pe / (pe * pe + ee.pdf * ee.pdf);
                    if (stop) { share = select(0.0, 1.0 / pe, pe > 0.0); }
                    let add = tr_clamp(thr * ee.f * tr_env(ed, p) * reach * share, depth, p);
                    light += add;
                    if (depth == 0) { other0 += add * tr_highlight_share(ee); }
                }
            }
        }

        // Gather incoming irradiance under the local diffuse BRDF. This
        // contribution can arrive even when the sun is behind this surface.
        let diffuse_receiver = TR_PHOTONS && m.transmission <= 0.0 && m.metallic < 1.0 && m.translucency < 1.0;
        if (diffuse_receiver && lit && tr_max3(p.sun_color) > 0.0) {
            let fv = tr_fres(tr_f0(m.ior), clamp(dot(n, v), 0.0, 1.0));
            let response = m.color * ((1.0-m.metallic) * (1.0-m.translucency) * (1.0-fv) / 3.14159265);
            let coat_pass = tr_film_pass(m, max(dot(n,v), 0.0), 0.67);
            let caustic = response * coat_pass * p.sun_color * tr_irradiance(s.pos, ng, hit.obj);
            light += tr_clamp(thr * caustic, depth, p);
        }

        // The sun, sampled directly.
        let ls = tr_cone(sun, cos_max, tr_pair(dim, rng));
        let e = tr_eval(m, n, v, ls);
        if (e.pdf > 0.0 && (dot(ng, ls) > 0.0 || m.translucency > 0.0) && tr_max3(p.sun_color) > 0.0 && lit) {
            let start = s.pos + ng * eps * sign(dot(ng, ls));
            let reach = tr_shadow(start, ls, 1e30, p, time, diffuse_receiver) * tr_fog_through(start, ls, 1e30, rng, time, p);
            var w = 1.0 / (1.0 + e.pdf * e.pdf * omega * omega);
            if (stop) { w = 1.0; }
            let add = tr_clamp(thr * e.f * p.sun_color * tr_sun_power * reach * w, depth, p);
            light += add;
            if (depth == 0) { other0 += add * tr_highlight_share(e); }
        }

        if (stop) {
            light += tr_clamp(thr * m.color * cached * m.occlusion, depth, p);
            break;
        }

        var boundary = m;
        if (m.transmission > 0.0 && layers > 0) {
            // Fresnel and Snell both depend on the *ratio* across the boundary.
            var outside = medium.a;
            if (!entering) { outside = outer[layers - 1].a; }
            boundary.ior = max(1e-4, m.ior) / outside;
        }
        let next = tr_sample(boundary, n, v, entering, tr_pair(dim + 3u, rng), tr_pair(dim + 4u, rng));
        if (depth == 0 && !all_other) {
            after0 = light;
            rest_other = !next.diffuse;
        }
        if (!next.ok) { break; }
        if (!next.delta) {
            from_diffuse = diffuse_receiver && next.diffuse;
            photon_path = false;
        }
        if (next.delta && dot(next.dir, ng) < 0.0 && hit.obj >= 0) {
            photon_path = from_diffuse;
            if (entering && layers < 8) {
                outer[layers] = medium;
                medium = vec4f(max(m.absorption, vec3f(0.0)), max(m.ior, 1e-4));
                layers += 1;
            } else if (!entering && layers > 0) {
                layers -= 1;
                medium = outer[layers];
            }
        }
        // Secondary lobes broaden the cone. Cap at a diffuse footprint.
        tr_travel += hit.t;
        tr_cone_spread = min(0.25, tr_cone_spread + select(0.25 * m.roughness * m.roughness, 0.25, next.diffuse));
        thr *= next.weight;
        prev_occlusion = select(1.0, m.occlusion, next.diffuse);
        prev_kind = select(1, 0, next.delta);
        prev_pdf = next.pdf;
        see_through = see_through && next.delta && dot(next.dir, ng) < 0.0;
        o = s.pos + ng * eps * sign(dot(next.dir, ng));
        d = next.dir;
        if (depth >= 2) {
            let q = clamp(tr_max3(thr), 0.05, 1.0);
            if (tr_rand(rng) > q) { break; }
            thr /= q;
        }
    }
    if (tr_split) {
        if (all_other) {
            tr_other = light;
        } else {
            tr_other = other0 + select(vec3f(0.0), light - after0, rest_other);
        }
        tr_other *= cover;
    }
    return vec4f(light * cover, cover);
}

/// The share of a light sample at a surface that came off its highlight rather than its base.
fn tr_highlight_share(e: TrEval) -> vec3f {
    return clamp(vec3f(1.0) - e.diffuse / max(e.f, vec3f(1e-12)), vec3f(0.0), vec3f(1.0));
}
`;

// How rays find surfaces. Software: every object has its own hierarchy, walked here in WGSL
// (works on any GPU and in a browser). Hardware: the GPU's ray-tracing structure and ray queries.
const GEOMETRY_SOFT = /* wgsl */ `/// Where a ray enters a box (1e30 if it misses or the box is beyond tmax).
fn tr_box(lo: vec3f, hi: vec3f, ro: vec3f, inv: vec3f, tmax: f32) -> f32 {
    let a = (lo - ro) * inv;
    let b = (hi - ro) * inv;
    let t0 = min(a, b);
    let t1 = max(a, b);
    let near = max(max(t0.x, t0.y), max(t0.z, 0.0));
    let far = min(min(t1.x, t1.y), min(t1.z, tmax));
    return select(1e30, near, near <= far);
}

/// Ray against one triangle: (t, u, v), or t < 0 for a miss.
fn tr_tri(k: u32, ro: vec3f, rd: vec3f, tmax: f32) -> vec3f {
    let e1 = tr_tris[k].e1.xyz;
    let e2 = tr_tris[k].e2.xyz;
    let pv = cross(rd, e2);
    let det = dot(e1, pv);
    if (det == 0.0) { return vec3f(-1.0); }
    let inv = 1.0 / det;
    let s = ro - tr_tris[k].v0.xyz;
    let u = dot(s, pv) * inv;
    if (u < 0.0 || u > 1.0) { return vec3f(-1.0); }
    let q = cross(s, e1);
    let v = dot(rd, q) * inv;
    if (v < 0.0 || u + v > 1.0) { return vec3f(-1.0); }
    let t = dot(e2, q) * inv;
    if (t <= 0.0 || t >= tmax) { return vec3f(-1.0); }
    return vec3f(t, u, v);
}

/// Walk one mesh's hierarchy. Returns (t, u, v, triangle) with t < 0 for a miss.
fn tr_mesh(node_base: u32, tri_base: u32, ro: vec3f, rd: vec3f, tmax_in: f32, any_hit: bool) -> vec4f {
    var best = vec4f(-1.0, 0.0, 0.0, 0.0);
    var tmax = tmax_in;
    let inv = 1.0 / rd;
    var stack: array<u32, 32>;
    var sp = 0;
    var node = 0u;
    loop {
        let a = tr_nodes[node_base + node].a;
        let b = tr_nodes[node_base + node].b;
        var pop = false;
        if (b > 0u) {
            for (var k = a; k < a + b; k++) {
                let h = tr_tri(tri_base + k, ro, rd, tmax);
                if (h.x > 0.0) {
                    tmax = h.x;
                    best = vec4f(h, f32(k));
                    if (any_hit) { return best; }
                }
            }
            pop = true;
        } else {
            let dl = tr_box(tr_nodes[node_base + a].lo, tr_nodes[node_base + a].hi, ro, inv, tmax);
            let dr = tr_box(tr_nodes[node_base + a + 1u].lo, tr_nodes[node_base + a + 1u].hi, ro, inv, tmax);
            if (dl < 1e30 && dr < 1e30) {
                // Nearer child first; the other waits on the stack.
                let near = select(a + 1u, a, dl <= dr);
                if (sp < 32) { stack[sp] = select(a, a + 1u, dl <= dr); sp++; }
                node = near;
            } else if (dl < 1e30) {
                node = a;
            } else if (dr < 1e30) {
                node = a + 1u;
            } else {
                pop = true;
            }
        }
        if (pop) {
            if (sp == 0) { break; }
            sp--;
            node = stack[sp];
        }
    }
    return best;
}

/// The nearest surface along a ray: an object, the floor (obj = -2) or nothing (obj = -1).
fn tr_scene(o: vec3f, d: vec3f, tmax: f32, p: Params) -> TrHit {
    var hit = TrHit(tmax, -1, 0u, vec2f(0.0));
    let count = i32(arrayLength(&tr_objects));
    for (var i = 0; i < count; i++) {
        if (tr_objects[i].visible < 0.5) { continue; }
        var ro = o - (tr_objects[i].position.xyz + tr_objects[i].offset.xyz);
        var rd = d;
        let rot = tr_objects[i].rotate.xyz;
        if (any(rot != vec3f(0.0))) {
            let m = transpose(tr_rotation(rot));
            ro = m * ro;
            rd = m * rd;
        }
        let s = tr_scale(i);
        ro = ro / s;
        rd = rd / s;
        if (tr_box(tr_objects[i].lo.xyz, tr_objects[i].hi.xyz, ro, 1.0 / rd, hit.t) >= 1e30) { continue; }
        let tri_base = u32(tr_objects[i].tri);
        let h = tr_mesh(u32(tr_objects[i].node), tri_base, ro, rd, hit.t, false);
        if (h.x > 0.0) { hit = TrHit(h.x, i, tri_base + u32(h.w), h.yz); }
    }
    if (p.floor_mode > 0.5 && d.y < -1e-6 && o.y > 0.0) {
        let t = -o.y / d.y;
        if (t < hit.t) {
            let x = o + d * t;
            if (distance(x.xz, p.floor_center.xz) < p.floor_radius * 5.5) { hit = TrHit(t, -2, 0u, vec2f(0.0)); }
        }
    }
    return hit;
}

/// The nearest surface of one object along a ray, before tmax (obj = -1 if there is none).
fn tr_object(i: i32, o: vec3f, d: vec3f, tmax: f32) -> TrHit {
    var hit = TrHit(tmax, -1, 0u, vec2f(0.0));
    if (tr_objects[i].visible < 0.5) { return hit; }
    var ro = o - (tr_objects[i].position.xyz + tr_objects[i].offset.xyz);
    var rd = d;
    let rot = tr_objects[i].rotate.xyz;
    if (any(rot != vec3f(0.0))) {
        let m = transpose(tr_rotation(rot));
        ro = m * ro;
        rd = m * rd;
    }
    let s = tr_scale(i);
    ro = ro / s;
    rd = rd / s;
    if (tr_box(tr_objects[i].lo.xyz, tr_objects[i].hi.xyz, ro, 1.0 / rd, tmax) >= 1e30) { return hit; }
    let tri_base = u32(tr_objects[i].tri);
    let h = tr_mesh(u32(tr_objects[i].node), tri_base, ro, rd, tmax, false);
    if (h.x > 0.0) { hit = TrHit(h.x, i, tri_base + u32(h.w), h.yz); }
    return hit;
}

/// The nearest light-giving surface along a ray (obj = -1 if there is none).
fn tr_nearest_light(o: vec3f, d: vec3f, p: Params) -> TrHit {
    var lh = TrHit(1e30, -1, 0u, vec2f(0.0));
    for (var j = 0; j < i32(p.lights); j++) {
        let h = tr_object(j, o, d, lh.t);
        if (h.obj >= 0) { lh = h; }
    }
    return lh;
}

/// Nearest shadow caster, skipping invisible meshes and non-casting lights.
fn tr_shadow_hit(o: vec3f, d: vec3f, tmax: f32, any_hit: bool) -> TrHit {
    var result = TrHit(tmax, -1, 0u, vec2f(0.0));
    for (var i = 0; i < i32(arrayLength(&tr_objects)); i++) {
        if (tr_objects[i].shadow < 0.5) { continue; }
        let h = tr_object(i, o, d, result.t);
        if (h.obj >= 0) {
            if (any_hit) { return h; }
            result = h;
        }
    }
    return result;
}

`;

const GEOMETRY_HARD = /* wgsl */ `// The same five questions, asked of the GPU's ray-tracing hardware. The objects are instances
// of a structure the engine keeps in step with tr_objects; an instance's mask says what it is:
// 1 = visible, 2 = gives light, 4 = does not, 8 = casts shadows.
var tr_world: acceleration_structure;

fn tr_query(o: vec3f, d: vec3f, tmax: f32, mask: u32, flags: u32) -> TrHit {
    var rq: ray_query;
    rayQueryInitialize(&rq, tr_world, RayDesc(flags, mask, 0.0, tmax, o, d));
    while (rayQueryProceed(&rq)) {}
    let h = rayQueryGetCommittedIntersection(&rq);
    if (h.kind == RAY_QUERY_INTERSECTION_NONE) { return TrHit(tmax, -1, 0u, vec2f(0.0)); }
    let i = i32(h.instance_custom_data);
    return TrHit(h.t, i, u32(tr_objects[i].tri) + h.primitive_index, h.barycentrics);
}

/// The nearest surface along a ray: an object, the floor (obj = -2) or nothing (obj = -1).
fn tr_scene(o: vec3f, d: vec3f, tmax: f32, p: Params) -> TrHit {
    var hit = tr_query(o, d, tmax, 1u, RAY_FLAG_NONE);
    if (p.floor_mode > 0.5 && d.y < -1e-6 && o.y > 0.0) {
        let t = -o.y / d.y;
        if (t < hit.t) {
            let x = o + d * t;
            if (distance(x.xz, p.floor_center.xz) < p.floor_radius * 5.5) { hit = TrHit(t, -2, 0u, vec2f(0.0)); }
        }
    }
    return hit;
}

/// The nearest light-giving surface along a ray (obj = -1 if there is none).
fn tr_nearest_light(o: vec3f, d: vec3f, p: Params) -> TrHit {
    return tr_query(o, d, 1e30, 2u, RAY_FLAG_NONE);
}

fn tr_shadow_hit(o: vec3f, d: vec3f, tmax: f32, any_hit: bool) -> TrHit {
    return tr_query(o, d, tmax, 8u, select(RAY_FLAG_NONE, RAY_FLAG_TERMINATE_ON_FIRST_HIT, any_hit));
}

`;

// Sunlight that passes through dielectric surfaces can concentrate far away
// from the straight shadow. Store its irradiance on world-space receiver
// planes, independent of the camera, so mirrors and glass see the same pool.
const PHOTON_GRID = `
// Quantize a surface by dominant projection. At each of the four projected
// nodes evaluate depth on the tangent plane. This keeps tilted flat surfaces
// continuous across depth slices. Include the mesh and side in the key.
struct TrGrid {
    keys: vec4u,
    weights: vec4f,
    cosine: f32,
}
fn tr_grid(pos: vec3f, normal: vec3f, obj: i32) -> TrGrid {
    var x = pos / TR_PITCH;
    var n = normal;
    var axis = 0u;
    if (abs(n.y) > abs(n.z) && abs(n.y) > abs(n.x)) {
        axis = 1u; n = n.xzy; x = x.xzy;
    } else if (abs(n.x) > abs(n.z)) {
        axis = 2u; n = n.yzx; x = x.yzx;
    }
    let base = hash_u32(bitcast<u32>(obj) ^ ((axis + select(0u, 3u, n.z < 0.0)) * 309981177u));
    let origin = floor(x.xy);
    let f = fract(x.xy);
    var grid: TrGrid;
    grid.cosine = abs(n.z);
    for (var j = 0u; j < 4u; j++) {
        let corner = vec2f(f32(j&1u), f32(j>>1u));
        let coeff = vec2f(1.0) - abs(corner-f);
        grid.weights[j] = coeff.x * coeff.y;
        let depth = x.z - dot(corner-f, n.xy) / n.z;
        let q = bitcast<vec3u>(vec3i(vec3f(origin + corner, floor(depth*0.5 + 0.5))));
        // Hash each signed coordinate before combining. XOR of odd multiples
        // aliases (i,j) and (-i,-j) at mirrored nodes near the origin.
        let key = hash_u32(base ^ hash_u32(q.x ^ hash_u32(q.y ^ hash_u32(q.z))));
        grid.keys[j] = max(1u, key);
    }
    return grid;
}
`;

const PHOTON_CLEAR = `
var<storage, read_write> tr_flux: array<atomic<u32>>;
fn step(i: u32) {
    for (var j = 0u; j < 4u; j++) { atomicStore(&tr_flux[i*4u+j], 0u); }
}`;

const PHOTON_READ = `
var<storage, read> tr_flux: array<u32>;
fn tr_irradiance(pos: vec3f, normal: vec3f, obj: i32) -> vec3f {
    let grid = tr_grid(pos, normal, obj);
    var total = vec3f(0.0);
    for (var j = 0u; j < 4u; j++) {
        let key = grid.keys[j];
        for (var k = 0u; k < 8u; k++) {
            let at = 4u * ((key + k) % TR_BUCKETS);
            let found = tr_flux[at];
            if (found == 0u) { break; }
            if (found == key) {
                total += grid.weights[j] * vec3f(f32(tr_flux[at+1u]), f32(tr_flux[at+2u]), f32(tr_flux[at+3u]));
                break;
            }
        }
    }
    return total / 16384.0;
}
`;

const PHOTON_FILL = `
var<storage, read> tr_casters: array<f32>;
var<storage, read_write> tr_flux: array<atomic<u32>>;

fn tr_deposit(pos: vec3f, normal: vec3f, obj: i32, energy: vec3f, rng: ptr<function, u32>) {
    let grid = tr_grid(pos, normal, obj);
    // Photons arrive with flux. Divide by surface area (a tilted surface
    // covers less area in projection). Stochastic rounding retains dim flux.
    let density = energy * (grid.cosine / (TR_PITCH * TR_PITCH));
    for (var j = 0u; j < 4u; j++) {
        let key = grid.keys[j];
        let level = min(density * grid.weights[j], vec3f(1024.0));
        let q = vec3u(level * 16384.0 + vec3f(tr_rand(rng)));
        if (all(q == vec3u(0u))) { continue; }
        for (var k = 0u; k < 8u; k++) {
            let at = ((key + k) % TR_BUCKETS) * 4u;
            let r = atomicCompareExchangeWeak(&tr_flux[at], 0u, key);
            if (r.exchanged || r.old_value == key) {
                atomicAdd(&tr_flux[at + 1u], q.x);
                atomicAdd(&tr_flux[at + 2u], q.y);
                atomicAdd(&tr_flux[at + 3u], q.z);
                break;
            }
        }
    }
}

// One parallel beam per source plane sample. A photon can belong only to
// the first sunlit caster in its path. This rule also covers nested glass.
fn tr_shoot(i: u32, time: f32, p: Params) {
    if (tr_max3(p.sun_color) <= 0.0) { return; }
    let count = arrayLength(&tr_casters);
    let slot = i % count;
    let shots = 1u + (TR_SHOTS - 1u - slot) / count;
    let index = i32(tr_casters[slot]);
    if (tr_objects[index].visible < 0.5) { return; }
    let ball = tr_ball(index);
    if (ball.w <= 0.0) { return; }
    // Reuse source-plane samples each frame to avoid distracting shimmer.
    let seed = hash_u32(slot + 707u);
    let disk = tr_disk(tr_spread(i / count, shots, seed));
    let pair = tr_spread(i / count, shots, seed ^ 0x6d237aceu);
    let sun = tr_cone(normalize(p.sun_dir), cos(radians(max(p.sun_angle, 0.05))), pair);
    let origin = ball.xyz + tr_basis(sun) * vec3f(disk*ball.w, ball.w + 2.0*tr_ray_bias(ball.xyz, ball.w));
    if (tr_shadow_hit(origin, sun, 1e30, true).obj >= 0) { return; }
    let first = tr_scene(origin, -sun, 2.01 * ball.w + 0.001, p);
    if (first.obj != index) { return; }
    camera_eye = origin;
    tr_waves = tr_wavelengths(tr_jitter(i, seed));
    let spectral_power = tr_illuminant(tr_waves);
    // Each beam carries its area of the projected disk. The sun color,
    // already integrated over its angular extent, is applied at lookup.
    let area = 3.14159265 * ball.w * ball.w / f32(shots);
    let bands = select(1u, 3u, TR_DISPERSE);
    for (var band = 0u; band < bands; band++) {
        var rng = hash_u32(i * 977u + 31337u);
        tr_nm = tr_waves[band];
        var power = vec3f(area);
        if (TR_DISPERSE) { power = vec3f(0.0); power[band] = area; }
        power *= spectral_power;
        var medium = vec4f(0.0, 0.0, 0.0, 1.0);
        var outer: array<vec4f, 8>;
        var layers = 0;
        var o = origin;
        var d = -sun;
        var h = first;
        var crossed = false;
        tr_travel = 0.0;
        tr_cone_spread = 0.0;
        tr_photon_width = sqrt(area);
        for (var depth = 0; depth < 24; depth++) {
            if (depth > 0) {
                h = tr_scene(o, d, 1e30, p);
                if (h.obj == -1) { break; }
            }
            if (layers > 0) {
                power *= exp(-medium.rgb * h.t);
            } else if (p.fog_density > 0.0) {
                if (depth == 0) {
                    power *= tr_fog_through(o + d*h.t, -d, 1e30, &rng, time, p);
                } else {
                    power *= tr_fog_through(o, d, h.t, &rng, time, p);
                }
            }
            let s = tr_surface(h, o, d, time, p);
            let m = s.mat;
            let entering = dot(s.ng, d) < 0.0;
            let ng = select(-s.ng, s.ng, entering);
            if (m.transmission <= 0.0 || h.obj < 0) {
                if (crossed && m.metallic < 1.0) { tr_deposit(s.pos, ng, h.obj, power, &rng); }
                break;
            }
            let index_at = tr_index_at(m.ior, m.abbe, tr_waves[band]);
            var eta = medium.a / index_at;
            if (!entering) {
                if (layers == 0) { break; }
                eta = medium.a / outer[layers-1].a;
            }
            var n = select(-m.normal, m.normal, dot(m.normal, ng) >= 0.0);
            if (dot(n, d) >= -1e-4) { n = ng; }
            if (m.roughness > 0.0001) {
                let basis = sw_spec_frame(n, m.tangent);
                let axes = sw_spec_axes(max(m.roughness*m.roughness, 0.0001), m.anisotropy);
                n = basis * tr_vndf(transpose(basis) * (-d), axes, vec2f(tr_rand(&rng), tr_rand(&rng)));
            }
            let transmitted = refract(d, n, eta);
            let eps = tr_ray_bias(s.pos, h.t);
            if (dot(transmitted, transmitted) < 0.5) {
                d = reflect(d, n);
                if (dot(d, ng) <= 0.0) { break; }
                o = s.pos + ng*eps;
                continue;
            }
            if (dot(transmitted, ng) >= 0.0) { break; }
            let fresnel = tr_fresnel(clamp(-dot(d,n), 0.00001, 1.0), eta);
            power *= m.color * ((1.0-fresnel) * (1.0-m.metallic) * m.transmission);
            if (tr_max3(power) < area * 1e-5) { break; }
            if (entering) {
                if (layers == 8) { break; }
                outer[layers] = medium;
                layers++;
                medium = vec4f(max(vec3f(0.0), m.absorption), index_at);
            } else {
                layers--;
                medium = outer[layers];
            }
            crossed = true;
            o = s.pos - ng*eps;
            d = normalize(transmitted);
        }
    }
}
`;

/** How many times the measured grain two neighbors may differ by and still be averaged (first pass). */
const REACH = 3;

const DEFAULT_FOG = "fn fog_density(p: vec3f, t: f32) -> f32 { return 1.0; }\n";

/** Fast mode: how many frames' worth of paths the first frame takes, having no history. */
const WARM = 16;

/** Fast mode: how many cells the light cache has room for (8 numbers each). */
const CELLS = 1 << 21;

const CACHE_READ = `
    let basis = tr_basis(ng);
    // Read from a point moved about within the cell's size, so cells blend into each other.
    let shift = (vec2f(tr_rand(rng), tr_rand(rng)) - 0.5) * p.cache_cell;
    let slot = tr_cache_slot(pos + basis[0] * shift.x + basis[1] * shift.y, ng, p);
    for (var probe = 0u; probe < 4u; probe++) {
        let at = ((slot.x + probe) % TR_CELLS) * 8u;
        let key = CACHE(at);
        if (key == slot.y) {
            let n = f32(CACHE(at + 4u));
            if (n < 24.0) { return vec4f(0.0); }
            return vec4f(vec3f(f32(CACHE(at + 1u)), f32(CACHE(at + 2u)), f32(CACHE(at + 3u))) / (n * 1024.0), 1.0);
        }
        if (key == 0u) { break; }
    }
`;

// The kernel that fills the cache: short walks from the camera into the scene; at each surface
// met, one sample of the light arriving there (itself read from the cache one bounce on, so
// light that has bounced many times builds up over a few frames).
const CACHE_FILL = `
fn tr_cache_add(pos: vec3f, ng: vec3f, v: vec3f, rng: ptr<function, u32>, p: Params) {
    let slot = tr_cache_slot(pos, ng, p);
    for (var probe = 0u; probe < 4u; probe++) {
        let at = ((slot.x + probe) % TR_CELLS) * 8u;
        let claim = atomicCompareExchangeWeak(&tr_cache[at], 0u, slot.y);
        if (claim.exchanged || claim.old_value == slot.y) {
            // Whole numbers of 1/1024, rounded up or down by chance so the average is exact.
            let c = min(v, vec3f(64.0)) * 1024.0 + vec3f(tr_rand(rng), tr_rand(rng), tr_rand(rng));
            atomicAdd(&tr_cache[at + 1u], u32(c.x));
            atomicAdd(&tr_cache[at + 2u], u32(c.y));
            atomicAdd(&tr_cache[at + 3u], u32(c.z));
            atomicAdd(&tr_cache[at + 4u], 1u);
            return;
        }
    }
}
fn tr_fill(i: u32, t: f32, p: Params) {
    var rng = hash_u32(i * 747796405u + sw.frame * 2891336453u + 17u);
    tr_pattern = rng;
    tr_index = 0u;
    tr_total = 1u;
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    // The first frame starts from nothing: it does the work of several.
    var walks = 1;
    if (sw.frame == 0u) { walks = TR_FIRST_WALKS; }
    for (var w = 0; w < walks; w++) {
        let uv = vec2f(tr_rand(&rng), tr_rand(&rng)) * 2.0 - 1.0;
        var o = cam.eye;
        var d = normalize(cam.forward + cam.right * uv.x * cam.tan_half * TR_ASPECT + cam.up * uv.y * cam.tan_half);
        for (var v = 0; v < 3; v++) {
            let hit = tr_scene(o, d, 1e30, p);
            if (hit.obj == -1 || (hit.obj == -2 && (p.floor_mode < 1.5 || p.floor_mode > 2.5))) { break; }
            tr_travel = 0.0;
            tr_cone_spread = 0.0;
            let s = tr_surface(hit, o, d, t, p);
            var ng = s.ng;
            if (dot(ng, d) > 0.0) { ng = -ng; }
            var n = s.mat.normal;
            if (dot(n, ng) < 0.0) { n = -n; }
            if (s.mat.metallic < 0.5 && s.mat.transmission < 0.5) {
                tr_start = true;
                tr_indirect = true;
                tr_start_t = hit.t;
                tr_start_surf = TrSurf(s.pos, ng, sw_base(vec3f(1.0), 0.0, 1.0, vec3f(0.0), n, 1.0, 0.0, 1.5, 0.0, 0.0));
                let arriving = tr_path(s.pos + n, -n, &rng, t, p);
                tr_start = false;
                tr_indirect = false;
                let bits = bitcast<vec4u>(arriving);
                if (!any((bits & vec4u(0x7f800000u)) == vec4u(0x7f800000u))) { tr_cache_add(s.pos, ng, arriving.rgb, &rng, p); }
            }
            o = s.pos + ng * (2e-4 * (1.0 + hit.t));
            d = tr_cosine(n, vec2f(tr_rand(&rng), tr_rand(&rng)));
            if (dot(d, ng) <= 0.0) { break; }
        }
    }
}
`;

// Keeps the cache current: a cell that has gathered more than \`cache_keep\` samples is halved,
// so what it holds is always an average over its most recent ones.
const CACHE_AGE = `
struct Params { keep: f32 }
var<storage, read_write> tr_cache: array<atomic<u32>>;
fn step(i: u32, t: f32, p: Params) {
    let at = i * 8u;
    if (f32(atomicLoad(&tr_cache[at + 4u])) > p.keep) {
        for (var k = 1u; k <= 4u; k++) { atomicStore(&tr_cache[at + k], atomicLoad(&tr_cache[at + k]) >> 1u); }
    }
}
`;

// Fast mode: a camera ray through a pixel that meets the surface at the pixel's middle.
const PURE = `
var tr_ids: texture_2d<f32>;
var tr_depths: texture_2d<f32>;
/// The base color light is divided by and multiplied with again: the surface's, or 1 where
/// the color is not the surface's own to give (a mirror, glass, the invisible floor, nothing).
fn tr_tint_of(hit: TrHit, o: vec3f, d: vec3f, time: f32, p: Params) -> vec4f {
    if (hit.obj == -1) { return vec4f(1.0); }
    let s = tr_surface(hit, o, d, time, p);
    let m = s.mat;
    var tint = vec3f(1.0);
    let catcher = hit.obj == -2 && (p.floor_mode < 1.5 || p.floor_mode > 2.5);
    if (!catcher && m.metallic < 0.5 && m.transmission < 0.5) { tint = max(m.color, vec3f(0.02)); }

    // Compare direct-light visibility separately from noisy path radiance.
    // Use the same stratified directions each frame. The tint pass averages
    // the samples, so a penumbra gets a continuous visibility signal.
    var visibility = 1.0;
    if (tr_max3(p.sun_color) > 0.0 && p.watch_shadows > 0.5) {
        let radial = (f32(sw.sample) + 0.5) / f32(max(1u, sw.samples));
        let spin = fract(f32(sw.sample) * 0.61803399);
        let ls = tr_cone(normalize(p.sun_dir), cos(radians(max(p.sun_angle, 0.05))), vec2f(radial, spin));
        let eps = 2e-4 * (1.0 + hit.t);
        let start = s.pos + s.ng * eps * sign(dot(ls, s.ng));
        visibility = clamp(luma(tr_shadow(start, ls, 1e30, p, time, false)), 0.0, 1.0);
    }
    return vec4f(tint, visibility);
}
/// A ray from the camera (no lens) through this pixel, moved about inside it as long as it
/// meets the same thing as the ray through the middle does. Leaves what it met in tr_given.
fn tr_pure(cam: TrCam, uv: vec2f, rng: ptr<function, u32>, p: Params) -> mat2x3f {
    let px = vec2i(uv * sw.physical);
    let want = textureLoad(tr_ids, px, 0).a;
    let far = textureLoad(tr_depths, px, 0).a;
    let jitter = (tr_pair(0u, rng) - 0.5) / sw.physical;
    var ray = tr_ray(cam, uv + jitter, vec2f(0.0), p);
    ray[0] = cam.eye;
    ray[1] = tr_ray_through(cam, uv + jitter);
    tr_given = tr_scene(ray[0], ray[1], 1e30, p);
    var id = 0.0;
    if (tr_given.obj >= 0) { id = tr_objects[tr_given.obj].index; } else if (tr_given.obj == -2) { id = 60000.0; }
    if (abs(id - want) > 0.5 || (want > 0.5 && abs(tr_given.t - far) > 0.1 * far)) {
        ray[1] = tr_ray_through(cam, (vec2f(px) + 0.5) / sw.physical);
        tr_given = tr_scene(ray[0], ray[1], 1e30, p);
    }
    return ray;
}
`;

const TAILS = {
  // One sample of the picture.
  color: `
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2u(uv * sw.physical);
    var rng = hash_u32(px.x + px.y * 16384u) ^ hash_u32(sw.frame * 7919u + sw.sample * 104729u + u32(p.seed) * 31u + 1u);
    tr_pattern = hash_u32(px.x + px.y * 16384u + hash_u32(sw.frame * 7919u + u32(p.seed) * 31u + 7u));
    tr_index = sw.sample;
    tr_total = sw.samples;
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    let jitter = (tr_pair(0u, &rng) - 0.5) / sw.physical;
    let ray = tr_ray(cam, uv + jitter, tr_aperture(tr_pair(1u, &rng), p.blades), p);
    let c = tr_path(ray[0], ray[1], &rng, t, p);
    // A sample that is not a number, or infinite, is dropped. Tested on the bits: a GPU compiler
    // is allowed to assume such values never occur and optimize an ordinary comparison away.
    let bits = bitcast<vec4u>(c);
    if (any((bits & vec4u(0x7f800000u)) == vec4u(0x7f800000u))) { return vec4f(0.0); }
    return min(c, vec4f(1e5));
}
`,
  // ---- fast mode ----
  // The picture is made in two steps. First the light at each pixel's own surface: rays through
  // a pixel that meet another surface than the one at its middle are sent through the middle
  // instead, so a pixel holds the light of one surface only — which is what makes it safe to
  // keep from frame to frame (\`light\`, and that surface's color by itself, \`tint\`). Then
  // the picture (\`resolve\`): many cheap camera rays per pixel, through the real lens and
  // shutter, each taking the light kept for the surface it meets. Edges, depth of field and
  // textures are as sharp as those rays make them; the costly light is shared between them.
  light: PURE + `
var tr_tintmap: texture_2d<f32>;
/// Light that came through the surface's own color, with that color divided out (\`base\`),
/// and the rest as it is (\`other\`: haze in front, highlights, glow, sky).
struct TrLayers { base: vec4f, other: vec4f }
fn image(uv: vec2f, t: f32, p: Params) -> TrLayers {
    let px = vec2u(uv * sw.physical);
    var rng = hash_u32(px.x + px.y * 16384u) ^ hash_u32(sw.frame * 7919u + sw.sample * 104729u + u32(p.seed) * 31u + 1u);
    tr_pattern = hash_u32(px.x + px.y * 16384u + hash_u32(sw.frame * 7919u + u32(p.seed) * 31u + 7u));
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    // The first frame has no earlier frames to borrow from: it takes TR_WARM frames' worth of
    // paths itself (and counts as that many in the history, see HISTORY_AGE).
    var runs = 1u;
    if (sw.frame == 0u || p.fresh > 0.5) { runs = TR_WARM; }
    tr_total = sw.samples * runs;
    var sum = vec4f(0.0);
    var other = vec3f(0.0);
    var n = 0.0;
    for (var k = 0u; k < runs; k++) {
        tr_index = sw.sample * runs + k;
        let ray = tr_pure(cam, uv, &rng, p);
        tr_have = true;
        tr_split = true;
        let c = tr_path(ray[0], ray[1], &rng, t, p);
        tr_have = false;
        let bits = bitcast<vec4u>(vec4f(c.rgb, luma(tr_other)));
        if (any((bits & vec4u(0x7f800000u)) == vec4u(0x7f800000u))) { continue; }
        sum += c;
        other += tr_other;
        n += 1.0;
    }
    if (n == 0.0) { return TrLayers(vec4f(0.0), vec4f(0.0)); }
    let c = sum / n;
    let o = other / n;
    let base = max(c.rgb - o, vec3f(0.0));
    return TrLayers(min(vec4f(base / textureLoad(tr_tintmap, px, 0).rgb, c.a), vec4f(1e5)), min(vec4f(o, c.a), vec4f(1e5)));
}
`,
  tint: PURE + `
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2u(uv * sw.physical);
    var rng = hash_u32(px.x + px.y * 16384u) ^ hash_u32(sw.frame * 7919u + sw.sample * 104729u + u32(p.seed) * 31u + 1u);
    tr_pattern = hash_u32(px.x + px.y * 16384u + hash_u32(sw.frame * 7919u + u32(p.seed) * 31u + 7u));
    tr_index = sw.sample;
    tr_total = sw.samples;
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    let ray = tr_pure(cam, uv, &rng, p);
    return tr_tint_of(tr_given, ray[0], ray[1], t, p);
}
`,
  resolve: `
var tr_ids: texture_2d<f32>;
var tr_depths: texture_2d<f32>;
var tr_normals: texture_2d<f32>;
var tr_light: texture_2d<f32>;
var tr_other_light: texture_2d<f32>;
var tr_tintmap: texture_2d<f32>;
/// Does pixel q hold the light of this surface (object, distance from the camera, normal)?
fn tr_fits(q: vec2i, id: f32, dist: f32, n: vec3f) -> bool {
    if (any(q < vec2i(0)) || any(q >= vec2i(textureDimensions(tr_light)))) { return false; }
    if (abs(textureLoad(tr_ids, q, 0).a - id) > 0.5) { return false; }
    if (id < 0.5) { return true; }
    let d = textureLoad(tr_depths, q, 0).a;
    if (abs(d - dist) > 0.1 * dist) { return false; }
    // (A mirror's or a lens's guide describes what it shows, not itself: there the object is enough.)
    let g = textureLoad(tr_normals, q, 0);
    return abs(g.a - d) > 0.01 * d || dot(g.xyz, n) > 0.8;
}
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2u(uv * sw.physical);
    var rng = hash_u32(px.x + px.y * 16384u) ^ hash_u32(sw.frame * 7919u + sw.sample * 104729u + u32(p.seed) * 31u + 1u);
    tr_pattern = hash_u32(px.x + px.y * 16384u + hash_u32(sw.frame * 7919u + u32(p.seed) * 31u + 7u));
    tr_index = sw.sample;
    tr_total = sw.samples;
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    let jitter = (tr_pair(0u, &rng) - 0.5) / sw.physical;
    let ray = tr_ray(cam, uv + jitter, tr_aperture(tr_pair(1u, &rng), p.blades), p);
    let hit = tr_scene(ray[0], ray[1], 1e30, p);
    // What the ray met, and where a camera without a lens sees that point.
    var id = 0.0;
    var dist = 0.0;
    var n = vec3f(0.0);
    var tint = vec3f(1.0);
    var at = tr_project(cam, ray[0] + ray[1] * 1e5).xy;
    if (hit.obj != -1) {
        let s = tr_surface(hit, ray[0], ray[1], t, p);
        id = 60000.0;
        if (hit.obj >= 0) { id = tr_objects[hit.obj].index; }
        dist = distance(cam.eye, s.pos);
        n = s.mat.normal;
        at = tr_project(cam, s.pos).xy;
        if (!(hit.obj == -2 && (p.floor_mode < 1.5 || p.floor_mode > 2.5)) && s.mat.metallic < 0.5 && s.mat.transmission < 0.5) { tint = max(s.mat.color, vec3f(0.02)); }
    }
    let scale = sw.physical / sw.resolution;
    // The light was found at the start of the frame; this ray left a little later (the
    // shutter). Follow the surface back along its motion to where it was then.
    if (p.shutter > 0.0 || p.rolling_readout > 0.0) {
        let moved = textureLoad(tr_depths, clamp(vec2i(at * scale), vec2i(0), vec2i(sw.physical) - 1), 0).xy;
        let scans = min(sw.physical.y, p.readout_bands);
        let scan = (floor(uv.y * scans) + 0.5) / scans;
        at -= moved * ((f32(sw.sample) + 0.5) / f32(max(sw.samples, 1u)) * p.shutter + scan * p.rolling_readout);
    }
    // That pixel, or the nearest one around it that holds this surface's light.
    let q = vec2i(floor(at * scale));
    var best = q;
    var found = false;
    for (var r = 0; r <= 2 && !found; r++) {
        for (var j = -r; j <= r && !found; j++) {
            for (var i = -r; i <= r && !found; i++) {
                if (max(abs(i), abs(j)) != r) { continue; }
                if (tr_fits(q + vec2i(i, j), id, dist, n)) { best = q + vec2i(i, j); found = true; }
            }
        }
    }
    let light = texel(tr_light, best);
    // No pixel nearby holds this surface's light (something thinner than a pixel, or seen only
    // past the edge of the lens): show what the nearest pixel shows.
    if (!found) { tint = texel(tr_tintmap, best).rgb; }
    return vec4f(light.rgb * tint + texel(tr_other_light, best).rgb, light.a);
}
`,
  // The same, for the extra samples: only where the first ones left visible grain.
  more: `
var tr_need: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2u(uv * sw.physical);
    if (textureLoad(tr_need, px, 0).r < 0.5) { return vec4f(0.0); }
    var rng = hash_u32(px.x + px.y * 16384u) ^ hash_u32(sw.frame * 7919u + sw.sample * 104729u + u32(p.seed) * 31u + 1u);
    tr_pattern = hash_u32(px.x + px.y * 16384u + hash_u32(sw.frame * 7919u + u32(p.seed) * 31u + 7u));
    tr_index = sw.sample;
    tr_total = sw.samples;
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    let jitter = (tr_pair(0u, &rng) - 0.5) / sw.physical;
    let ray = tr_ray(cam, uv + jitter, tr_aperture(tr_pair(1u, &rng), p.blades), p);
    let c = tr_path(ray[0], ray[1], &rng, t, p);
    let bits = bitcast<vec4u>(c);
    if (any((bits & vec4u(0x7f800000u)) == vec4u(0x7f800000u))) { return vec4f(0.0); }
    return min(c, vec4f(1e5));
}
`,
  // What the first surface is: normal and distance, for the denoiser and for inspection.
  primary: `
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    let ray = tr_ray(cam, uv, vec2f(0.0), p);
    let hit = tr_scene(cam.eye, ray[1], 1e30, p);
    if (hit.obj == -1) { return vec4f(0.0); }
    let s = tr_surface(hit, cam.eye, ray[1], t, p);
    if (p.seed == 1.0) { return vec4f(s.mat.normal, min(65504.0, hit.t)); }
    if (p.seed == 2.0) { return vec4f(s.mat.roughness, s.mat.metallic, s.mat.transmission, s.mat.ior); }
    var index = 60000.0;
    if (hit.obj >= 0) { index = tr_objects[hit.obj].index; }
    return vec4f(s.mat.color, index);
}
`,
  guide: `
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    let ray = tr_ray(cam, uv, vec2f(0.0), p);
    let f = tr_first(cam.eye, ray[1], t, p);
    if (!f.found) { return vec4f(0.0); }
    return vec4f(f.surf.mat.normal, min(f.dist, 60000.0));
}
`,
  albedo: `
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    camera_eye = cam.eye;
    let ray = tr_ray(cam, uv, vec2f(0.0), p);
    let f = tr_first(cam.eye, ray[1], t, p);
    if (!f.found) { return vec4f(0.0); }
    var index = 60000.0;
    if (f.first >= 0) { index = tr_objects[f.first].index; }
    // The invisible floor, and anything seen in a mirror or through glass, keeps its light as it is.
    if ((f.first == -2 && (p.floor_mode < 1.5 || p.floor_mode > 2.5)) || f.surf.mat.metallic >= 0.5 || f.surf.mat.transmission >= 0.5) { return vec4f(1.0, 1.0, 1.0, index); }
    let own = tr_scene(cam.eye, ray[1], 1e30, p);
    let direct = own.t >= f.dist * 0.999;
    return vec4f(select(vec3f(1.0), max(f.surf.mat.color, vec3f(0.02)), direct), index);
}
`,
  // How far each visible point moved on screen since the previous frame.
  motion: `
var<storage, read> tr_prev: array<TraceObject>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let cam = tr_camera(p.cam_target, p.cam_azimuth, p.cam_elevation, p.cam_distance, p.cam_fov);
    let before = tr_camera(p.prev_cam_target, p.prev_cam_azimuth, p.prev_cam_elevation, p.prev_cam_distance, p.prev_cam_fov);
    camera_eye = cam.eye;
    let ray = tr_ray(cam, uv, vec2f(0.0), p);
    let hit = tr_scene(cam.eye, ray[1], 1e30, p);
    if (hit.obj == -1) {
        // Nothing there: what is seen is the environment, which moves on screen only as the
        // camera turns. (b stays 0: this is not a surface.)
        let far = cam.eye + ray[1] * 1e5;
        if (p.fresh > 0.5) { return vec4f(0.0); }
        return vec4f(tr_project(cam, far).xy - tr_project(before, far).xy, 0.0, 0.0);
    }
    let pos = cam.eye + ray[1] * hit.t;
    var was = pos;
    if (hit.obj >= 0) {
        let i = hit.obj;
        let s = tr_scale(i);
        let local = (transpose(tr_rotation(tr_objects[i].rotate.xyz)) * (pos - tr_objects[i].position.xyz - tr_objects[i].offset.xyz)) / s;
        let ps = tr_prev[i].scale.xyz;
        was = tr_rotation(tr_prev[i].rotate.xyz) * (local * select(ps, vec3f(1e-6), abs(ps) < vec3f(1e-6))) + tr_prev[i].position.xyz + tr_prev[i].offset.xyz;
    }
    let now = tr_project(cam, pos);
    let then = tr_project(before, was);
    // (Across a cut nothing moved: it is another camera.)
    if (p.fresh > 0.5) { return vec4f(0.0, 0.0, 1.0, hit.t); }
    return vec4f(now.xy - then.xy, 1.0, hit.t);
}
`,
};

// The picture is traced as two independent halves. Their average is the picture; how much
// they disagree, pixel by pixel, says how much grain is left there — so the filter smooths
// noisy places (fog, soft shadows, glossy reflections) and leaves clean ones alone.
// A lone bright speck is a single unlucky path. It shows in one half only, so each half vets
// the other: a pixel far brighter than anything the other half saw around it is replaced.
const VETTED = `
fn vetted(own: texture_2d<f32>, other: texture_2d<f32>, px: vec2i) -> vec4f {
    let c = texel(own, px);
    var peak = 0.0;
    for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
            peak = max(peak, luma(texel(other, px + vec2i(i, j)).rgb));
        }
    }
    // Check the second population before rejecting a bright sample. Preserve
    // narrow coherent highlights, including HDR values, when both halves agree.
    let peer = texel(other, px);
    let limit = max(2.5 * peak + 0.025, 4.0 * luma(peer.rgb) + 0.025);
    if (luma(c.rgb) > limit && abs(c.a - peer.a) < 0.1) { return peer; }
    return c;
}`;

const DENOISE_SPLIT = VETTED + `
var half_a: texture_2d<f32>;
var half_b: texture_2d<f32>;
var albedo: texture_2d<f32>;
var noise: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(half_a)));
    let tint = max(texel(albedo, px).rgb, vec3f(0.02));
    let a = vetted(half_a, half_b, px);
    let b = vetted(half_b, half_a, px);
    var c = (a + b) * 0.5;
    // Where the halves disagree far more than the grain around here explains, one of them
    // caught a rare bright path: believe the other.
    let la = luma(a.rgb / tint) + a.a;
    let lb = luma(b.rgb / tint) + b.a;
    if (abs(la - lb) > 8.0 * texel(noise, px).r + 0.03) { c = select(a, b, la > lb); }
    return vec4f(c.rgb / tint, c.a);
}`;

const DENOISE_MEAN = `
var half_a: texture_2d<f32>;
var half_b: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(half_a)));
    return (texel(half_a, px) + texel(half_b, px)) * 0.5;
}`;

// Grain estimate: half the difference of the halves, averaged over a small neighborhood.
const DENOISE_NOISE = VETTED + `
var half_a: texture_2d<f32>;
var half_b: texture_2d<f32>;
var albedo: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let size = vec2i(textureDimensions(half_a));
    let px = vec2i(uv * vec2f(size));
    var sum = 0.0;
    var total = 0.0;
    for (var j = -3; j <= 3; j++) {
        for (var i = -3; i <= 3; i++) {
            let q = px + vec2i(i, j);
            if (any(q < vec2i(0)) || any(q >= size)) { continue; }
            let d = abs(vetted(half_a, half_b, q) - vetted(half_b, half_a, q)) * 0.5;
            let w = exp(-f32(i * i + j * j) / 6.0);
            sum += (luma(d.rgb / max(texel(albedo, q).rgb, vec3f(0.02))) + d.a) * w;
            total += w;
        }
    }
    return vec4f(sum / total, 0.0, 0.0, 1.0);
}`;

// Which pixels are still visibly grainy after the first samples: grain (from the two halves'
// disagreement, averaged over a neighbourhood so one lucky pixel cannot opt out) compared with
// how bright the pixel is.
const NEED_MORE = `
struct Params { threshold: f32 }
var noise: texture_2d<f32>;
var half_a: texture_2d<f32>;
var half_b: texture_2d<f32>;
var albedo: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(noise)));
    let c = (texel(half_a, px) + texel(half_b, px)) * 0.5;
    let level = luma(c.rgb / max(texel(albedo, px).rgb, vec3f(0.02))) + 0.05;
    let grain = texel(noise, px).r / level;
    return vec4f(select(0.0, 1.0, grain > p.threshold), grain, 0.0, 1.0);
}`;

// A half's first samples joined with its extra ones, where there are any.
const JOIN_MORE = `
struct Params { first: f32, extra: f32, channel: f32 }
var half: texture_2d<f32>;
var more: texture_2d<f32>;
var need: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(half)));
    let a = texel(half, px);
    if (texel(need, px)[i32(p.channel)] < 0.5) { return a; }
    // A preview may have capped how many samples each kernel really took (sw.samples, 0 = no cap).
    var n0 = p.first;
    var n1 = p.extra;
    if (sw.samples > 0u) { n0 = min(n0, f32(sw.samples)); n1 = min(n1, f32(sw.samples)); }
    return (a * n0 + texel(more, px) * n1) / (n0 + n1);
}`;

// ---- fast mode: last frames' samples reused ----
//
// A film's frames are nearly the same picture. Instead of tracing every frame from nothing,
// each frame takes a few samples and keeps a running average with what earlier frames found
// at the same surface point: the point is followed back to where it was on screen a frame ago
// (the motion picture), and accepted only if the same surface was there (the previous frame's
// guide: similar normal and distance). The light is averaged without the surface's own color,
// so textures stay as sharp as this frame's.
const REPROJECT = `
var guide: texture_2d<f32>;
var guide_before: texture_2d<f32>;
var motion: texture_2d<f32>;
var tint: texture_2d<f32>;
struct Reproj { base: vec2i, w: vec4f, total: f32 }
/// Where this pixel's surface was a frame ago: the four pixels around that place, each
/// weighted by how near it is, or by zero if something else was there.
fn reproject(px: vec2i) -> Reproj {
    let size = vec2i(textureDimensions(guide));
    let g = texel(guide, px);
    let m = texel(motion, px);
    let q = vec2f(px) + 0.5 - m.xy * (vec2f(size) / sw.resolution) - 0.5;
    let f = fract(q);
    var r: Reproj;
    r.base = vec2i(floor(q));
    var w = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    let own = texel(tint, px).rgb;
    for (var k = 0; k < 4; k++) {
        let step = vec2i(k & 1, k >> 1);
        let at = r.base + step;
        var ok = all(at >= vec2i(0)) && all(at < size);
        // Light is kept divided by the surface color, so a neighbor across a change of color
        // holds a different quantity. (Its color then is taken to be what lies beside this
        // pixel now, in the same direction.)
        let beside = texel(tint, px + step - vec2i(round(f))).rgb;
        let ratio = max(own, beside) / min(own, beside);
        ok = ok && max(ratio.x, max(ratio.y, ratio.z)) < 1.4;
        if (ok) {
            let b = textureLoad(guide_before, at, 0);
            if (g.a <= 0.0 || b.a <= 0.0) {
                ok = g.a <= 0.0 && b.a <= 0.0;
            } else {
                ok = dot(g.xyz, b.xyz) > 0.9 && abs(b.a - g.a) < 0.1 * g.a;
            }
        }
        if (!ok) { w[k] = 0.0; }
    }
    r.w = w;
    r.total = w.x + w.y + w.z + w.w;
    return r;
}
fn reprojected(tex: texture_2d<f32>, r: Reproj) -> vec4f {
    var sum = vec4f(0.0);
    for (var k = 0; k < 4; k++) {
        if (r.w[k] > 0.0) { sum += textureLoad(tex, r.base + vec2i(k & 1, k >> 1), 0) * r.w[k]; }
    }
    return sum / max(r.total, 1e-6);
}
`;

// How many frames of samples each pixel's average holds (1 = only this frame's).
const HISTORY_AGE = REPROJECT + `
struct Params { cap: f32, fresh: f32, warm: f32 }
var history: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(guide)));
    let visibility = texel(tint, px).a;
    if (sw.frame == 0u || p.fresh > 0.5) { return vec4f(p.warm, visibility, 0.0, 1.0); }
    let r = reproject(px);
    if (r.total < 0.05) { return vec4f(1.0, visibility, 0.0, 1.0); }
    let old = reprojected(history, r);
    let change = abs(visibility - old.g);
    let keep = 1.0 - smoothstep(0.04, 0.25, change);
    // A stationary receiver can move from sunlight into shadow or out of it.
    // Keep a fractional history near penumbrae, none across a hard transition.
    return vec4f(1.0 + min(old.r, p.cap - 1.0) * keep, visibility, change, 1.0);
}`;

// Fast mode's grain estimate. As in DENOISE_NOISE, half the difference of the halves averaged
// over a neighborhood — but a pixel whose history was lost (newly uncovered) holds far fewer
// samples than those around it, and its grain is that much larger than the grain measured there.
const HISTORY_NOISE = VETTED + `
var half_a: texture_2d<f32>;
var half_b: texture_2d<f32>;
var age: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let size = vec2i(textureDimensions(half_a));
    let px = vec2i(uv * vec2f(size));
    let own = texel(age, px);
    var sum = 0.0;
    var ages = 0.0;
    var total = 0.0;
    for (var j = -3; j <= 3; j++) {
        for (var i = -3; i <= 3; i++) {
            let q = px + vec2i(i, j);
            if (any(q < vec2i(0)) || any(q >= size)) { continue; }
            let there = texel(age, q);
            let d = abs(vetted(half_a, half_b, q) - vetted(half_b, half_a, q)) * 0.5;
            let w = exp(-f32(i * i + j * j) / 6.0);
            sum += (luma(d.rgb) + d.a) * w;
            ages += there.r * w;
            total += w;
        }
    }
    let n = max(own.r, 1.0);
    return vec4f(sum / total * sqrt(max(ages / total, n) / n), 0.0, 0.0, 1.0);
}`;

// One half's samples (light without the surface color) joined with its history.
const HISTORY_JOIN = REPROJECT + `
struct Params { fresh: f32 }
var cur: texture_2d<f32>;
var age: texture_2d<f32>;
var history: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(cur)));
    let now = texel(cur, px);
    let n = texel(age, px).r;
    // (The first frame has no history; its own samples count for TR_WARM frames from here on.)
    if (n < 1.5 || sw.frame == 0u || p.fresh > 0.5) { return now; }
    // Lighting can change under a still surface (a moving car's shadow leaves the road). Before
    // the history is trusted, keep it within what this frame's samples around the pixel allow —
    // their mean give or take 2.5 standard deviations (generous where this frame is grainy) — so a
    // shadow that has moved on cannot linger as a trail behind what cast it.
    let size = vec2i(textureDimensions(cur));
    var m1 = vec3f(0.0);
    var m2 = vec3f(0.0);
    var count = 0.0;
    for (var j = -2; j <= 2; j++) {
        for (var i = -2; i <= 2; i++) {
            let q = px + vec2i(i, j);
            if (any(q < vec2i(0)) || any(q >= size)) { continue; }
            let v = texel(cur, q).rgb;
            m1 += v;
            m2 += v * v;
            count += 1.0;
        }
    }
    let mean = m1 / count;
    let spread = sqrt(max(m2 / count - mean * mean, vec3f(0.0))) * 2.5 + mean * 0.05 + vec3f(0.002);
    let past = reprojected(history, reproject(px));
    let kept = vec4f(clamp(past.rgb, mean - spread, mean + spread), past.a);
    return mix(kept, now, 1.0 / n);
}`;

const DENOISE_JOIN = `
var src: texture_2d<f32>;
var albedo: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let px = vec2i(uv * vec2f(textureDimensions(src)));
    let c = texel(src, px);
    return vec4f(c.rgb * max(texel(albedo, px).rgb, vec3f(0.02)), c.a);
}`;

// Edge-aware blur: averages neighbors that lie on the same surface (similar normal and distance)
// and differ by no more than the grain measured there. Run with growing steps it removes grain
// without crossing edges.
const DENOISE_PASS = `
struct Params { step: f32, reach: f32 }
var src: texture_2d<f32>;
var guide: texture_2d<f32>;
var noise: texture_2d<f32>;
var object_ids: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let size = vec2i(textureDimensions(src));
    let px = vec2i(uv * vec2f(size));
    let c0 = texel(src, px);
    let g0 = texel(guide, px);
    let id = texel(object_ids, px).a;
    let l0 = luma(c0.rgb);
    let allowed = p.reach * texel(noise, px).r + 1e-5;
    var k = array<f32, 3>(0.375, 0.25, 0.0625);
    var sum = vec4f(0.0);
    var total = 0.0;
    let stride = i32(p.step);
    for (var j = -2; j <= 2; j++) {
        for (var i = -2; i <= 2; i++) {
            let q = px + vec2i(i, j) * stride;
            if (any(q < vec2i(0)) || any(q >= size)) { continue; }
            let c = texel(src, q);
            let g = texel(guide, q);
            var w = k[abs(i)] * k[abs(j)];
            if (g0.a <= 0.0 || g.a <= 0.0) {
                // Empty space only mixes with empty space.
                w *= select(0.0, 1.0, g0.a <= 0.0 && g.a <= 0.0);
            } else {
                w *= pow(max(dot(g0.xyz, g.xyz), 0.0), 48.0);
                w *= exp(-abs(g0.a - g.a) / (0.04 * g0.a + 1e-4));
            }
            // Never blend independent objects just because their faces
            // line up. Separate RGB and coverage edges. The chromatic term
            // keeps iso-luminant spectral fringes and colored glass intact.
            if (abs(texel(object_ids, q).a - id) > 0.5) { continue; }
            let delta = c.rgb-c0.rgb;
            let l = luma(c.rgb)-l0;
            let chroma = luma(abs(delta-vec3f(l)));
            let diff = abs(l) + 0.45*chroma + abs(c.a-c0.a);
            w *= exp(-diff / allowed);
            sum += c * w;
            total += w;
        }
    }
    return sum / max(total, 1e-6);
}`;

// ---------------------------------------------------------------- assembly

/** Rename everything a hook declares, so several objects' hooks can live in one kernel. */
function namespaced(code: string, suffix: string): string {
  const names = new Set<string>();
  for (const m of code.matchAll(/\b(?:fn|const|struct|alias|var\s*<[^>]*>)\s+([A-Za-z_]\w*)/g)) names.add(m[1]);
  let out = code;
  for (const name of names) out = out.replace(new RegExp(`(?<![\\w.])${name}\\b`, "g"), `${name}${suffix}`);
  return out;
}

// A moving mesh's triangle k, rebuilt from its vertices (see TraceItem.live).
const DEFORM = `
struct MeshVertex { pos_u: vec4f, normal_v: vec4f }
struct BvhTri { v0: vec4f, e1: vec4f, e2: vec4f, n0: vec4f, n1: vec4f, n2: vec4f }
struct Params { first: f32 }
var<storage, read> verts: array<MeshVertex>;
var<storage, read> idx: array<u32>;
var<storage, read> tags: array<u32>;
var<storage, read_write> tris: array<BvhTri>;
//CORNERS
fn step(i: u32, t: f32, p: Params) {
    let k = u32(p.first) + i;
    let o = tags[k];
    let a = verts[idx[o * 3u]];
    let b = verts[idx[o * 3u + 1u]];
    let c = verts[idx[o * 3u + 2u]];
    tris[k] = BvhTri(
        vec4f(a.pos_u.xyz, a.pos_u.w), vec4f(b.pos_u.xyz - a.pos_u.xyz, b.pos_u.w), vec4f(c.pos_u.xyz - a.pos_u.xyz, c.pos_u.w),
        vec4f(a.normal_v.xyz, a.normal_v.w), vec4f(b.normal_v.xyz, b.normal_v.w), vec4f(c.normal_v.xyz, c.normal_v.w));
    //WRITE
}`;

// A moving mesh's hierarchy refitted to its triangles, children before parents.
const REFIT = `
struct BvhNode { lo: vec3f, a: u32, hi: vec3f, b: u32 }
struct BvhTri { v0: vec4f, e1: vec4f, e2: vec4f, n0: vec4f, n1: vec4f, n2: vec4f }
struct Params { node: f32, nodes: f32, tri: f32 }
var<storage, read_write> tr_nodes_rw: array<BvhNode>;
var<storage, read> tris: array<BvhTri>;
fn step(i: u32, t: f32, p: Params) {
    let base = u32(p.node);
    let tb = u32(p.tri);
    for (var k = i32(p.nodes) - 1; k >= 0; k--) {
        let at = base + u32(k);
        let nd = tr_nodes_rw[at];
        var lo = vec3f(1e30);
        var hi = vec3f(-1e30);
        if (nd.b > 0u) {
            for (var j = nd.a; j < nd.a + nd.b; j++) {
                let r = tris[tb + j];
                let v0 = r.v0.xyz;
                let v1 = v0 + r.e1.xyz;
                let v2 = v0 + r.e2.xyz;
                lo = min(lo, min(v0, min(v1, v2)));
                hi = max(hi, max(v0, max(v1, v2)));
            }
        } else {
            let l = tr_nodes_rw[base + nd.a];
            let r = tr_nodes_rw[base + nd.a + 1u];
            lo = min(l.lo, r.lo);
            hi = max(l.hi, r.hi);
        }
        tr_nodes_rw[at].lo = lo;
        tr_nodes_rw[at].hi = hi;
    }
}`;

// With ray-tracing hardware: the same triangle's corners, for its structure.
const DEFORM_CORNERS = `var<storage, read_write> corners: array<f32>;
fn put(at: u32, v: vec3f) { corners[at] = v.x; corners[at + 1u] = v.y; corners[at + 2u] = v.z; }`;

/** 1 on the frame of each cut, 0 elsewhere. */
function freshAt(cuts: number[], fps: number): Signal {
  if (cuts.length === 0) return 0;
  const keys: [number, number, string][] = [[0, 0, "linear"]];
  for (const c of cuts) keys.push([c, 1, "step"], [c + 1 / fps, 0, "step"]);
  return { keys } as unknown as Signal;
}

/** Keyframes one frame late: the same motion, delayed by `dt` seconds. */
function delayed(s: Signal, dt: number): Signal {
  if (typeof s === "object" && !Array.isArray(s) && "sampled" in s) return { ...s, start: s.start + dt };
  // (An array signal has a built-in `keys` method: only real keyframe lists count.)
  const keys = typeof s === "object" && !Array.isArray(s) ? (s as unknown as { keys?: [number, unknown, unknown][] }).keys : undefined;
  if (!Array.isArray(keys)) return s;
  return { ...(s as object), keys: keys.map(([t, v, e]) => [t + dt, v, e]) } as unknown as Signal;
}

const PER_ROW = ["position", "offset", "rotate", "scale", "color", "emissive", "visible", "index"];
const fixed = (v: unknown): v is number | number[] => typeof v === "number" || (Array.isArray(v) && v.every((x) => typeof x === "number"));

/**
 * Sort rows into plain ones and groups of rows alike but for constant PER_ROW fields (where a
 * copy stands, its size, its color): a moving field the whole group shares (a crowd bucket's
 * bob) stays in the group's template. `order` is the new order: plain first, then each group.
 */
function packRows(rows: Record<string, Signal>[], may: boolean[]): { order: number[]; lists: number[][] } {
  const byKey = new Map<string, number[]>();
  const plain: number[] = [];
  // (Equal signals are often separate objects: compare their text, made once per object.)
  const text = new Map<unknown, string>();
  const ident = (v: unknown) => { let k = text.get(v); if (k === undefined) { k = JSON.stringify(v); text.set(v, k); } return k; };
  rows.forEach((r, n) => {
    if (!may[n]) return void plain.push(n);
    const key: unknown[] = [];
    for (const k of Object.keys(r).sort()) {
      const v = r[k];
      if (PER_ROW.includes(k) && fixed(v)) key.push(k, typeof v === "number" ? 1 : v.length);
      else key.push(k, typeof v === "object" && v !== null ? ident(v) : v);
    }
    const id = JSON.stringify(key);
    const list = byKey.get(id);
    if (list) list.push(n); else byKey.set(id, [n]);
  });
  const lists: number[][] = [];
  for (const list of byKey.values()) {
    if (list.length < 16) plain.push(...list);
    else lists.push(list);
  }
  plain.sort((a, b) => a - b);
  return { order: [...plain, ...lists.flat()], lists };
}

/** The groups of `lists` (from packRows), made from `rows`. */
function groupsOf(rows: Record<string, Signal>[], lists: number[][]): LiveGroup[] {
  return lists.map((list) => {
    const first = rows[list[0]];
    const template: Record<string, Signal> = {};
    const packed: LiveGroup["rows"] = {};
    for (const k of Object.keys(first)) {
      const v0 = first[k];
      if (v0 === undefined) continue;
      if (!PER_ROW.includes(k) || !fixed(v0)) { template[k] = v0; continue; }
      const dims = typeof v0 === "number" ? 1 : v0.length;
      const values = new Float32Array(list.length * dims);
      list.forEach((n, j) => { const v = rows[n][k] as number | number[]; if (typeof v === "number") values[j] = v; else values.set(v, j * dims); });
      packed[k] = { values, dims };
    }
    return { count: list.length, template, rows: packed };
  });
}

// Compile a piecewise-linear spectral power function and sample each
// channel's normalized response by inverting its piecewise-quadratic CDF.
// Knots are allowed at nonuniform wavelengths. All values are linear.
function spectralSource(response?: SensorResponse, sun?: Spectrum): string {
  const check = (points: Spectrum, field: string) => {
    if (!Array.isArray(points) || points.length < 2 || points.length > 512) {
      throw new Error(field + " requires 2 to 512 [wavelengthNm,value] pairs");
    }
    let last = 0, peak = 0;
    for (const point of points) {
      if (!Array.isArray(point) || point.length !== 2 || !(point[0] >= 250 && point[0] <= 2500) ||
          !(Math.fround(point[0]) > last) || !(point[1] >= 0 && point[1] <= 1e9) ||
          !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
        throw new Error(field + " requires increasing wavelengths in 250..2500 nm and linear values in 0..1e9");
      }
      peak = Math.max(peak, point[1]);
      last = Math.fround(point[0]);
    }
    if (peak < 1e-20) throw new Error(field + " requires a nonzero response (peak at least 1e-20)");
  };
  const f = (x: number) => Math.fround(x).toExponential(9);
  const curve = (points: Spectrum, channel: string) => {
    check(points, "sensorResponse." + channel);
    let total = 0;
    const area = points.map(([nm, y], i) => {
      if (i) total += (nm - points[i - 1][0]) * (y + points[i - 1][1]) * 0.5;
      return total;
    });
    const table = points.map(([nm, y], i) => `vec3f(${f(nm)},${f(y / total)},${f(area[i] / total)})`);
    return `
fn tr_sample_${channel}(u: f32) -> f32 {
    let knots = array<vec3f, ${points.length}>(${table.join(",")});
    var left = 0u;
    var right = ${points.length - 1}u;
    while (right - left > 1u) {
        let mid = (left + right) / 2u;
        if (u < knots[mid].z) { right = mid; } else { left = mid; }
    }
    let a = knots[left];
    let b = knots[right];
    let area = max(u - a.z, 0.0) / (b.x - a.x);
    let d = sqrt(max(0.0, a.y*a.y + 2.0*(b.y-a.y)*area));
    let t = min(1.0, 2.0*area / max(1e-30, a.y+d));
    return mix(a.x,b.x,t);
}`;
  };
  let shader = response
    ? [curve(response.red, "red"), curve(response.green, "green"), curve(response.blue, "blue")].join("\n") +
      "\nfn tr_wavelengths(u: f32) -> vec3f {return vec3f(tr_sample_red(u),tr_sample_green(u),tr_sample_blue(u));}\n"
    : `fn tr_wavelengths(u: f32) -> vec3f {
    return vec3f(tr_sensor(u,540.0,610.0,695.0), tr_sensor(u,470.0,550.0,605.0),
                 tr_sensor(u,395.0,460.0,525.0));
}\n`;
  if (!sun) return shader + "fn tr_illuminant(nm: vec3f) -> vec3f { return vec3f(1.0); }\n";
  check(sun, "sun.spectrum");
  const knots = sun.map(([nm, y]) => `vec2f(${f(nm)},${f(y)})`);
  shader += `
fn tr_illuminant(nm: vec3f) -> vec3f {
    let knots = array<vec2f, ${sun.length}>(${knots.join(",")});
    var power = vec3f(0.0);
    for (var band = 0u; band < 3u; band++) {
        var left = 0u;
        var right = ${sun.length - 1}u;
        while (right - left > 1u) {
            let mid = (left + right) / 2u;
            if (nm[band] < knots[mid].x) { right = mid; } else { left = mid; }
        }
        let a = knots[left];
        let b = knots[right];
        power[band] = mix(a.y,b.y,clamp((nm[band]-a.x)/(b.x-a.x),0.,1.));
    }
    return power;
}\n`;
  return shader;
}

/** Build the nodes that path-trace a scene. */
export function pathtrace(setup: TraceSetup): TraceResult {
  const { id } = setup;
  if (setup.items.length === 0) throw new Error("pathtrace(): nothing to trace");
  // Light-giving objects first: the kernel samples the first `lights` rows directly.
  // (Every object keeps its own hierarchy and is tested in turn, after a test against its box.
  // Merging the ones that never move into a single hierarchy was tried and measured slower in
  // every scene, from 5 objects to 58: the boxes already reject almost every ray.)
  const items = [...setup.items].sort((a, b) => Number(b.light) - Number(a.light));
  // The WGSL walk visits every object for every ray: 256 is as many as it walks quickly. The
  // GPU's ray-tracing hardware keeps them in one structure and has no such limit.
  const most = hardwareRays() ? 200_000 : 256;
  if (items.length > most) throw new Error(`pathtrace(): ${items.length} traced meshes is more than this renderer walks quickly (${most}${hardwareRays() ? "" : " without ray-tracing hardware"}). Weld pieces that belong together with group3d(), or scatter copies with \`instances\``);

  // Surface hooks: one copy of each distinct shader, dispatched by index.
  const hookCodes: string[] = [];
  const hookOf = items.map((it) => {
    if (!it.shader) return 0;
    if (/\bfn\s+(displace|scatter)\s*\(/.test(it.shader)) {
      throw new Error(`${it.name}: the path tracer draws meshes as they were built, so a \`displace\` or \`scatter\` hook cannot be traced yet. Render this stage in real time, or bake the shape into the mesh`);
    }
    if (!/\bfn\s+surface\s*\(/.test(it.shader)) return 0;
    let k = hookCodes.indexOf(it.shader);
    if (k < 0) k = hookCodes.push(it.shader) - 1;
    return k + 1;
  });
  const hooks = hookCodes.map((code, k) => namespaced(code, `_h${k + 1}`)).join("\n")
    + "\nfn tr_hook(which: i32, pt: SurfacePoint, base: Surface) -> Surface {\n"
    + hookCodes.map((_, k) => `    if (which == ${k + 1}) { return surface_h${k + 1}(pt, base); }\n`).join("")
    + "    return base;\n}\n";

  const fogCode = setup.fog?.shader?.code;
  // Glass (anything that may let light through) makes shadow rays walk every surface in order.
  const hard = hardwareRays();
  const refracting = (it: TraceItem) => typeof it.transmission !== "number" || it.transmission > 0 || /\.transmission\s*[-+*\/]?=/.test(it.shader ?? "");
  const subsurface = (it: TraceItem) => /\.(?:scattering|coefficientWalk)\b/.test(it.shader ?? "");
  const passesLight = (it: TraceItem) => refracting(it) || subsurface(it) || (it.translucency !== undefined && (typeof it.translucency !== "number" || it.translucency > 0)) || /\.translucency\s*[-+*\/]?=/.test(it.shader ?? "");
  const glass = items.some(passesLight);
  const caster = (it: TraceItem) => it.castShadow && refracting(it);
  const caustics = items.some(caster) ? setup.caustics : undefined;
  const shots = caustics?.photons ?? 262144;
  const buckets = shots > 524288 ? 1048576 : 524288;
  if (caustics) {
    if (!(caustics.radius >= 0.00001 && caustics.radius <= 10000)) throw new Error("caustics.radius must be 0.00001 to 10000 meters");
    if (!(Number.isInteger(shots) && shots >= 1024 && shots <= 2097152)) throw new Error("caustics.photons must be an integer in 1024..2097152");
    const count = items.filter(caster).length;
    if (count > shots) throw new Error(`caustics: ${count} potential glass casters. Set photons to at least ${count}.`);
  }
  const disperse = hookCodes.some(s => /\bsw_wavelength\s*\(|\.abbe\s*=\s*(?!\s*mix\()/.test(s));
  const wave = disperse || !!setup.sunSpectrum || hookCodes.some(s => /\bsw_wavelengths\s*\(|\.filmNm\s*=\s*(?!\s*mix\()/.test(s));
  let lib = (hard ? "enable wgpu_ray_query;\n" : "") + TRACE_WGSL
    .replace("//SPECTRAL", spectralSource(setup.sensorResponse, setup.sunSpectrum))
    .replace("//GEOMETRY", `const TR_SOLID = ${items.some(subsurface)};\nconst TR_GLASS = ${glass};\n` + (hard ? GEOMETRY_HARD : GEOMETRY_SOFT))
    .replace("//HOOKS", `const TR_DISPERSE = ${disperse};\nconst TR_WAVE = ${wave};\n${hooks}`).replace("//FOGHOOK", fogCode && /\bfn\s+fog_density\s*\(/.test(fogCode) ? fogCode : DEFAULT_FOG);
  const cdf = setup.environment?.cdf;
  lib = lib.replace("//DIRECTION_SAMPLER", `const TR_PANORAMA = ${!!cdf};\n${cdf ? ENVIRONMENT_SAMPLER : ""}`);
  if (cdf) lib = lib.replace(/\/\/CDF/g, "");
  if (setup.environment) lib = lib.replace(/\/\/ENVMAP/g, "");
  if (setup.images) lib = lib.replace(/\/\/IMAGES/g, "");
  // Three versions of the library: without a light cache, reading it, and (the kernel that
  // fills it) reading and writing it, which WGSL only allows through atomic numbers.
  // (Without ray-tracing hardware a walk costs far more: the first frame's extra walks are fewer,
  // so no single GPU job runs long.)
  const cells = `const TR_CELLS = ${CELLS}u;\nconst TR_WARM = ${hard ? WARM : 4}u;\nconst TR_FIRST_WALKS = ${hard ? 12 : 2};\nconst TR_ASPECT = ${(setup.size[0] / setup.size[1]).toFixed(6)};\n`;
  const noGather = "const TR_PHOTONS = false;\nfn tr_irradiance(p: vec3f, n: vec3f, id: i32) -> vec3f { return vec3f(0.0); }\n";
  const grid = caustics ? `const TR_PITCH = ${caustics.radius.toExponential(8)};\nconst TR_BUCKETS = ${buckets}u;\nconst TR_SHOTS = ${shots}u;\n` + PHOTON_GRID : "";
  const shooting = caustics ? lib.replace("//CACHEDECL", cells).replace("//PHOTONS", noGather + grid) + PHOTON_FILL : "";
  lib = lib.replace("//PHOTONS", caustics ? "const TR_PHOTONS = true;\n" + grid + PHOTON_READ : noGather);
  const reading = lib.replace("//CACHEDECL", `${cells}var<storage, read> tr_cache: array<u32>;`).replace("//CACHEREAD", CACHE_READ.replace(/CACHE\(([^)]*)\)/g, "tr_cache[$1]"));
  const filling = lib.replace("//CACHEDECL", `${cells}var<storage, read_write> tr_cache: array<atomic<u32>>;`).replace("//CACHEREAD", CACHE_READ.replace(/CACHE\(([^)]*)\)/g, "atomicLoad(&tr_cache[$1])"));
  lib = lib.replace("//CACHEDECL", cells);
  const kernel = (tail: keyof typeof TAILS, cached = false): Kernel => ({ ...(setup.fog?.shader ?? {}), code: (cached ? reading : lib) + TAILS[tail] } as Kernel);

  // Geometry: one hierarchy per distinct mesh.
  // (A mesh that moves is its own, even if another object started from the same one.)
  const meshes: TraceItem["mesh"][] = [];
  const moving: (TraceItem | null)[] = [];
  // (Meshes equal in content are shared too: nine cars welded from the same pieces are one mesh,
  // not nine copies of 67 000 triangles.)
  const byContent = new Map<string, number[]>();
  const contentKey = (m: TraceItem["mesh"]) => {
    let h = 2166136261 >>> 0;
    const f = new Float32Array(1), u = new Uint32Array(f.buffer);
    for (const v of m.vertices) { f[0] = v; h = Math.imul(h ^ u[0], 16777619) >>> 0; }
    for (const i of m.indices) h = Math.imul(h ^ i, 16777619) >>> 0;
    return `${m.vertices.length}:${m.indices.length}:${h}`;
  };
  const same = (a: TraceItem["mesh"], b: TraceItem["mesh"]) => a === b || (a.vertices.length === b.vertices.length && a.indices.length === b.indices.length
    && a.vertices.every((v, i) => v === b.vertices[i]) && a.indices.every((v, i) => v === b.indices[i]));
  const meshOf = items.map((it) => {
    let k = it.live ? -1 : meshes.findIndex((m, j) => m === it.mesh && !moving[j]);
    if (k < 0 && !it.live && it.mesh.indices.length > 3000) {
      const key = contentKey(it.mesh);
      k = (byContent.get(key) ?? []).find((j) => !moving[j] && same(meshes[j], it.mesh)) ?? -1;
      if (k < 0) byContent.set(key, [...(byContent.get(key) ?? []), meshes.length]);
    }
    if (k < 0) {
      k = meshes.push(it.mesh) - 1;
      moving.push(it.live ? it : null);
    }
    return k;
  });
  const traced = traceMeshes(meshes.map((m, k) => moving[k]
    ? { vertices: m.vertices, indices: m.indices, tags: Array.from({ length: m.indices.length / 3 }, (_, i) => i) }
    : m), { id });

  // Meshes that move: every frame, their triangles are rebuilt from the vertices their GPU code
  // wrote (in the order the hierarchy keeps them: each triangle's tag is its place in the mesh).
  const corners: Record<number, Buf> = {};
  moving.forEach((it, k) => {
    if (!it) return;
    const m = traced.meshes[k];
    const indices = buffer(meshes[k].indices.length, { id: `${id}.moving-${k}.indices`, data: meshes[k].indices });
    const hw = hardwareRays();
    if (hw) corners[k] = buffer(m.tris * 9, { id: `${id}.moving-${k}.corners` });
    const code = hw
      ? DEFORM.replace("//CORNERS", DEFORM_CORNERS).replace("//WRITE", "put(i * 9u, a.pos_u.xyz); put(i * 9u + 3u, b.pos_u.xyz); put(i * 9u + 6u, c.pos_u.xyz);")
      : DEFORM;
    derive(() => {
      compute({ code } as Kernel, {
        id: `${id}.moving-${k}`, count: m.tris, params: { first: m.tri },
        bind: { verts: it.live!, idx: indices, tags: traced.tags, tris: traced.tris, ...(hw ? { corners: corners[k] } : {}) },
      });
      // The WGSL walk's hierarchy: every box made to fit the moved triangles again, children
      // before parents (a child always comes after its parent). Exact, so rays test no more
      // than for a still mesh. (Padding every box by the largest movement instead made every
      // ray test nearly every triangle — GPU work long enough to hang the machine.)
      if (!hw) compute({ code: REFIT } as Kernel, { id: `${id}.moving-${k}.refit`, count: 1, params: { node: m.node, nodes: m.nodes, tri: m.tri }, bind: { tr_nodes_rw: traced.nodes, tris: traced.tris } });
    }, { shutter: true });
  });


  const row = (it: TraceItem, n: number, late: number): Record<string, Signal> => {
    const m = traced.meshes[meshOf[n]];
    const d = (s: Signal) => (late ? delayed(s, late) : s);
    return {
      position: it.position, offset: d(it.offset), rotate: d(it.rotate), scale: d(it.scale),
      color: it.color, emissive: it.emissive,
      lo: it.mesh.bounds[0].map((v) => v - (it.pad ?? 0)) as V3, hi: it.mesh.bounds[1].map((v) => v + (it.pad ?? 0)) as V3,
      metallic: it.metallic, roughness: it.roughness, transmission: it.transmission, ior: it.ior, translucency: it.translucency ?? 0, scatter: it.scatter ?? 0,
      node: m.node, tri: m.tri, hook: hookOf[n], shadow: it.castShadow ? 1 : 0,
      passes_light: passesLight(it) ? 1 : 0,
      visible: d(it.visible), index: it.index, light: it.light ? 1 : 0,
    };
  };
  // (Where the GPU traces rays itself, the objects are also kept in its ray-tracing structure.)
  const rays = { tris: traced.tris, parts: items.map((it, n) => ({
    tri: traced.meshes[meshOf[n]].tri, tris: traced.meshes[meshOf[n]].tris, mask: 1 | (it.light ? 2 : 4) | (it.castShadow ? 8 : 0),
    // (A moving mesh's own structure is rebuilt each frame from these corners.)
    ...(corners[meshOf[n]] ? { dynamic: corners[meshOf[n]].id } : {}),
  })) };
  // Still copies alike but for where they stand, their size and color (a crowd) are packed into
  // groups: a full row of signals each made a stand of 47 000 people an 850 MB graph. Row order
  // is free (the kernel finds everything through the row), except that lights come first.
  const nowRows = items.map((it, n) => row(it, n, 0));
  const lateRows = items.map((it, n) => row(it, n, 1 / setup.fps));
  // (The late rows are keyed by the same objects as the rows of now: a shared bob is delayed
  // once per row, so its late copies are not the same object. Group by now, build both.)
  const { order, lists } = packRows(nowRows, items.map((it) => !it.light));
  const flat = order.slice(0, order.length - lists.reduce((a, l) => a + l.length, 0));
  const placed = { tris: rays.tris, parts: order.map((n) => rays.parts[n]) };
  const objects = buffer(items.length, { id: `${id}.objects`, live: flat.map((n) => nowRows[n]), groups: groupsOf(nowRows, lists), rays: placed });
  const before = buffer(items.length, { id: `${id}.objects-before`, live: flat.map((n) => lateRows[n]), groups: groupsOf(lateRows, lists), rays: setup.fast ? placed : undefined });

  const fog = setup.fog;
  const s = setup.shared;
  const params: Record<string, Signal> = {
    cam_target: s.cam_target, cam_azimuth: s.cam_azimuth, cam_elevation: s.cam_elevation, cam_distance: s.cam_distance, cam_fov: s.cam_fov,
    prev_cam_target: delayed(s.cam_target, 1 / setup.fps), prev_cam_azimuth: delayed(s.cam_azimuth, 1 / setup.fps), prev_cam_elevation: delayed(s.cam_elevation, 1 / setup.fps),
    prev_cam_distance: delayed(s.cam_distance, 1 / setup.fps), prev_cam_fov: delayed(s.cam_fov, 1 / setup.fps),
    focus_point: setup.lens.focusPoint, focus_distance: setup.lens.focusDistance, lens_blur: setup.lens.blur, lens_fnumber: setup.lens.fnumber,
    gate_height_mm: setup.lens.sensorHeightMm, blades: setup.lens.blades,
    sun_dir: s.sun_dir, sun_color: s.sun_color, sky_color: s.sky_color, ground_color: s.ground_color, env: s.env, env_intensity: s.env_intensity,
    sun_angle: setup.sunSize,
    floor_mode: setup.floor.mode, floor_color: setup.floor.color, floor_roughness: setup.floor.roughness, floor_metallic: setup.floor.metallic, floor_radius: setup.floor.radius, floor_center: setup.floor.center,
    fog_density: fog?.density ?? 0, fog_color: fog?.color ?? [0.92, 0.94, 0.97], fog_center: fog?.center ?? setup.sceneCenter,
    fog_radius: fog?.radius ?? setup.sceneRadius * 3, fog_anisotropy: Math.min(0.999, Math.max(-0.999, fog?.anisotropy ?? 0.3)), fog_uniform: fogCode ? 0 : 1, watch_shadows: 0,
    bounces: setup.bounces, clamp_indirect: setup.clamp, backdrop: setup.backdrop ? 1 : 0, seed: 0, pad: [0, 0],
    lights: items.filter((it) => it.light).length, shutter: setup.shutter, rolling_readout: setup.rollingReadout, readout_bands: setup.readoutBands,
    // (The cache: off except for the fast mode's light paths. Cells are 1/50 of the scene across.)
    cache: 0, cache_cell: Math.max(setup.sceneRadius / 50, 1e-3), cache_keep: 0,
    fresh: freshAt(setup.cuts ?? [], setup.fps),
  };
  const baseBind = { tr_objects: objects, tr_tris: traced.tris, ...(hard ? { tr_world: objects } : { tr_nodes: traced.nodes }), ...(cdf ? { tr_cdf: cdf } : {}), ...(setup.environment ? { tr_envmap: setup.environment.map, tr_envsoft: setup.environment.soft } : {}), ...(setup.images ? { tr_images: setup.images } : {}) };

  // Rebuild the receiver lattice each frame from its own live transforms,
  // before any cached or uncached camera path. It carries no history.
  let flux: Buf | undefined;
  if (caustics) {
    const sources = order.flatMap((n, row) => caster(items[n]) ? [row] : []);
    const list = buffer(sources.length, { id: `${id}.photon-sources`, data: sources });
    const gridBuffer = buffer(buckets * 4, { id: `${id}.photon-map` });
    derive(() => {
      compute(PHOTON_CLEAR, { id: `${id}.photon-clear`, bind: {tr_flux: gridBuffer}, count: buckets });
      compute({ ...(setup.fog?.shader ?? {}), code: shooting } as Kernel, {
        id: `${id}.photon-trace`, count: shots, step: "tr_shoot", params,
        bind: { ...baseBind, tr_flux: gridBuffer, tr_casters: list },
      });
    });
    flux = gridBuffer;
  }
  const bind = { ...baseBind, ...(flux ? { tr_flux: flux } : {}) };
  const scale = setup.resolution;
  const guide = image(kernel("guide"), { id: `${id}.guide`, params, bind, scale });
  const albedo = image(kernel("albedo"), { id: `${id}.albedo`, params, bind, scale });
  const motion = image(kernel("motion"), { id: `${id}.motion`, params, bind: { ...bind, tr_prev: before }, scale });

  // Fast mode: each frame takes `perFrame` samples, and `reuse` frames of them stand in for
  // the rest (256 samples: 8 per frame over 32 frames).
  const perFrame = setup.fast ? Math.min(16, Math.max(4, 2 * Math.round(setup.samples / 64))) : setup.samples;
  const reuse = Math.min(32, Math.max(4, Math.round(setup.samples / perFrame)));
  // What the denoiser divides out before smoothing and puts back after. Fast mode: the halves
  // are already light alone.
  let plain = albedo;
  let age: Tex | null = null, pure: Record<string, Tex | Buf> | null = null, where: Record<string, Tex> | null = null;
  let lit = params;
  if (setup.fast) {
    // The light cache, filled before this frame's paths read it. Where anything but the camera
    // moves, a cell forgets sooner (it averages fewer samples), so the light can follow.
    const moving = (v: Signal) => typeof v === "object" && !Array.isArray(v);
    const still = !items.some((it) => !!it.live || [it.offset, it.rotate, it.scale, it.color, it.emissive, it.visible].some(moving))
      && !["sun_dir", "sun_color", "sky_color", "ground_color", "env_intensity"].some((k) => moving(s[k]));
    const cache = buffer(CELLS * 8, { id: `${id}.cache` });
    lit = { ...params, cache: 1 };
    const walks = Math.max(4096, Math.round(setup.size[0] * setup.size[1] * setup.resolution * setup.resolution / (hard ? 8 : 32)));
    // (Unclamped: a cell averages thousands of samples, so a rare bright one is no speck there,
    // and clamping it would take real light away — measured: 15% too dark in a hazy room.)
    compute({ ...(setup.fog?.shader ?? {}), code: filling + CACHE_FILL } as Kernel, { id: `${id}.cache-fill`, bind: { ...bind, tr_cache: cache }, count: walks, params: { ...lit, clamp_indirect: 0 }, step: "tr_fill" });
    compute({ code: CACHE_AGE } as Kernel, { id: `${id}.cache-age`, bind: { tr_cache: cache }, count: CELLS, params: { keep: still ? 8192 : 384 } });
    plain = image({ code: "fn image(uv: vec2f) -> vec4f { return vec4f(1.0); }" } as Kernel, { id: `${id}.white`, size: [4, 4] });
    pure = { tr_ids: albedo, tr_depths: motion, tr_cache: cache };
    const tint = image(kernel("tint"), { id: `${id}.tint`, params: { ...params, seed: 5, watch_shadows: still ? 0 : 1 }, bind: { ...bind, tr_ids: albedo, tr_depths: motion }, samples: perFrame, scale });
    pure.tr_tintmap = tint;
    // What the previous frame's first surfaces were, to tell whether a pixel's history is its own.
    const late: Record<string, Signal> = {};
    for (const [name, value] of Object.entries(params)) late[name] = name.startsWith("prev_") ? value : delayed(value, 1 / setup.fps);
    const guideBefore = image(kernel("guide"), { id: `${id}.guide-before`, params: late, bind: { ...bind, tr_objects: before, ...(hard ? { tr_world: before } : {}) }, scale });
    where = { guide, guide_before: guideBefore, motion, tint };
    age = image(HISTORY_AGE, { id: `${id}.age`, bind: where, params: { cap: reuse, fresh: params.fresh, warm: hard ? WARM : 4 }, feedback: "history", scale });
  }
  // Two independent halves of the samples (see the denoiser above).
  const half = Math.max(1, Math.round(perFrame / 2));
  // With adaptive sampling each half first takes a quarter of its samples everywhere…
  const first = setup.adaptive && !setup.fast && half >= 16 ? Math.max(8, Math.round(half / 4)) : half;
  let halves = [0, 1].map((n) => image(kernel(setup.fast ? "light" : "color", setup.fast), {
    id: `${id}.samples-${n ? "b" : "a"}`, params: { ...lit, seed: n * 977 + 1 }, bind: pure ? { ...bind, ...pure } : bind, samples: first, shutter: setup.fast ? 0 : setup.shutter, rollingReadout: setup.fast ? 0 : setup.rollingReadout, readoutBands: setup.readoutBands, scale,
  }));
  // Fast mode: each half has two layers (base light and other light), each kept over frames.
  let others: Tex[] = [];
  if (age && where) {
    const ages = age, w = where;
    const keep = (cur: Tex, name: string) => image(HISTORY_JOIN, { id: `${id}.${name}`, bind: { ...w, cur, age: ages }, params: { fresh: params.fresh }, feedback: "history", scale });
    others = halves.map((h, n) => keep(layerOf(h, "other"), `kept-other-${n ? "b" : "a"}`));
    halves = halves.map((h, n) => keep(h, `kept-${n ? "b" : "a"}`));
  }
  if (setup.adaptive && first < half) {
    // …then the rest only where the picture is still grainy.
    const grain = image(DENOISE_NOISE, { id: `${id}.grain`, bind: { half_a: halves[0], half_b: halves[1], albedo }, scale });
    const need = image(NEED_MORE, { id: `${id}.need`, bind: { noise: grain, half_a: halves[0], half_b: halves[1], albedo }, params: { threshold: setup.adaptive.threshold }, scale });
    halves = halves.map((base, n) => {
      const more = image(kernel("more"), {
        id: `${id}.more-${n ? "b" : "a"}`, params: { ...params, seed: n * 977 + 4001 }, bind: { ...bind, tr_need: need }, samples: half - first, shutter: setup.shutter, rollingReadout: setup.rollingReadout, readoutBands: setup.readoutBands, scale,
      });
      return image(JOIN_MORE, { id: `${id}.joined-${n ? "b" : "a"}`, bind: { half: base, more, need }, params: { first, extra: half - first, channel: 0 }, scale });
    });
  }
  // Grain removal for one quantity (two halves of it): the picture, or in fast mode each layer.
  const clean = (pair: Tex[], name: string): Tex => {
    const both = { half_a: pair[0], half_b: pair[1] };
    if (!setup.denoise) return image(DENOISE_MEAN, { id: `${id}.${name}samples`, bind: both, scale });
    const strength = setup.denoise.strength;
    const noise = age
      ? image(HISTORY_NOISE, { id: `${id}.${name}noise`, bind: { ...both, age }, scale })
      : image(DENOISE_NOISE, { id: `${id}.${name}noise`, bind: { ...both, albedo: plain }, scale });
    let c = image(DENOISE_SPLIT, { id: `${id}.${name}denoise-in`, bind: { ...both, albedo: plain, noise }, scale });
    [1, 2, 4, 8].forEach((step, n) => {
      c = image(DENOISE_PASS, { id: `${id}.${name}denoise${n + 1}`, bind: { src: c, guide, noise, object_ids: albedo }, params: { step, reach: (REACH * strength) / (1 << n) }, scale });
    });
    return setup.fast ? c : image(DENOISE_JOIN, { id: `${id}.denoised`, bind: { src: c, albedo }, scale });
  };
  let color = clean(halves, "");
  if (setup.fast) {
    // The picture itself: camera rays through the lens and the shutter, taking the light kept
    // for whatever they meet. (Cheap rays: more of them than there are light paths.)
    color = image(kernel("resolve"), {
      id: `${id}.resolved`, params: { ...params, seed: 9 },
      bind: { ...bind, tr_ids: albedo, tr_depths: motion, tr_tintmap: pure!.tr_tintmap, tr_normals: guide, tr_light: color, tr_other_light: clean(others, "other-") },
      samples: Math.min(64, Math.max(16, Math.round(setup.samples / 8))), shutter: setup.shutter, rollingReadout: setup.rollingReadout, readoutBands: setup.readoutBands, scale,
    });
  }
  const primary = (seed: number, name: string) => image(kernel("primary"), { id: `${id}.primary-${name}`, params: { ...params, seed }, bind, scale });
  return { color, guide, albedo, motion, primary: setup.primaryPasses ? {
    normal: primary(1, "normal"), color: primary(0, "color"), properties: primary(2, "properties")
  } : undefined };
}


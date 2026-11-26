// Scenewright WGSL standard library.
//
// Every kernel can call these without importing anything. If a kernel defines a function or
// constant with the same name, the kernel's own definition wins and this one is left out.
//
// Also always available (declared by the engine):
//   sw.time        f32    seconds
//   sw.dt          f32    seconds per step (compute) or per frame
//   sw.frame       u32    frame index
//   sw.count       u32    element count (compute) / instance count (draw)
//   sw.resolution  vec2f  size in pixels of the texture being written
//   linear_sampler, nearest_sampler
//
// Each item starts with a `//# name [: dependencies]` marker.

//# PI
const PI: f32 = 3.14159265358979;

//# TAU
const TAU: f32 = 6.28318530717959;

//# sample :
/// Bilinear sample at uv (0,0 = top-left, 1,1 = bottom-right). Safe in any control flow.
fn sample(tex: texture_2d<f32>, uv: vec2f) -> vec4f {
    return textureSampleLevel(tex, linear_sampler, uv, 0.0);
}

//# texel
/// Exact texel fetch by integer pixel coordinate (clamped to the texture).
fn texel(tex: texture_2d<f32>, px: vec2i) -> vec4f {
    let size = vec2i(textureDimensions(tex));
    return textureLoad(tex, clamp(px, vec2i(0), size - vec2i(1)), 0);
}

//# hash_u32
/// Integer hash (PCG). Deterministic on every GPU.
fn hash_u32(x: u32) -> u32 {
    let state = x * 747796405u + 2891336453u;
    let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

//# rand : hash_u32
/// Uniform random in [0,1) for element `i` and stream `seed`. Same inputs → same output, always.
fn rand(i: u32, seed: u32) -> f32 {
    return f32(hash_u32(i ^ hash_u32(seed + 0x9e3779b9u)) >> 8u) / 16777216.0;
}

//# hash21
/// Hash a 2D point to [0,1).
fn hash21(p: vec2f) -> f32 {
    var q = fract(p * vec2f(123.34, 456.21));
    q += dot(q, q + 45.32);
    return fract(q.x * q.y);
}

//# hash22 : hash21
/// Hash a 2D point to a 2D value in [0,1).
fn hash22(p: vec2f) -> vec2f {
    let n = hash21(p);
    return vec2f(n, hash21(p + n + 17.17));
}

//# hash31
/// Hash a 3D point to [0,1).
fn hash31(p: vec3f) -> f32 {
    var q = fract(p * 0.1031);
    q += dot(q, q.zyx + 31.32);
    return fract((q.x + q.y) * q.z);
}

//# noise2 : hash21
/// Smooth value noise in [0,1].
fn noise2(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
        mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x),
        u.y,
    );
}

//# noise3 : hash31
/// Smooth 3D value noise in [0,1].
fn noise3(p: vec3f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash31(i), hash31(i + vec3f(1.0, 0.0, 0.0)), u.x),
            mix(hash31(i + vec3f(0.0, 1.0, 0.0)), hash31(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y),
        mix(mix(hash31(i + vec3f(0.0, 0.0, 1.0)), hash31(i + vec3f(1.0, 0.0, 1.0)), u.x),
            mix(hash31(i + vec3f(0.0, 1.0, 1.0)), hash31(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y),
        u.z,
    );
}

//# fbm2 : noise2
/// Fractal noise: `octaves` layers of noise2, in [0,1).
fn fbm2(p: vec2f, octaves: i32) -> f32 {
    var sum = 0.0;
    var amp = 0.5;
    var q = p;
    for (var i = 0; i < octaves; i++) {
        sum += amp * noise2(q);
        q = q * 2.02 + vec2f(13.7, 7.1);
        amp *= 0.5;
    }
    return sum;
}

//# fbm3 : noise3
/// Fractal noise in 3D: `octaves` layers of noise3, in [0,1). For patterns that must not stretch
/// or seam on any face of an object: grain, speckle, stains.
fn fbm3(p: vec3f, octaves: i32) -> f32 {
    var sum = 0.0;
    var amp = 0.5;
    var q = p;
    for (var i = 0; i < octaves; i++) {
        sum += amp * noise3(q);
        q = q * 2.02 + vec3f(13.7, 7.1, 3.3);
        amp *= 0.5;
    }
    return sum;
}

//# bump :
/// Tilt a surface normal by the slope of a height field, for pores, dents and ridges without
/// geometry. `g` is the height's gradient (how fast it rises along x, y and z, per meter);
/// `strength` is the height in meters that a change of 1 in the field stands for.
///   let e = 0.0005;  let h = fbm3(p * 400.0, 3);
///   let g = vec3f(fbm3((p + vec3f(e, 0, 0)) * 400.0, 3) - h, fbm3((p + vec3f(0, e, 0)) * 400.0, 3) - h, fbm3((p + vec3f(0, 0, e)) * 400.0, 3) - h) / e;
///   s.normal = bump(s.normal, g, 0.0003);
fn bump(n: vec3f, g: vec3f, strength: f32) -> vec3f {
    let along = g - n * dot(g, n);
    return normalize(n - along * strength);
}

//# curl2 : noise2
/// Divergence-free 2D flow field from noise (good for swirling particles).
fn curl2(p: vec2f) -> vec2f {
    let e = 0.01;
    let dx = noise2(p + vec2f(e, 0.0)) - noise2(p - vec2f(e, 0.0));
    let dy = noise2(p + vec2f(0.0, e)) - noise2(p - vec2f(0.0, e));
    return vec2f(dy, -dx) / (2.0 * e);
}

//# rot2
/// 2D rotation matrix for an angle in radians.
fn rot2(a: f32) -> mat2x2f {
    let c = cos(a);
    let s = sin(a);
    return mat2x2f(c, s, -s, c);
}

//# palette
/// Cosine palette: a + b * cos(TAU * (c * t + d)).
fn palette(t: f32, a: vec3f, b: vec3f, c: vec3f, d: vec3f) -> vec3f {
    return a + b * cos(6.28318530717959 * (c * t + d));
}

//# luma
/// Relative luminance of a linear RGB color.
fn luma(c: vec3f) -> f32 {
    return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}

//# srgb_to_linear
fn srgb_to_linear(c: vec3f) -> vec3f {
    return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

//# linear_to_srgb
fn linear_to_srgb(c: vec3f) -> vec3f {
    return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

//# aces
/// ACES filmic tone curve: HDR linear in, [0,1] linear out.
fn aces(x: vec3f) -> vec3f {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

//# sd_circle
fn sd_circle(p: vec2f, r: f32) -> f32 {
    return length(p) - r;
}

//# sd_box
/// Signed distance to a box with half-size `b` and corner radius `r`.
fn sd_box(p: vec2f, b: vec2f, r: f32) -> f32 {
    let q = abs(p) - b + r;
    return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

//# quad_corner
/// Corner of a unit quad for a draw kernel with 6 vertices per instance: returns (-1..1, -1..1).
fn quad_corner(vertex: u32) -> vec2f {
    var x = array<f32, 6>(-1.0, 1.0, -1.0, -1.0, 1.0, 1.0);
    var y = array<f32, 6>(-1.0, -1.0, 1.0, 1.0, -1.0, 1.0);
    return vec2f(x[vertex % 6u], y[vertex % 6u]);
}

//# px_to_clip
/// Convert a pixel position (origin top-left, y down) on the current target to clip space.
fn px_to_clip(px: vec2f) -> vec4f {
    let ndc = px / sw.resolution * 2.0 - 1.0;
    return vec4f(ndc.x, -ndc.y, 0.0, 1.0);
}

//# ease_out
/// Fast start, gentle stop (cubic). x in 0..1.
fn ease_out(x: f32) -> f32 {
    let u = 1.0 - clamp(x, 0.0, 1.0);
    return 1.0 - u * u * u;
}

//# ease_in_out
/// Gentle start and stop (cubic). x in 0..1.
fn ease_in_out(x: f32) -> f32 {
    let c = clamp(x, 0.0, 1.0);
    if (c < 0.5) { return 4.0 * c * c * c; }
    let u = -2.0 * c + 2.0;
    return 1.0 - u * u * u * 0.5;
}

//# ease_out_back
/// Overshoots slightly, then settles. x in 0..1.
fn ease_out_back(x: f32) -> f32 {
    let u = clamp(x, 0.0, 1.0) - 1.0;
    return 1.0 + 2.70158 * u * u * u + 1.70158 * u * u;
}

//# progress
/// 0 before `start`, 1 after `start + duration`, linear in between: the usual input to an ease.
fn progress(t: f32, start: f32, duration: f32) -> f32 {
    return clamp((t - start) / max(duration, 0.0001), 0.0, 1.0);
}

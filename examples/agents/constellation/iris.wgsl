struct Params { progress: f32, glow: vec3f }
var a: texture_2d<f32>;
var b: texture_2d<f32>;

fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = uv * sw.resolution;
    let d = length(px - sw.resolution * 0.5);
    let maxr = length(sw.resolution * 0.5) + 60.0;
    let r = p.progress * maxr;
    let inside = 1.0 - smoothstep(r - 2.0, r + 2.0, d);
    let edge = exp(-pow((d - r) / 14.0, 2.0)) * 4.0 + exp(-pow((d - r) / 70.0, 2.0)) * 0.8;
    let live = smoothstep(0.0, 0.02, p.progress) * (1.0 - smoothstep(0.96, 1.0, p.progress));
    let base = mix(sample(a, uv), sample(b, uv), inside);
    return base + vec4f(p.glow * edge * live, 0.0);
}

struct Pt { goal: vec2f, delay: f32, link: f32 }
var<storage, read> pts: array<Pt>;

struct V { @builtin(position) position: vec4f, @location(0) c: vec2f, @location(1) b: f32 }

fn vertex(instance: u32, vertex: u32, t: f32) -> V {
    let pt = pts[instance];
    let start = (vec2f(rand(instance, 1u), rand(instance, 2u)) * 0.9 + 0.05) * sw.resolution;
    let k = clamp((t - pt.delay) / 2.0, 0.0, 1.0);
    let e = 1.0 - pow(1.0 - k, 3.0);
    let swirl = vec2f(-(pt.goal.y - start.y), pt.goal.x - start.x) * 0.0006 * sin(k * PI) * 60.0 * 0.25;
    let pos = mix(start, pt.goal, e) + swirl;
    let tw = 1.0 + 0.35 * sin(t * 3.0 + rand(instance, 3u) * TAU) * e;
    let b = mix(0.55, 1.0, e) * tw;
    let c = quad_corner(vertex);
    return V(px_to_clip(pos + c * 26.0), c, b);
}

fn fragment(v: V, t: f32) -> vec4f {
    let d = length(v.c) * 26.0;
    let glow = exp(-d * d / 60.0) * 0.9 + exp(-d * d / 6.0) * 2.5;
    let col = vec3f(0.55, 0.75, 1.0) * glow * v.b * 0.9;
    return vec4f(col, 0.0);
}

struct Params { prog: f32 }
struct Pt { goal: vec2f, delay: f32, link: f32 }
var<storage, read> pts: array<Pt>;

struct V { @builtin(position) position: vec4f, @location(0) c: vec2f }

fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> V {
    let n = arrayLength(&pts);
    if (instance + 1u >= n || pts[instance].link < 0.5) {
        return V(vec4f(0.0), vec2f(0.0));
    }
    let a = pts[instance].goal;
    let b = pts[instance + 1u].goal;
    let seg = clamp(p.prog * f32(n) - f32(instance), 0.0, 1.0);
    if (seg <= 0.0) { return V(vec4f(0.0), vec2f(0.0)); }
    let e = a + (b - a) * seg;
    let dir = normalize(b - a);
    let nrm = vec2f(-dir.y, dir.x);
    let c = quad_corner(vertex);
    let pos = a + (e - a) * (c.x * 0.5 + 0.5) + nrm * c.y * 7.0;
    return V(px_to_clip(pos), c);
}

fn fragment(v: V, t: f32, p: Params) -> vec4f {
    let w = exp(-v.c.y * v.c.y * 5.0);
    return vec4f(vec3f(0.35, 0.6, 1.0) * w * 0.9, 0.0);
}

struct Particle { pos: vec2f, vel: vec2f }
struct Params { gravity: f32, drag: f32, life: f32 }
var<storage, read_write> particles: array<Particle>;

const PER_BURST: u32 = 40000u;
// x, y, start time, speed
fn burst_info(b: u32) -> vec4f {
    var d = array<vec4f, 6>(
        vec4f(520.0, 380.0, 0.4, 520.0),
        vec4f(1380.0, 300.0, 1.5, 560.0),
        vec4f(960.0, 250.0, 2.7, 640.0),
        vec4f(300.0, 460.0, 3.8, 480.0),
        vec4f(1600.0, 430.0, 4.6, 500.0),
        vec4f(960.0, 340.0, 5.6, 720.0),
    );
    return d[min(b, 5u)];
}
fn burst_color(b: u32) -> vec3f {
    var c = array<vec3f, 6>(
        vec3f(1.0, 0.35, 0.08), vec3f(0.1, 0.5, 1.0), vec3f(1.0, 0.8, 0.2),
        vec3f(0.9, 0.15, 0.8), vec3f(0.15, 1.0, 0.45), vec3f(1.0, 0.95, 0.85),
    );
    return c[min(b, 5u)];
}

fn init(i: u32) {
    let b = i / PER_BURST;
    let info = burst_info(b);
    let a = rand(i, 1u) * TAU;
    let s = info.w * (0.15 + 0.85 * sqrt(rand(i, 2u)));
    particles[i].pos = info.xy;
    particles[i].vel = vec2f(cos(a), sin(a)) * s;
}

fn step(i: u32, t: f32, p: Params) {
    let b = i / PER_BURST;
    let info = burst_info(b);
    if (t < info.z) { return; }
    var v = particles[i].vel;
    v *= exp(-p.drag * sw.dt);
    v.y += p.gravity * sw.dt;
    particles[i].vel = v;
    particles[i].pos += v * sw.dt;
}

struct V { @builtin(position) position: vec4f, @location(0) corner: vec2f, @location(1) col: vec4f }
fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> V {
    let b = instance / PER_BURST;
    let info = burst_info(b);
    let age = t - info.z;
    let c = quad_corner(vertex);
    var life = p.life * (0.75 + 0.5 * rand(instance, 3u));
    var k = clamp(1.0 - age / life, 0.0, 1.0);
    var vis = select(0.0, 1.0, age >= 0.0 && k > 0.0);
    let size = 3.0 * vis;
    let flash = 1.0 + 1.5 * exp(-age * 8.0);
    let tw = 0.7 + 0.3 * sin(age * 30.0 + rand(instance, 4u) * TAU);
    let col = burst_color(b) * k * k * 0.9 * flash * tw * vis;
    return V(px_to_clip(particles[instance].pos + c * size), c, vec4f(col, 1.0));
}
fn fragment(v: V) -> vec4f {
    let f = max(1.0 - length(v.corner), 0.0);
    return vec4f(v.col.rgb * f * f, 0.0);
}

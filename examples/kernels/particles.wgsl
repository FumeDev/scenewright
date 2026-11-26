// A particle system written entirely as user code: one file, three kernels' worth of functions.
//   init/step  — compute: one invocation per particle
//   vertex/fragment — draw: one soft quad per particle, additive
// Positions and velocities are in video pixels and pixels per second.

struct Particle { pos: vec2f, vel: vec2f }

// Declared read_write for the simulation; the draw node gets a read-only view automatically.
var<storage, read_write> particles: array<Particle>;

struct Params {
    flow: f32,        // strength of the swirling noise field
    pull: f32,        // strength of the pull toward the attractor
    drag: f32,        // velocity damping per second
    size: f32,        // quad half-size in pixels
    intensity: f32,   // light per particle (HDR; many overlap)
}

fn attractor(t: f32) -> vec2f {
    let c = sw.resolution * 0.5;
    return c + vec2f(cos(t * 0.7) * 420.0, sin(t * 1.1) * 220.0);
}

fn init(i: u32) {
    // A ring around the center, with a tangential kick so it starts as a spinning galaxy.
    let a = rand(i, 1u) * TAU;
    let r = 120.0 + sqrt(rand(i, 2u)) * 380.0;
    let dir = vec2f(cos(a), sin(a));
    particles[i].pos = sw.resolution * 0.5 + dir * r;
    particles[i].vel = vec2f(-dir.y, dir.x) * (160.0 + rand(i, 3u) * 120.0);
}

fn step(i: u32, t: f32, p: Params) {
    var part = particles[i];
    let field = curl2(part.pos * 0.0035 + vec2f(0.0, t * 0.15)) * p.flow;
    let to = attractor(t) - part.pos;
    let d = max(length(to), 40.0);
    let gravity = to / d * p.pull * 9000.0 / d;
    part.vel += (field + gravity) * sw.dt;
    part.vel *= exp(-p.drag * sw.dt);
    part.pos += part.vel * sw.dt;
    // Wrap around the frame with a margin so nothing pops at the edges.
    let m = 60.0;
    part.pos = (part.pos + m) - floor((part.pos + m) / (sw.resolution + 2.0 * m)) * (sw.resolution + 2.0 * m) - m;
    particles[i] = part;
}

struct V {
    @builtin(position) position: vec4f,
    @location(0) corner: vec2f,
    @location(1) color: vec3f,
}

fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> V {
    let part = particles[instance];
    let corner = quad_corner(vertex);
    let speed = length(part.vel);
    // Slow = deep blue, fast = hot orange.
    let heat = smoothstep(120.0, 460.0, speed);
    let color = mix(vec3f(0.04, 0.22, 1.0), vec3f(1.0, 0.38, 0.06), heat);
    return V(px_to_clip(part.pos + corner * p.size), corner, color * p.intensity);
}

fn fragment(v: V) -> vec4f {
    let falloff = max(1.0 - dot(v.corner, v.corner), 0.0);
    return vec4f(v.color * falloff * falloff, 0.0);
}

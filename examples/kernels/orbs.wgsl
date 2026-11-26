// A whole 3D scene as one image kernel: ray-marched chrome orbs over a reflective floor,
// soft shadows, ambient occlusion, fog and a procedural sky. No engine 3D features are used —
// this is what "the model writes the GPU code itself" looks like.
//
// Output is scene-linear HDR (the sun disc is far above 1.0); bloom and tone mapping happen in
// later nodes.

struct Params {
    sun_angle: f32,   // radians around the horizon
    bounce: f32,      // orb bounce height
    fog: f32,         // fog density
    tint: vec3f,      // orb base color
}

const STEPS: i32 = 72;
const FAR: f32 = 40.0;

fn sd_sphere(p: vec3f, r: f32) -> f32 { return length(p) - r; }

fn smin(a: f32, b: f32, k: f32) -> f32 {
    let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
}

// Returns (distance, material id): 0 floor, 1 orbs.
fn scene(p: vec3f, t: f32, bounce: f32) -> vec2f {
    var d = 1e9;
    for (var i = 0; i < 5; i++) {
        let f = f32(i);
        let a = t * 0.6 + f * 1.2566;
        let c = vec3f(cos(a) * 2.2, 0.75 + abs(sin(t * 1.7 + f * 0.9)) * bounce, sin(a) * 2.2);
        d = smin(d, sd_sphere(p - c, 0.75), 0.35);
    }
    d = smin(d, sd_sphere(p - vec3f(0.0, 1.1 + sin(t * 0.9) * 0.15, 0.0), 1.1), 0.5);
    let floor_d = p.y;
    if (floor_d < d) { return vec2f(floor_d, 0.0); }
    return vec2f(d, 1.0);
}

fn normal_at(p: vec3f, t: f32, b: f32) -> vec3f {
    let e = vec2f(0.0015, 0.0);
    return normalize(vec3f(
        scene(p + e.xyy, t, b).x - scene(p - e.xyy, t, b).x,
        scene(p + e.yxy, t, b).x - scene(p - e.yxy, t, b).x,
        scene(p + e.yyx, t, b).x - scene(p - e.yyx, t, b).x,
    ));
}

fn march(ro: vec3f, rd: vec3f, t: f32, b: f32) -> vec2f {
    var dist = 0.02;
    var mat = -1.0;
    for (var i = 0; i < STEPS; i++) {
        let h = scene(ro + rd * dist, t, b);
        if (h.x < 0.0015 * dist) { mat = h.y; break; }
        dist += h.x;
        if (dist > FAR) { break; }
    }
    return vec2f(dist, mat);
}

fn soft_shadow(ro: vec3f, rd: vec3f, t: f32, b: f32) -> f32 {
    var res = 1.0;
    var d = 0.05;
    for (var i = 0; i < 28; i++) {
        let h = scene(ro + rd * d, t, b).x;
        res = min(res, 10.0 * h / d);
        d += clamp(h, 0.03, 0.4);
        if (res < 0.005 || d > 12.0) { break; }
    }
    return clamp(res, 0.0, 1.0);
}

fn ambient_occlusion(p: vec3f, n: vec3f, t: f32, b: f32) -> f32 {
    var occ = 0.0;
    var w = 1.0;
    for (var i = 1; i <= 5; i++) {
        let h = 0.06 * f32(i);
        occ += (h - scene(p + n * h, t, b).x) * w;
        w *= 0.7;
    }
    return clamp(1.0 - 2.2 * occ, 0.0, 1.0);
}

fn sky(rd: vec3f, sun: vec3f) -> vec3f {
    let horizon = srgb_to_linear(vec3f(0.95, 0.62, 0.42));
    let zenith = srgb_to_linear(vec3f(0.10, 0.16, 0.38));
    var c = mix(horizon, zenith, pow(clamp(rd.y, 0.0, 1.0), 0.45));
    let s = max(dot(rd, sun), 0.0);
    c += vec3f(1.0, 0.75, 0.45) * (pow(s, 350.0) * 40.0 + pow(s, 12.0) * 0.35);
    return c;
}

fn shade(ro: vec3f, rd: vec3f, hit: vec2f, t: f32, p: Params, sun: vec3f) -> vec4f {
    // returns color.rgb and reflectivity in .a
    let pos = ro + rd * hit.x;
    let n = normal_at(pos, t, p.bounce);
    let sh = soft_shadow(pos + n * 0.01, sun, t, p.bounce);
    let ao = ambient_occlusion(pos, n, t, p.bounce);
    let diff = max(dot(n, sun), 0.0) * sh;
    var albedo = p.tint;
    var refl = 0.55;
    if (hit.y < 0.5) {
        let check = (floor(pos.x * 0.5) + floor(pos.z * 0.5)) % 2.0;
        albedo = mix(vec3f(0.012, 0.012, 0.016), vec3f(0.05, 0.05, 0.065), abs(check));
        refl = 0.28;
    }
    let ambient = mix(vec3f(0.05, 0.035, 0.04), vec3f(0.035, 0.06, 0.17), n.y * 0.5 + 0.5) * ao;
    let fres = pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
    return vec4f(albedo * (diff * vec3f(1.25, 1.0, 0.8) + ambient), mix(refl, 1.0, fres));
}

fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let aspect = sw.resolution.x / sw.resolution.y;
    let ndc = vec2f((uv.x * 2.0 - 1.0) * aspect, 1.0 - uv.y * 2.0);

    // Orbiting camera.
    let ca = t * 0.25;
    let ro = vec3f(cos(ca) * 7.5, 2.6 + sin(t * 0.4) * 0.5, sin(ca) * 7.5);
    let fwd = normalize(vec3f(0.0, 0.9, 0.0) - ro);
    let right = normalize(cross(fwd, vec3f(0.0, 1.0, 0.0)));
    let up = cross(right, fwd);
    let rd = normalize(fwd * 1.9 + right * ndc.x + up * ndc.y);

    let sun = normalize(vec3f(cos(p.sun_angle), 0.35, sin(p.sun_angle)));

    var col = sky(rd, sun);
    let hit = march(ro, rd, t, p.bounce);
    if (hit.y >= 0.0) {
        let s = shade(ro, rd, hit, t, p, sun);
        var c = s.rgb;
        // One reflection bounce.
        let pos = ro + rd * hit.x;
        let n = normal_at(pos, t, p.bounce);
        let r = reflect(rd, n);
        let h2 = march(pos + n * 0.02, r, t, p.bounce);
        var rc = sky(r, sun);
        if (h2.y >= 0.0) { rc = shade(pos, r, h2, t, p, sun).rgb; }
        c = mix(c, rc, s.a);
        let fog = 1.0 - exp(-p.fog * hit.x * hit.x);
        col = mix(c, sky(rd, sun), fog);
    }

    // Vignette.
    let v = uv * (1.0 - uv);
    col *= pow(v.x * v.y * 18.0, 0.18);
    return vec4f(col, 1.0);
}

// The studio, shared by the film and the close-ups: its light (an HDR panorama), its floor, and
// the camera's look (lens glare, a filmic curve, falloff to the corners, grain).
import { bloom, image, sheet, tonemap, wgsl, type Object3D } from "scenewright/std";

/**
 * The studio as a high-dynamic-range panorama (equirectangular, +Z in the middle), lit as car
 * launches are shot: one big overhead softbox (a broad, graded reflection that wraps every top
 * surface) edged by two hard strips (the crisp lines along the bodywork), red rim strips high at
 * the sides, a dim fill in front, a dark maroon room.
 */
export function studio() {
  return image(wgsl`
fn rect(p: vec2f, c: vec2f, h: vec2f, soft: f32) -> f32 {
    let d = abs(p - c) - h;
    return 1.0 - smoothstep(-soft, soft, max(d.x, d.y));
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn image(uv: vec2f) -> vec4f {
    let lon = (uv.x - 0.5) * 6.2831853;
    let lat = uv.y * 3.14159265;
    let d = vec3f(sin(lon) * sin(lat), cos(lat), cos(lon) * sin(lat));
    // The room, a box 12 m wide, 16 m long, 4.5 m high around the car (eye at 1 m). Below about
    // 2.4 m its walls are a plain dark maroon (what the cameras see behind the car); above that,
    // and on the ceiling, is the studio's gear, seen only in reflections.
    let eye = vec3f(0.0, 1.0, 0.0);
    var t = 1e9;
    if (d.y > 1e-4) { t = min(t, (4.5 - eye.y) / d.y); }
    if (abs(d.x) > 1e-4) { t = min(t, 6.0 / abs(d.x)); }
    if (abs(d.z) > 1e-4) { t = min(t, 8.0 / abs(d.z)); }
    let p = eye + d * t;
    var c = vec3f(0.05, 0.004, 0.006) * (0.25 + 0.75 * smoothstep(0.6, -0.1, d.y));
    if (p.y > 4.49) {
        // The ceiling: dark panels in a grid of lit truss beams, small spot fixtures between them.
        c = vec3f(0.012, 0.011, 0.012) * (0.8 + 0.4 * hash(floor(p.xz / 1.2)));
        let g = abs(fract(p.xz / 1.2 + 0.5) - 0.5) * 1.2;
        c = mix(c, vec3f(0.07, 0.068, 0.066), 1.0 - smoothstep(0.03, 0.045, min(g.x, g.y)));
        let cell = floor(p.xz / 2.4);
        let spot = length(fract(p.xz / 2.4) - 0.5) * 2.4;
        c += vec3f(1.0, 0.9, 0.78) * 40.0 * (1.0 - smoothstep(0.05, 0.07, spot)) * step(0.55, hash(cell + 3.0));
    } else if (p.y > 2.4) {
        // High on the walls: dark acoustic panels with seams, a gallery rail, an exit sign's glow.
        c = vec3f(0.02, 0.006, 0.007);
        let along = select(p.z, p.x, abs(p.z) > 7.99);
        c *= 1.0 - 0.5 * (1.0 - smoothstep(0.01, 0.02, abs(fract(along / 1.6) - 0.5) * 1.6 - 0.78));
        c = mix(c, vec3f(0.08, 0.075, 0.07), 1.0 - smoothstep(0.03, 0.05, abs(p.y - 3.3)));
    }
    // The key: a 3 m by 7 m softbox hung at 4 m, its diffuser brightest along the middle, edged by
    // two hard strips with a dark gap between.
    if (d.y > 0.05) {
        let q = eye + d * ((4.0 - eye.y) / d.y);
        let face = rect(q.xz, vec2f(0.0, 0.0), vec2f(1.45, 3.5), 0.12);
        // (Its fabric shows faint seams where the diffuser panels join.)
        let seam = 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.02, abs(fract(q.z / 1.75 + 0.5) - 0.5) * 1.75));
        c = mix(c, vec3f(1.0, 0.98, 0.96) * 3.4 * seam * (0.55 + 0.45 * (1.0 - smoothstep(0.0, 1.5, abs(q.x)))), face);
        let frame = rect(q.xz, vec2f(1.58, 0.0), vec2f(0.07, 3.6), 0.02) + rect(q.xz, vec2f(-1.58, 0.0), vec2f(0.07, 3.6), 0.02);
        c = mix(c, vec3f(0.004), clamp(frame, 0.0, 1.0));
        c += vec3f(1.0, 0.97, 0.94) * 22.0 * (rect(q.xz, vec2f(1.72, 0.0), vec2f(0.06, 3.5), 0.015) + rect(q.xz, vec2f(-1.72, 0.0), vec2f(0.06, 3.5), 0.015));
    }
    // Red rim strips standing at the sides, high (seen only in the paint, out of frame).
    if (abs(d.x) > 0.05) {
        let q = eye + d * (5.0 / abs(d.x));
        c += vec3f(1.0, 0.06, 0.05) * 10.0 * rect(q.zy, vec2f(-0.5, 3.0), vec2f(2.6, 0.14), 0.05);
    }
    // A soft fill panel in front, 7 m away, and a dim red one behind.
    if (d.z > 0.05) {
        let q = d * (7.0 / d.z);
        c += vec3f(0.9, 0.88, 0.9) * 1.2 * rect(q.xy, vec2f(0.0, 1.6), vec2f(2.4, 1.0), 0.6);
    }
    if (d.z < -0.05) {
        let q = d * (7.0 / -d.z);
        c += vec3f(1.0, 0.2, 0.18) * 0.12 * rect(q.xy, vec2f(0.0, 1.4), vec2f(3.0, 0.8), 0.8);
    }
    return vec4f(c, 1.0);
}`, { id: "studio-light", size: [2048, 1024] });
}

/**
 * The floor: deep red-black lacquer, glossy enough to hold the car's reflection and the softbox's
 * streaks. For the top-down shot (before `topUntil` seconds) it is swapped for a matte sweep, as a
 * photographer would: from straight above, lacquer mirrors the softbox into a grey sheet.
 */
export function floor(topUntil: number): Object3D {
  return sheet({
    id: "floor", size: [80, 80], lint: false, castShadow: false,
    shader: wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    s.color = vec3f(0.012, 0.0016, 0.0022);
    s.roughness = 0.26 + 0.04 * noise3(pt.world * 1.5);
    s.metallic = 0.0;
    if (pt.time < ${topUntil.toFixed(3)}) {
        s.color = vec3f(0.022, 0.0028, 0.004);
        s.roughness = 0.95;
        s.ior = 1.0;
    }
    return s;
}`,
  });
}

/** The camera's look over the scene light: glare around the brightest highlights, a filmic curve, falloff toward the corners, a touch of lens fringing, fine grain. */
export function look(light: Parameters<typeof bloom>[0], exposure = 1.1) {
  const toned = tonemap(bloom(light, { threshold: 1.4, radius: 40, strength: 0.18, id: "glare" }), { exposure, id: "toned" });
  return image(wgsl`
var src: texture_2d<f32>;
fn grain(px: vec2f, seed: f32) -> f32 {
    let q = px / 1.4;
    let i = floor(q);
    let f = q - i;
    let s = f * f * (3.0 - 2.0 * f);
    let n = mix(mix(hash21(i + seed), hash21(i + vec2f(1.0, 0.0) + seed), s.x),
                mix(hash21(i + vec2f(0.0, 1.0) + seed), hash21(i + vec2f(1.0, 1.0) + seed), s.x), s.y);
    return n * 2.0 - 1.0;
}
fn image(uv: vec2f) -> vec4f {
    // Lateral fringing: red and blue land a hair apart toward the edges, as through real glass.
    let o = (uv - vec2f(0.5)) * 0.0012;
    var c = vec3f(sample(src, uv + o).r, sample(src, uv).g, sample(src, uv - o).b);
    let l = luma(c);
    // A slightly lifted black (no camera sensor reaches pure black) and gentle contrast.
    c = c * 0.985 + vec3f(0.006, 0.004, 0.004);
    c *= mix(1.0, 0.72, smoothstep(0.3, 0.85, distance(uv, vec2f(0.5, 0.5))));
    let px = uv * sw.resolution;
    let seed = f32(sw.frame % 997u) * 13.7;
    let n = grain(px, seed) * 0.8 + grain(px * 0.5, seed + 3.1) * 0.5;
    let amount = 0.006 * sqrt(clamp(l * (1.0 - l) * 4.0, 0.0, 1.0)) + 0.002;
    c = max(c + vec3f(n * amount), vec3f(0.0));
    return vec4f(c, 1.0);
}`, { id: "graded", bind: { src: toned } });
}

import {
  add, bloom, cone, cylinder, fade, image, key, over, place, column, rgb, shadow, sheet, sphere, stage, text, tonemap,
  torus, vector, video, wgsl, orbit,
} from "scenewright/std";

// ---- shared wave field (used by the sea's displace, the buoy's displace and the lanterns' scatter) ----
// Height of the water at world (x, z) and time t. Five travelling waves in different directions.
const WAVES = /* wgsl */ `
fn wave_h(p: vec2f, t: f32) -> f32 {
    var h = 0.0;
    h += 0.34 * sin(dot(p, vec2f(0.22, 0.12)) * 1.0 + t * 0.95);
    h += 0.20 * sin(dot(p, vec2f(-0.35, 0.28)) * 1.0 + t * 1.30 + 1.7);
    h += 0.12 * sin(dot(p, vec2f(0.60, -0.45)) * 1.0 + t * 1.75 + 4.1);
    h += 0.07 * sin(dot(p, vec2f(0.15, 1.05)) * 1.0 + t * 2.30 + 2.2);
    h += 0.04 * sin(dot(p, vec2f(-1.10, 0.55)) * 1.0 + t * 2.90 + 0.4);
    return h;
}
fn wave_grad(p: vec2f, t: f32) -> vec2f {
    let e = 0.05;
    let dx = wave_h(p + vec2f(e, 0.0), t) - wave_h(p - vec2f(e, 0.0), t);
    let dz = wave_h(p + vec2f(0.0, e), t) - wave_h(p - vec2f(0.0, e), t);
    return vec2f(dx, dz) / (2.0 * e);
}
`;

// ---- the sea ----
const SEA_Z = -40; // sheet center in z
const sea = sheet({
  id: "sea", size: [140, 140], cells: 320, on: [0, SEA_Z], lint: false, castShadow: false,
  color: "#0a3a52", material: "glossy",
  shader: wgsl`
${WAVES}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f {
    let w = local.xz + vec2f(0.0, ${SEA_Z}.0);
    return vec3f(local.x, wave_h(w, t), local.z);
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let t = pt.time;
    let g = wave_grad(pt.world.xz, t);
    // fine ripples on top of the big swell, for the glints
    let rip = vec2f(noise2(pt.world.xz * 3.1 + vec2f(t * 0.6, 0.0)) - 0.5, noise2(pt.world.xz * 3.1 + vec2f(5.2, t * 0.5)) - 0.5) * 0.35;
    s.normal = normalize(vec3f(-g.x - rip.x, 1.0, -g.y - rip.y));
    let h = pt.world.y;
    let hn = clamp(h * 0.9 + 0.5, 0.0, 1.0);
    let deep = srgb_to_linear(vec3f(0.02, 0.07, 0.16));
    let shallow = srgb_to_linear(vec3f(0.10, 0.42, 0.50));
    var c = mix(deep, shallow, smoothstep(0.15, 0.95, hn));
    // foam: only the highest crests, broken up by noise
    let n = noise2(pt.world.xz * 1.7 + vec2f(t * 0.4, -t * 0.3));
    let foam = smoothstep(0.93, 1.02, hn + (n - 0.5) * 0.3);
    c = mix(c, vec3f(0.85, 0.9, 0.95), foam);
    s.color = c;
    s.emissive = vec3f(0.03, 0.05, 0.09) * (0.5 + hn) + vec3f(0.10, 0.05, 0.03) * foam;
    s.roughness = mix(0.07, 0.8, foam);
    s.metallic = 0.0;
    // distance haze toward the horizon colour, then fade out at the sheet's edge
    let d = length(pt.world.xz - vec2f(0.0, 10.0));
    let haze = vec3f(0.16, 0.07, 0.07);
    s.color = mix(s.color, haze * 0.5, smoothstep(30.0, 95.0, d));
    s.opacity = 1.0 - smoothstep(75.0, 100.0, d);
    return s;
}`,
});

// ---- the buoy ----
const BX = 1.4, BZ = -1.2;
// Motion shared by every part: heave with the water at (BX,BZ), tilt with its slope.
const BUOY = /* wgsl */ `
${WAVES}
fn buoy_up(t: f32) -> vec3f {
    let g = wave_grad(vec2f(${BX}, ${BZ}), t);
    return normalize(vec3f(-g.x * 1.2, 1.0, -g.y * 1.2));
}
fn buoy_rot(p: vec3f, t: f32) -> vec3f {
    // rotate p so that +Y maps to buoy_up (Rodrigues)
    let u = buoy_up(t);
    let a = vec3f(0.0, 1.0, 0.0);
    let ax = cross(a, u);
    let s = length(ax);
    if (s < 0.0001) { return p; }
    let k = ax / s;
    let c = dot(a, u);
    return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c);
}
fn buoy_move(local: vec3f, cy: f32, t: f32) -> vec3f {
    let p = local + vec3f(0.0, cy, 0.0);
    let h = wave_h(vec2f(${BX}, ${BZ}), t) - 0.18;
    return buoy_rot(p, t) + vec3f(0.0, h - cy, 0.0);
}
`;
function buoyShader(cy: number, extra = "") {
  return wgsl`
${BUOY}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f { return buoy_move(local, ${cy}, t); }
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    s.normal = buoy_rot(pt.normal, pt.time);
    ${extra}
    return s;
}`;
}
const hull = cylinder({ id: "buoy-hull", radius: 0.6, height: 0.8, position: [BX, 0.4, BZ], color: "#d8341f", material: "glossy", lint: false, shader: buoyShader(0.4, "s.emissive = base.color * 0.35;") });
const band = torus({ id: "buoy-band", radius: 0.62, tube: 0.1, position: [BX, 0.9, BZ], color: "#f2efe6", material: "matte", lint: false, shader: buoyShader(0.9, "s.emissive = base.color * 0.35;") });
const mast = cone({ id: "buoy-mast", radius: 0.42, height: 1.3, position: [BX, 1.6, BZ], color: "#e8e3d6", material: "plastic", lint: false, shader: buoyShader(1.6, "s.emissive = base.color * 0.35;") });
const lamp = sphere({
  id: "buoy-lamp", radius: 0.25, position: [BX, 2.35, BZ], color: "#ffcf8a", material: "glossy", lint: false,
  emissive: [6, 3.2, 1.1], shader: buoyShader(2.35),
});

// ---- 360 lanterns: one object, many instances ----
const rows: { pos: [number, number, number]; scale: number; yaw: number; tint: [number, number, number] }[] = [];
for (let i = 0; i < 360; i++) {
  const x = (Math.random() - 0.5) * 30;
  const z = 2 - Math.pow(Math.random(), 0.8) * 40;
  const warm = Math.random();
  rows.push({
    pos: [x, 0, z], scale: 0.7 + Math.random() * 0.8, yaw: Math.random() * 360,
    tint: [1.0, 0.45 + 0.4 * warm, 0.12 + 0.5 * Math.random() * warm],
  });
}
const lanterns = cylinder({
  id: "lantern", radius: 0.13, height: 0.22, color: "#ffffff", material: "matte", lint: false, castShadow: false,
  instances: rows,
  shader: wgsl`
${WAVES}
fn scatter(pos: vec3f, t: f32) -> vec3f {
    let drift = vec2f(0.28, 0.10) * t * (0.7 + hash21(pos.xz));
    let p = pos.xz + drift;
    return vec3f(p.x, wave_h(p, t) - 0.04, p.y);
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let flick = 0.85 + 0.15 * sin(pt.time * 7.0 + pt.world.x * 3.7 + pt.world.z * 5.1);
    let top = smoothstep(-0.1, 0.2, pt.local.y);
    s.emissive = base.color * (1.1 + 1.3 * top) * flick;
    return s;
}`,
});

// ---- camera ----
const FOV = 45, EL = 8;
const camera = orbit({
  target: [0, 0.6, -4], azimuth: key([0, -10], [10, 6, "inOutSine"]), elevation: EL,
  distance: key([0, 17], [10, 11, "inOutSine"]), fov: FOV,
});

// ---- sky backdrop (image kernel) ----
const horizonY = 0.5 - (Math.tan((EL * Math.PI) / 180) / Math.tan((FOV * Math.PI) / 360)) * 0.5;
const SUN_EL = 3.5;
const sunY = 0.5 - (Math.tan(((EL + SUN_EL) * Math.PI) / 180) / Math.tan((FOV * Math.PI) / 360)) * 0.5;
const tanH = Math.tan((FOV * Math.PI) / 360) * (16 / 9);
// sun straight ahead (azimuth 180 world); screen x shifts as the camera orbits
const SUN_AZ = 208;
const sunX = (az: number) => 0.5 + Math.tan(((az + 180 - SUN_AZ) * Math.PI) / 180) / tanH * 0.5;

const sky = image(
  wgsl`
struct Params { horizon: f32, sun: vec2f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let aspect = 16.0 / 9.0;
    let h = clamp((p.horizon - uv.y) / p.horizon, 0.0, 1.0);   // 0 at the horizon, 1 at the top
    let zen = srgb_to_linear(vec3f(0.03, 0.04, 0.16));
    let mid = srgb_to_linear(vec3f(0.30, 0.13, 0.36));
    let low = srgb_to_linear(vec3f(0.95, 0.42, 0.28));
    var c = mix(low, mid, smoothstep(0.0, 0.35, h));
    c = mix(c, zen, smoothstep(0.25, 0.95, h));
    // sun glow and disc
    let d = (uv - p.sun) * vec2f(aspect, 1.0);
    let r = length(d);
    c += vec3f(1.0, 0.45, 0.18) * 0.9 * exp(-r * 4.5);
    c += vec3f(1.0, 0.7, 0.4) * 3.0 * exp(-r * 18.0);
    c += vec3f(1.0, 0.85, 0.6) * 14.0 * smoothstep(0.035, 0.028, r);
    // clouds: stretched fbm bands, lit from below by the sun
    let cp = vec2f(uv.x * 5.0 + t * 0.02, uv.y * 16.0);
    let cl = smoothstep(0.52, 0.78, fbm2(cp, 5)) * smoothstep(0.02, 0.1, h) * smoothstep(0.7, 0.25, h);
    let lit = mix(srgb_to_linear(vec3f(0.35, 0.15, 0.3)), vec3f(1.6, 0.6, 0.3), exp(-r * 2.5));
    c = mix(c, lit, cl * 0.8);
    // stars in the upper sky
    let cell = floor(uv * vec2f(aspect, 1.0) * 220.0);
    let hv = hash21(cell);
    let tw = 0.6 + 0.4 * sin(t * 3.0 + hv * 40.0);
    let star = step(0.9965, hv) * tw * smoothstep(0.45, 0.85, h) * (1.0 - cl);
    c += vec3f(0.9, 0.95, 1.0) * star * 1.5;
    // below the horizon: dark haze colour so the sea's edge blends
    if (uv.y > p.horizon) { c = vec3f(0.08, 0.035, 0.035); }
    return vec4f(c, 1.0);
}`,
  { id: "sky", params: { horizon: horizonY, sun: key([0, [sunX(-10), sunY]], [10, [sunX(6), sunY]]) } },
);

// ---- assemble ----
export default video({ size: [1920, 1080], fps: 30, duration: 10 }, () => {
  const shot = stage([sea, hull, band, mast, lamp, lanterns], {
    id: "shot", camera, lighting: "night", ground: false, shadows: false,
    sun: { azimuth: SUN_AZ, elevation: SUN_EL, intensity: 1.0, color: "#ff9a5a" },
  });
  const lit = over(sky, shot, { id: "scene" });
  const glow = bloom(lit, { threshold: 1.2, radius: 40, strength: 0.7, id: "glow" });
  const graded = tonemap(glow, { exposure: 1.1, id: "graded" });
  const titles = vector([
    place(column([
      text("Lantern Festival", { size: 110, weight: 300, letterSpacing: 8, color: "#ffe7c4", font: "Georgia",
        opacity: key([0, 0], [1.5, 0], [3.2, 1, "inOutSine"], [8.3, 1], [9.5, 0.0]) }),
      text("at sea, at dusk", { size: 40, weight: 300, letterSpacing: 6, color: "#ffd2a0",
        opacity: key([0, 0], [2.2, 0], [3.8, 1, "inOutSine"], [8.3, 1], [9.5, 0.0]) }),
    ], { gap: 16, align: "center" }), "center", { in: { x: 700, y: 60, width: 1200, height: 260 } }),
  ], { id: "titles" });
  return over(graded, shadow(titles), { id: "final" });
});

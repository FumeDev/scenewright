import { bloom, cylinder, cone, sphere, torus, group3d, image, key, orbit, over, sheet, stage, text, vector, video, wgsl, place, shadow, fadeIn } from "scenewright/std";

const WAVES = `
fn wave_h(p: vec2f, t: f32) -> f32 {
    return 0.22 * sin(dot(p, vec2f(0.55, 0.20)) * 1.0 + t * 1.10)
         + 0.14 * sin(dot(p, vec2f(-0.30, 0.70)) * 1.3 + t * 1.45)
         + 0.08 * sin(dot(p, vec2f(0.90, -0.45)) * 1.7 + t * 1.90)
         + 0.03 * sin(dot(p, vec2f(0.20, 1.10)) * 2.2 + t * 2.60)
         + 0.015 * sin(dot(p, vec2f(-1.10, 0.35)) * 2.9 + t * 3.10);
}
fn wave_g(p: vec2f, t: f32) -> vec2f {
    var g = vec2f(0.0);
    g += vec2f(0.55, 0.20) * (0.22 * 1.0 * cos(dot(p, vec2f(0.55, 0.20)) * 1.0 + t * 1.10));
    g += vec2f(-0.30, 0.70) * (0.14 * 1.3 * cos(dot(p, vec2f(-0.30, 0.70)) * 1.3 + t * 1.45));
    g += vec2f(0.90, -0.45) * (0.08 * 1.7 * cos(dot(p, vec2f(0.90, -0.45)) * 1.7 + t * 1.90));
    g += vec2f(0.20, 1.10) * (0.03 * 2.2 * cos(dot(p, vec2f(0.20, 1.10)) * 2.2 + t * 2.60));
    g += vec2f(-1.10, 0.35) * (0.015 * 2.9 * cos(dot(p, vec2f(-1.10, 0.35)) * 2.9 + t * 3.10));
    return g;
}`;

const SUN_AZ = 160; // degrees, sun comes from here (0 = +Z, behind camera at start)

export default video({ size: [1920, 1080], fps: 30, duration: 10 }, () => {
  const sea = sheet({
    id: "sea", size: [160, 160], cells: 300, castShadow: false, lint: false, color: "#0a2a44",
    shader: wgsl`${WAVES}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f {
    return vec3f(local.x, wave_h(local.xz + object_origin.xz, t), local.z);
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world.xz;
    let g = wave_g(p, pt.time);
    let n = normalize(vec3f(-g.x, 1.0, -g.y));
    s.normal = n;
    let h = wave_h(p, pt.time);
    let hh = clamp(h * 2.2 + 0.5, 0.0, 1.0);
    let deep = vec3f(0.004, 0.02, 0.05);
    let shallow = vec3f(0.01, 0.12, 0.17);
    var col = mix(deep, shallow, hh);
    let fres = pow(1.0 - clamp(dot(n, pt.view), 0.0, 1.0), 4.0);
    col += vec3f(0.35, 0.18, 0.2) * fres * 0.6;
    let foam = smoothstep(0.30, 0.46, h + 0.04 * noise2(p * 3.0 + pt.time * 0.5));
    col = mix(col, vec3f(0.85, 0.8, 0.75), foam);
    s.color = col;
    s.roughness = mix(0.12, 0.7, foam);
    s.metallic = 0.0;
    return s;
}`,
  });

  // Buoy: stripe of 4 shapes, one group riding the water.
  const base = torus({ radius: 0.55, tube: 0.18, color: "#d8d8d0", material: "matte", rotate: [90, 0, 0] });
  const hull = cylinder({ radius: 0.42, height: 0.7, color: "#d83a2a", material: "glossy" });
  const mast = cylinder({ radius: 0.05, height: 1.1, color: "#999999", material: "metal" });
  const lamp = sphere({ radius: 0.16, color: "#ffcc66", emissive: [10, 6, 2] });
  const buoy = group3d([
    hull,
    { ...base, position: [hull.position[0], hull.position[1] + 0.1, hull.position[2]] } as any,
    { ...mast, position: [hull.position[0], hull.position[1] + 0.9, hull.position[2]] } as any,
    { ...lamp, position: [hull.position[0], hull.position[1] + 1.55, hull.position[2]] } as any,
  ], {
    id: "buoy", on: [2.5, -2], lint: false,
    shader: wgsl`${WAVES}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f {
    let c = object_origin.xz;
    let g = wave_g(c, t) * 0.7;
    let n = normalize(vec3f(-g.x, 1.0, -g.y));
    let ax = vec3f(n.z, 0.0, -n.x);
    var p = local + cross(ax, local) + 0.5 * cross(ax, cross(ax, local));
    p.y += wave_h(c, t) - 0.1;
    return p;
}`,
  });

  // Lanterns
  const rows = [];
  for (let i = 0; i < 420; i++) {
    const x = (Math.random() - 0.5) * 44;
    const z = -34 + Math.random() * 40;
    if (Math.hypot(x - 2.5, z + 2) < 1.6) continue;
    const warm = Math.random();
    rows.push({
      pos: [x, 0, z] as [number, number, number],
      scale: 0.6 + Math.random() * 0.8,
      yaw: Math.random() * 360,
      tint: [0.8 + warm * 0.5, 0.55 + Math.random() * 0.45, 0.35 + (1 - warm) * 0.5] as [number, number, number],
    });
  }
  const lanterns = cylinder({
    id: "lanterns", radius: 0.11, height: 0.2, color: "#ffb25a", emissive: [1.8, 0.8, 0.22], material: "matte",
    lint: false, castShadow: false, instances: rows,
    shader: wgsl`${WAVES}
fn scatter(pos: vec3f, t: f32) -> vec3f {
    let p = pos.xz + object_origin.xz;
    return vec3f(pos.x, pos.y + wave_h(p, t) - 0.02, pos.z);
}`,
  });

  const shot = stage([sea, buoy, lanterns], {
    id: "shot", lighting: "sunset", glow: { threshold: 1.0, radius: 14, strength: 0.6 },
    sun: { azimuth: SUN_AZ, elevation: 5, intensity: 1.8, color: "#ffa060" },
    ambient: { sky: "#3a3a70", ground: "#201020", intensity: 1.2 }, ground: false, exposure: 1.0,
    camera: orbit({
      target: [0, 0.4, -3], distance: key([0, 24], [10, 14, "inOutSine"]),
      azimuth: key([0, -12], [10, 14]), elevation: key([0, 8.5], [10, 5.5]), fov: 35,
    }),
  });

  // Sky: horizon height and sun position follow camera numbers (hand-matched to the keyframes above)
  const sky = image(wgsl`
struct Params { az: f32, el: f32, sunaz: f32, sunel: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let aspect = sw.resolution.x / sw.resolution.y;
    let th = tan(radians(35.0) * 0.5);
    let ndc = vec2f((uv.x - 0.5) * 2.0 * aspect * th, (0.5 - uv.y) * 2.0 * th);
    // view ray in camera space; camera pitched down by el
    let e = radians(p.el);
    let fwd = vec3f(0.0, -sin(e), -cos(e));
    let up = vec3f(0.0, cos(e), -sin(e));
    let right = vec3f(1.0, 0.0, 0.0);
    let d = normalize(fwd + right * ndc.x + up * ndc.y);
    let a = radians(p.az);
    // rotate about Y by azimuth
    let dw = vec3f(d.x * cos(a) + d.z * sin(a), d.y, -d.x * sin(a) + d.z * cos(a));
    let h = clamp(dw.y, 0.0, 1.0);
    let top = vec3f(0.01, 0.015, 0.06);
    let mid = vec3f(0.18, 0.06, 0.16);
    let low = vec3f(1.0, 0.38, 0.1);
    var col = mix(low, mid, smoothstep(0.0, 0.18, h));
    col = mix(col, top, smoothstep(0.12, 0.7, h));
    let sa = radians(p.sunaz); let se = radians(p.sunel);
    let sd = vec3f(-sin(sa) * cos(se), sin(se), -cos(sa) * cos(se));
    let sdot = dot(dw, sd);
    col += vec3f(1.0, 0.55, 0.2) * pow(max(sdot, 0.0), 40.0) * 1.5;
    col += vec3f(1.0, 0.85, 0.6) * smoothstep(0.9993, 0.9996, sdot) * 6.0;
    // stars
    let sp = floor(dw.xz / max(dw.y + 0.2, 0.2) * 70.0);
    let hv = hash21(sp);
    let star = step(0.985, hv) * smoothstep(0.25, 0.6, h) * (0.6 + 0.4 * sin(t * 3.0 + hv * 60.0));
    col += vec3f(star) * 0.8;
    // clouds
    let cl = fbm2(dw.xz / max(dw.y + 0.15, 0.15) * 0.8 + vec2f(t * 0.02, 0.0), 4);
    col += vec3f(0.5, 0.18, 0.12) * smoothstep(0.5, 0.8, cl) * smoothstep(0.02, 0.25, h) * (1.0 - smoothstep(0.3, 0.6, h));
    // below the horizon: fill dark so the sea always has a backdrop
    if (dw.y < 0.0) { col = vec3f(0.35, 0.13, 0.12); }
    return vec4f(col, 1.0);
}`, {
    id: "sky",
    params: {
      az: key([0, -12], [10, 14]), el: key([0, 8.5], [10, 5.5]),
      sunaz: SUN_AZ, sunel: 5,
    },
  });

  const lit = bloom(over(sky, shot), { threshold: 1.5, radius: 20, strength: 0.3 });
  const title = vector([place(text("Lantern Festival at Sea", { size: 84, weight: 700, color: "#fff4e0", ...fadeIn(1.0) }), "top", { margin: 90 })], { id: "title" });
  return over(lit, shadow(title), { id: "final" });
});

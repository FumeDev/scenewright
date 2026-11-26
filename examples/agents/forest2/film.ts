import { cone, cylinder, fadeIn, image, key, lightFor, orbit, over, place, rgb, shadow, sphere, stage, text, vector, video, wgsl, tonemap } from "scenewright/std";

const SKY = wgsl`
struct Params { sunuv: vec2f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let h = clamp(1.0 - uv.y, 0.0, 1.0);
    let low = vec3f(1.0, 0.62, 0.36);
    let mid = vec3f(0.62, 0.7, 0.82);
    let top = vec3f(0.16, 0.28, 0.52);
    var c = mix(low, mid, smoothstep(0.35, 0.62, h));
    c = mix(c, top, smoothstep(0.62, 1.0, h));
    let d = length((uv - p.sunuv) * vec2f(1.0, 0.56));
    c += vec3f(1.0, 0.7, 0.35) * (3.0 * exp(-d * 9.0) + 40.0 * exp(-d * 60.0));
    let cl = fbm2(vec2f(uv.x * 4.0 + t * 0.01, uv.y * 9.0), 4);
    c *= 0.88 + 0.25 * cl * smoothstep(0.4, 0.8, h);
    return vec4f(c, 1.0);
}`;

const FOG = wgsl`
fn fog_density(p: vec3f, t: f32) -> f32 {
    let ground = exp(-max(p.y, 0.0) * 0.35);
    let patches = fbm2(p.xz * 0.18 + vec2f(t * 0.25, t * 0.08), 2);
    let wisps = noise2(vec2f(p.x * 0.4 + t * 0.2, p.z * 0.4 + p.y));
    return clamp(ground * (0.25 + 1.1 * patches) * (0.7 + 0.5 * wisps), 0.0, 1.0);
}`;

export default video({ size: [1920, 1080], fps: 24, duration: 5 }, () => {
  const sky = image(SKY, { id: "sky", params: { sunuv: [0.5, 0.17] } });
  const objs = [];
  // trees
  let n = 0;
  const seed = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i < 70; i++) {
    const x = (seed(i) - 0.5) * 34;
    const z = -2 - seed(i + 100) * 40;
    if (Math.abs(x) < 1.6 && z > -14) continue;
    if (Math.hypot(x - 1.6, z + 6.5) < 1.0) continue;
    const r = 0.18 + seed(i + 200) * 0.35;
    const h = 11 + seed(i + 300) * 8;
    objs.push(cylinder({ id: `tree${n++}`, radius: r, height: h, color: seed(i + 400) > 0.5 ? "#4a3a2c" : "#3b3026", material: "matte", on: [x, z], castShadow: true, lint: false }));
  }
  // a few canopy cones
  for (let i = 0; i < 0; i++) {
    const x = (seed(i + 500) - 0.5) * 30, z = -14 - seed(i + 600) * 26;
    objs.push(cone({ id: `pine${i}`, radius: 1.6, height: 7, color: "#1d3a26", material: "matte", position: [x, 11, z], lint: false }));
  }
  // rocks and logs in front
  objs.push(sphere({ id: "rock1", radius: 0.5, scale: [1.2, 0.7, 1], color: "#6b6a66", material: "matte", lint: false, on: [-1.5, -0.5] }));
  objs.push(sphere({ id: "rock2", radius: 0.35, scale: [1, 0.7, 1.3], color: "#585752", material: "matte", lint: false, on: [1.6, -1.8] }));
  objs.push(sphere({ id: "rock3", radius: 0.6, scale: [1.3, 0.6, 1], color: "#74726c", material: "matte", lint: false, on: [-2.0, -3.2] }));
  objs.push(cylinder({ id: "log", radius: 0.28, height: 3.2, color: "#5a4533", material: "matte", position: [2.3, 0.28, -3.5], rotate: [90, 25, 0], lint: false }));
  // lantern + fireflies
  const lantern = sphere({ id: "lantern", radius: 0.1, position: [1.4, 1.2, -6.5], emissive: lightFor("#ffb867", { radius: 0.1, distance: 1.2, level: 1.2 }), lint: false });
  objs.push(lantern);
  for (let i = 0; i < 5; i++) {
    objs.push(sphere({ id: `fly${i}`, radius: 0.025, position: [1.4 + (seed(i + 700) - 0.5) * 1.6, 1.0 + seed(i + 800) * 1.0, -6.5 + (seed(i + 900) - 0.5) * 1.6],
      emissive: lightFor("#d8ff9a", { radius: 0.025, distance: 0.8, level: 0.6 }), lint: false }));
  }

  const shot = stage(objs, {
    id: "shot", render: "pathtrace", samples: 12, resolution: 0.4, bounces: 2, shutter: 0.2, glow: false, clamp: 2, denoise: { strength: 2 },
    lighting: "soft",
    sun: { azimuth: 180, elevation: 11, intensity: 6, color: "#ffc58a", size: 1.2 },
    ambient: { sky: "#8fa6c8", ground: "#2a3320", intensity: 0.5 },
    ground: { color: "#2e3a22", roughness: 1, material: "matte" },
    fog: { density: 0.08, anisotropy: 0.75, radius: 16, center: [0, 3, -9], color: [1.0, 0.95, 0.88], shader: FOG },
    camera: orbit({ target: key([0, [0, 1.1, -4]], [5, [0, 1.1, -8]]), distance: 6, azimuth: 0, elevation: 0, fov: 40 }),
  });
  const titles = vector([place(text("Morning in the Mist", { size: 110, weight: 300, color: "#fff4e6", letterSpacing: 4, ...fadeIn(1.2) }), "bottom")], { id: "titles" });
  return over(over(sky, shot), shadow(titles), { id: "final" });
});

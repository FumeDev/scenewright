// "Aurora title card" — 1920x1080, 30 fps, 6 s.
import { image, text, vector, video, wgsl, key, rgb } from "scenewright";
import { add, blur, bloom, over, tonemap, fadeIn } from "scenewright/std";

const SKY = wgsl`
struct Params { top: vec3f, bottom: vec3f }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = uv * sw.resolution;
    var col = mix(p.top, p.bottom, smoothstep(0.0, 1.0, uv.y));
    let cell = 60.0;
    let g = floor(px / cell);
    var stars = vec3f(0.0);
    for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
            let c = g + vec2f(f32(i), f32(j));
            let seed = hash21(c + vec2f(3.1, 7.7));
            if (seed < 0.5) { continue; }
            let pos = (c + hash22(c)) * cell;
            let d = length(px - pos);
            let tw = 0.65 + 0.35 * sin(t * (1.0 + 2.5 * fract(seed * 13.7)) + seed * 40.0);
            let mag = 0.25 + 0.9 * pow(fract(seed * 97.3), 3.0);
            stars += vec3f(1.0, 0.96, 0.9) * mag * tw * exp(-d * d / 4.0);
        }
    }
    return vec4f(col + stars, 1.0);
}`;

const AURORA = wgsl`
struct Params { green: vec3f, teal: vec3f, violet: vec3f, gain: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let px = uv * sw.resolution;
    var col = vec3f(0.0);
    for (var i = 0; i < 3; i++) {
        let fi = f32(i);
        let cx = sw.resolution.x * (0.22 + 0.28 * fi) + 90.0 * sin(t * 0.05 + fi * 1.7);
        let wobble = 140.0 * sin(px.y * 0.003 + t * 0.35 + fi * 2.1)
                   + 80.0 * (noise2(vec2f(px.y * 0.002, t * 0.12 + fi * 5.0)) - 0.5);
        let dx = (px.x - cx - wobble) / (170.0 + 60.0 * fi);
        let band = exp(-dx * dx);
        let rays = 0.45 + 0.55 * sin(px.x * 0.06 + noise2(vec2f(px.y * 0.005, t * 0.2 + fi)) * 9.0 + sin(px.y * 0.012 - t * 0.8 + fi) * 2.0);
        let vfade = smoothstep(0.0, 0.12, uv.y) * (1.0 - smoothstep(0.30, 0.55, uv.y));
        let hue = noise2(vec2f(px.x * 0.004 + fi * 3.0, t * 0.05 + uv.y * 2.0));
        var c = mix(p.green, p.teal, smoothstep(0.3, 0.7, hue));
        c = mix(c, p.violet, smoothstep(0.4, 0.05, uv.y));
        col += c * band * rays * vfade * 2.2 * p.gain;
    }
    return vec4f(col, 1.0);
}`;

const RIDGE = wgsl`
fn image(uv: vec2f) -> vec4f {
    let px = uv * sw.resolution;
    let x = uv.x;
    let broad = fbm2(vec2f(x * 2.5 + 0.3, 1.7), 5);
    let jag = noise2(vec2f(x * 14.0, 4.2));
    let jag2 = noise2(vec2f(x * 38.0, 9.1));
    let rid = 1.0 - abs(2.0 * noise2(vec2f(x * 22.0, 2.6)) - 1.0);
    let top = sw.resolution.y * 0.80 - 300.0 * (broad - 0.42) - 90.0 * jag - 30.0 * jag2 - 50.0 * rid * rid;
    let edge = smoothstep(top - 1.0, top + 1.0, px.y);
    let rim = exp(-(px.y - top) * (px.y - top) / 6.0) * 0.06;
    let col = vec3f(0.006, 0.009, 0.016) + vec3f(0.05, 0.2, 0.16) * rim;
    return vec4f(col * edge, edge);
}`;

const FADE = wgsl`
struct Params { fade: f32 }
var src: texture_2d<f32>;
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    return sample(src, uv) * p.fade;
}`;

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const sky = image(SKY, {
    id: "sky",
    params: { top: rgb("#0a1e4a"), bottom: rgb("#010204") },
  });

  const aurora = image(AURORA, {
    id: "aurora",
    params: {
      green: rgb("#3dffb0"),
      teal: rgb("#22c7c0"),
      violet: rgb("#9b5cff"),
      gain: 1.0,
    },
  });

  const lit = add(sky, aurora, { id: "lit" });
  const glow = bloom(lit, { threshold: 0.8, radius: 28, strength: 0.5, id: "glow" });
  const graded = tonemap(glow, { exposure: 1.0, id: "graded" });

  const ridge = image(RIDGE, { id: "ridge" });
  const scene = over(graded, ridge, { id: "scene" });

  // Soft dark halo under the title so the text stays readable over the aurora.
  const shadowItems = [
    text("NORTHERN LIGHTS", { at: [960, 470], anchor: "center", size: 150, weight: 800,
      color: [0, 0, 0, 0.85], ...fadeIn(0.8) }),
    text("a film written as code", { at: [960, 600], anchor: "center", size: 44, weight: 500,
      color: [0, 0, 0, 0.85], ...fadeIn(1.4) }),
  ];
  const shadow = blur(vector(shadowItems, { id: "shadowText" }), { radius: 14, id: "shadowBlur" });

  const titles = vector(
    [
      text("NORTHERN LIGHTS", { at: [960, 470], anchor: "center", size: 150, weight: 800,
        color: "#ffffff", ...fadeIn(0.8) }),
      text("a film written as code", { at: [960, 600], anchor: "center", size: 44, weight: 500,
        color: "#d6ecff", ...fadeIn(1.4) }),
    ],
    { id: "titles" },
  );

  const withShadow = over(scene, shadow, { id: "withShadow" });
  const picture = over(withShadow, titles, { id: "picture" });

  return image(FADE, {
    id: "final",
    bind: { src: picture },
    params: { fade: key([0, 1], [5.2, 1], [6.0, 0, "inOutCubic"]) },
  });
});

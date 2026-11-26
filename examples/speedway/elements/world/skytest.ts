import { image, video, wgsl } from "scenewright/std";
import { sky } from "./sky.ts";
export default video({ size: [2048, 1024], fps: 30, duration: 1 }, () => {
  const s = sky({ id: "sky" });
  return image(wgsl`var src: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f { let c = sample(src, uv).rgb * 0.3; let m = c * (1.0 + c / 9.0) / (1.0 + c); return vec4f(m, 1.0); }`, { id: "view", bind: { src: s } });
});

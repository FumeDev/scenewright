// A film to open in the live viewport:   sw serve examples/live.ts
// Everything with an `id` can be selected there, moved or restyled (the changes go to
// live.overrides.json, never into this file), and the picture follows this file as you edit it.
import { card, cylinder, fadeUp, image, key, orbit, over, stage, text, vector, video, wgsl, rgb } from "scenewright/std";
import { banner } from "banner";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const sky = image(wgsl`
struct Params { top: vec3f, bottom: vec3f }
fn image(uv: vec2f, p: Params) -> vec4f { return vec4f(mix(p.top, p.bottom, smoothstep(0.0, 1.0, uv.y)), 1.0); }`,
    { id: "sky", params: { top: rgb("#7fb2e5"), bottom: rgb("#dcebf7") } });

  // A simulation: scrubbing back and forth in the viewport replays it from saved states.
  const flag = banner({ id: "flag", wind: key([0, 2], [1, 11, "outCubic"], [4.5, 11], [5.6, 3, "inOutCubic"]), color: "#1f6f8b" });
  const pole = cylinder({ id: "pole", radius: 0.035, height: 3.6, on: [-0.04, 0], material: "metal", color: "#b8bcc4" });
  const shot = stage([flag, pole], {
    id: "scene", lighting: "sunset", sun: { azimuth: -30, elevation: 38 },
    camera: orbit({ target: [1.4, 2.0, 0], distance: 8.5, azimuth: key([0, 10], [6, 26]), elevation: 6 }),
  });

  const title = text("Still editable", { id: "title", at: [120, 150], size: 110, weight: 800, color: "#14324a", ...fadeUp(0.2) });
  const tagline = text("drag me in the viewport", { id: "tagline", at: [124, 290], size: 44, weight: 500, color: "#2c5878", ...fadeUp(0.5) });
  const note = card(text("sw serve examples/live.ts", { size: 30, color: "#f2f6fa" }), { id: "note", at: [120, 940], color: "#14324a" });
  return over(over(sky, shot), vector([title, tagline, note], { id: "words" }));
});

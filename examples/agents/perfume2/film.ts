import {
  box, callout, cylinder, fadeIn, fadeUp, group3d, image, key, lathe, lightFor, onTopOf, orbit, over,
  place, sphere, stage, text, vector, video, wgsl,
} from "scenewright/std";

export default video({ size: [1920, 1080], fps: 24, duration: 4 }, () => {
  // 2D backdrop: a dim violet radial glow behind the stage
  const backdrop = image(wgsl`
fn image(uv: vec2f, t: f32) -> vec4f {
    let d = length((uv - vec2f(0.5, 0.42)) * vec2f(1.5, 1.0));
    let c = mix(vec3f(0.12, 0.05, 0.22), vec3f(0.005, 0.005, 0.012), smoothstep(0.0, 0.75, d));
    return vec4f(c, 1.0);
}`, { id: "backdrop" });

  // Bottle: glass body (lathe), metal collar, cap; welded into one object
  const glass = lathe({
    id: "glass",
    profile: [[0, 0], [0.042, 0], [0.046, 0.006], [0.046, 0.082], [0.034, 0.094], [0.02, 0.1], [0, 0.1]],
    color: "#e6dcff", material: "glass", ior: 1.5,
  });
  const collar = onTopOf(glass, cylinder({ id: "collar", radius: 0.024, height: 0.02, color: "#d4af5a", material: "metal" }));
  const cap = onTopOf(collar, cylinder({ id: "cap", radius: 0.018, height: 0.035, color: "#101014", material: "glossy" }));
  const bottle = group3d([glass, collar, cap], {
    id: "bottle",
    rotate: key([0, [0, 0, 0]], [4, [0, 70, 0], "linear"]),
  });

  // Two light-giving panels of different colors (no sun)
  const keyPanel = box({
    id: "keypanel", size: [0.5, 0.6, 0.01], position: [-0.42, 0.22, 0.25], rotate: [0, 120, 0], lint: false,
    emissive: lightFor("#ffb070", { area: 0.3, distance: 0.6, level: 0.4 }),
  });
  const rimPanel = box({
    id: "rimpanel", size: [0.5, 0.6, 0.01], position: [0.5, 0.25, -0.35], rotate: [0, -53, 0], lint: false,
    emissive: lightFor("#7a6cff", { area: 0.3, distance: 0.7, level: 0.35 }),
  });

  // Accent objects well behind the bottle, out of focus
  const acc1 = sphere({ id: "acc1", radius: 0.05, on: [-0.2, -0.45], color: "#ffb070", material: "glossy" });
  const acc2 = sphere({ id: "acc2", radius: 0.07, on: [0.3, -1.0], color: "#7a6cff", material: "glossy" });
  const acc3 = sphere({ id: "acc3", radius: 0.1, on: [-0.5, -0.75], color: "#f2f2f2", material: "matte" });

  const shot = stage([bottle, keyPanel, rimPanel, acc1, acc2, acc3], {
    id: "shot", render: "pathtrace", samples: 48, shutter: 0.5,
    lighting: "night", sun: { intensity: 0 }, ambient: { intensity: 0 },
    ground: { color: "#0d1016", material: "glossy" },
    camera: orbit({
      target: bottle, azimuth: key([0, 12], [4, 42, "inOutSine"]), elevation: 8,
      fill: 0.5, focus: bottle, blur: 0.08,
    }),
  });

  const title = text("NOCTURNE", { size: 150, weight: 800, letterSpacing: 20, color: "#f4efff", ...fadeUp(0.2) });
  const titles = vector([
    place(title, "top"),
    callout("Smoked amber and oud", { stage: shot, object: bottle, at: "right", to: [200, -60], ...fadeIn(1.2) }),
  ], { id: "titles" });

  return over(over(backdrop, shot), titles, { id: "final" });
});

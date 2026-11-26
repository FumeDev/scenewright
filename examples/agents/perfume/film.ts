import { box, callout, cylinder, fadeIn, fadeUp, group3d, image, key, onTopOf, orbit, over, place, rgb, solid, sphere, stage, text, vector, video, wgsl } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 24, duration: 4 }, () => {
  // Glass body, metal collar and cap, welded into one object that turns.
  const body   = box({ id: "body", size: [0.7, 1.0, 0.5], radius: 0.05, color: "#8f6f5c", material: "glass", roughness: 0.02 });
  const collar = onTopOf(body, cylinder({ id: "collar", radius: 0.22, height: 0.14, color: "#c8a96a", material: "metal" }));
  const cap    = onTopOf(collar, box({ id: "cap", size: [0.3, 0.32, 0.3], radius: 0.03, color: "#111111", material: "matte" }));
  const bottle = group3d([body, collar, cap], {
    id: "bottle",
    rotate: key([0, [0, 0, 0]], [4, [0, 360, 0]]),
  });

  // Floating accent objects far behind the bottle (out of focus).
  const blueBall  = sphere({ id: "blueBall", radius: 0.5, color: "#3d6bff", material: "glossy", position: [-2.4, 0.5, -3.6], lint: false });
  const amberBall = sphere({ id: "amberBall", radius: 0.35, color: "#ffb347", material: "glossy", position: [2.6, 0.35, -2.9], lint: false });
  const tealPost  = cylinder({ id: "tealPost", radius: 0.25, height: 1.4, color: "#2a7f6f", material: "matte", position: [0.4, 0.7, -5.0], lint: false });

  // Light-giving objects: a magenta softbox and a warm lamp.
  const softbox = box({ id: "softbox", size: [1.0, 1.4, 0.05], emissive: [3, 1, 4], position: [-2.3, 1.2, -0.7], rotate: [0, 70, 0], lint: false });
  const keyLight = box({ id: "keyLight", size: [0.9, 0.9, 0.05], emissive: [4, 3.2, 2.4], position: [-1.0, 1.0, 1.6], rotate: [0, -20, 0], lint: false });
  const lamp    = sphere({ id: "lamp", radius: 0.15, emissive: [14, 9, 3], position: [2.0, 1.4, 1.0], lint: false });

  const shot = stage([bottle, blueBall, amberBall, tealPost, softbox, keyLight, lamp], {
    id: "shot",
    render: "pathtrace",
    samples: 48,
    shutter: 0.5,
    lighting: "night",
    sun: { intensity: 0 },
    ground: { color: "#0d1016", material: "glossy" },
    camera: orbit({ target: bottle, azimuth: key([0, 8], [4, 26, "inOutSine"]), elevation: 9, fill: 0.5, focus: bottle, blur: 0.03 }),
  });

  // 2D backdrop: a dark radial gradient behind the stage.
  const backdrop = image(wgsl`fn image(uv: vec2f, t: f32) -> vec4f {
    let d = length((uv - vec2f(0.5, 0.45)) * vec2f(1.7, 1.0));
    let c = mix(vec3f(0.10, 0.08, 0.16), vec3f(0.01, 0.01, 0.02), smoothstep(0.0, 0.8, d));
    return vec4f(c, 1.0);
  }`, { id: "backdrop" });

  const titles = vector([
    place(text("NOCTURNE", { size: 150, weight: 300, letterSpacing: 18, color: "#f2e8d5", ...fadeUp(0.2) }), "top"),
    callout("Smoked amber, 50 ml", { stage: shot, object: bottle, at: "right", to: [260, -40], ...fadeIn(1) }),
  ], { id: "titles" });

  return over(over(backdrop, shot), titles, { id: "final" });
});

// Renders the clean b-roll clip used by the examples: sw render examples/media/make-broll.ts -o …
import { image, load, rgb, video, key } from "scenewright";
import { bloom, tonemap } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 8 }, () =>
  tonemap(bloom(image(load("../kernels/orbs.wgsl"), {
    params: {
      sun_angle: key([0, 0.5], [8, 1.7, "inOutSine"]),
      bounce: key([0, 0.5], [3, 1.3, "inOutCubic"], [8, 0.7, "inOutCubic"]),
      fog: 0.0018,
      tint: key([0, rgb("#f2733f")], [8, rgb("#5a8df2"), "inOutCubic"]),
    },
  }), { threshold: 1.2, radius: 36, strength: 0.35 })));

// A shader film: the whole 3D scene is one user-written image kernel (kernels/orbs.wgsl).
// The engine has no 3D features yet; the kernel ray-marches signed distance fields itself.
import { image, load, rgb, text, vector, video, key } from "scenewright";
import { bloom, fadeInOut, fadeUp, over, shadow, tonemap } from "scenewright/std";

const DURATION = 8;

export default video({ size: [1920, 1080], fps: 30, duration: DURATION }, () => {
  const scene = image(load("./kernels/orbs.wgsl"), {
    id: "scene",
    params: {
      sun_angle: key([0, 0.5], [DURATION, 1.7, "inOutSine"]),
      bounce: key([0, 0.5], [3, 1.3, "inOutCubic"], [DURATION, 0.7, "inOutCubic"]),
      fog: 0.0018,
      tint: key([0, rgb("#f2733f")], [DURATION, rgb("#5a8df2"), "inOutCubic"]),
    },
  });

  const graded = tonemap(bloom(scene, { threshold: 1.2, radius: 36, strength: 0.35 }), { id: "graded" });

  const titles = vector(
    [
      text("Every pixel is user code", { at: [96, 908], anchor: "bottom-left", size: 88, weight: 800, ...fadeUp(0.5) }),
      text("ray-marched in one WGSL kernel · bloom and tone mapping from the std library", {
        at: [100, 968], anchor: "bottom-left", size: 32, weight: 500, color: "#ffe6cf", ...fadeInOut(1.2, DURATION - 0.3),
      }),
    ],
    { id: "titles" },
  );

  // The picture is bright behind the text, so give the titles a soft shadow.
  return over(graded, shadow(titles, { id: "titles-shadowed" }), { id: "final" });
});

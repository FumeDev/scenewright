// The first example from GUIDE.md, verbatim.
import { audio, clip, column, fadeUp, fit, over, place, shadow, text, vector, video } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 5 }, () => {
  const footage = fit(clip("./media/broll.mp4", { trim: [1, 6] }), "cover");
  audio("./media/music.m4a", { volume: 0.6, fadeOut: 1 });

  const titles = vector([
    place(column([
      text("Ship faster", { size: 130, weight: 800, ...fadeUp(0.3) }),
      text("now in beta", { size: 48, color: "#ffd9a8", ...fadeUp(0.7) }),
    ], { gap: 20 }), "center"),
  ], { id: "titles" });

  return over(footage, shadow(titles), { id: "final" });   // the returned node is the picture
});

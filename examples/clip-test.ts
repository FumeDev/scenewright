// Smoke test: a clip, a picture, audio, placement.
import { audio, clip, picture, text, vector, video } from "scenewright";
import { fit, inset, over, place, shadow } from "scenewright/std";

export default video({ size: [1280, 720], fps: 30, duration: 5 }, () => {
  const footage = clip("./media/counter.mp4", { id: "counter", trim: [1, 6] });
  const logo = picture("./media/logo.png", { id: "logo" });
  audio("./media/music.m4a", { volume: 0.5, fadeIn: 0.5, fadeOut: 1, duration: 5 });
  const base = fit(footage, "cover", { id: "footage" });
  const withLogo = over(base, inset(logo, { at: [1280 - 48, 48], anchor: "top-right", width: 140 }));
  const label = vector([place(text("clip + picture + audio", { size: 44, weight: 700 }), "bottom-left")], { id: "label" });
  return over(withLogo, shadow(label), { id: "final" });
});

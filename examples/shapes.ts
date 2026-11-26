// Every vector item and layout helper in one frame: an explainer-style diagram.
import { boxOf, childBoxes, ellipse, group, key, line, path, rect, rgb, text, vector, video } from "scenewright";
import { arrow, below, column, counter, fadeIn, fadeUp, over, place, pop, rightOf, row, safeArea, solid, words } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const heading = place(words("How a frame is made", { size: 84, weight: 800, each: (i) => fadeUp(0.1 + i * 0.07) }), "top", { in: safeArea(90) });

  // Three boxes in a row, each a plate sized to its label.
  const stage = (label: string, color: string, start: number) => {
    const t = text(label, { size: 40, weight: 600 });
    const b = boxOf(t);
    const plate = rect({ size: [b.width + 80, b.height + 60], radius: 22, color, stroke: { color: "#ffffff55", width: 2 } });
    return group([plate, place(t, [40, 30])], { id: label, ...pop(start) });
  };
  const stages = place(row([stage("script", "#27408b", 0.8), stage("graph", "#6a3d9a", 1.3), stage("GPU", "#b3591b", 1.8)], { gap: 150 }), "center");

  // Arrows between the boxes, found from where layout put them.
  const sb = boxOf(stages);
  const kids = childBoxes(stages);
  const mid = sb.y + sb.height / 2;
  const arrows = kids.slice(0, -1).map((k, i) =>
    arrow([k.x + k.width + 22, mid], [kids[i + 1].x - 22, mid], { color: "#ffd9a8", draw: key([1.1 + i * 0.5, 0], [1.5 + i * 0.5, 1, "outCubic"]) }));

  const caption = below(stages, text("one file in, one MP4 out", { size: 36, color: "#c9d6ff", ...fadeIn(2.6) }), { gap: 60 });
  const dot = rightOf(caption, ellipse({ size: [18, 18], color: "#ff5a36", ...pop(3.0) }), { gap: 18 });
  const rule = line([sb.x, sb.y - 50], [sb.x + sb.width, sb.y - 50], { color: "#ffffff40", width: 2, draw: key([0.6, 0], [1.4, 1, "inOutCubic"]) });
  const swoosh = path("M 0 40 C 80 -40 220 -40 300 40", { stroke: { color: "#ff5a36", width: 6 }, at: [960, 930], anchor: "center", draw: key([3.2, 0], [4.0, 1, "outCubic"]) });
  const pct = place(counter(0, 100, { start: 3.4, duration: 1.2, size: 64, weight: 800, anchor: "bottom-right", format: (v) => `${Math.round(v)}%` }), "bottom-right");

  return over(solid(rgb("#0c1022")), vector([heading, rule, stages, ...arrows, caption, dot, swoosh, pct], { id: "diagram" }), { id: "final" });
});

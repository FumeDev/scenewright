// A gathered linen curtain on a brass rod: one panel, hanging in soft folds.
// Built in its own space: its hem just clears y = 0, centered on x = z = 0; it hangs in the x–y
// plane (the folds go in and out along z), so it is meant to hang against a wall facing ±z —
// turn it with `rotate` for a wall facing ±x.
import { customMesh, cylinder, element, shape } from "scenewright/std";
import { upholstery, brass } from "../materials.ts";

export default element({
  name: "curtain",
  size: [0.62, 2.55, 0.12],
  about: "a gathered linen curtain panel, 2.5 m drop, on a brass rod; `color` is the linen",
}, (o: { color?: string }) => {
  const color = o.color ?? "#e8dfcc";
  const W = 0.56, H = 2.5, cols = 90, rows = 60;
  // Folds: a few deep waves that open out toward the hem, with a little irregularity.
  const depth = (x: number, y: number) => {
    const open = 0.7 + 0.3 * (1 - y / H);
    return 0.045 * open * Math.sin((x / W) * Math.PI * 7 + 0.4 * Math.sin(y * 1.3)) + 0.012 * Math.sin((x / W) * Math.PI * 17 + y * 2);
  };
  const positions: [number, number, number][] = [], indices: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const x = (i / cols - 0.5) * W, y = 0.02 + (j / rows) * H;
      positions.push([x, y, depth(x, y)]);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  const cloth = shape(customMesh({ positions, indices }), { position: [0, 0.02 + H / 2, 0], color, shader: upholstery(color) });
  const rod = cylinder({ radius: 0.012, height: 0.62, position: [0, H + 0.04, -0.02], rotate: [0, 0, 90], color: "#c9a060", shader: brass() });
  return [cloth, rod];
});

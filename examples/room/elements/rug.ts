// A hand-knotted wool rug, lying flat. Built in its own space: on y = 0, centered.
import { box, element } from "scenewright/std";
import { rug as wool } from "../materials.ts";

export default element({
  name: "rug",
  size: [2.0, 0.012, 1.4],
  about: "a 2 × 1.4 m wool rug with a bordered diamond pattern; `field`, `motif` and `border` set its colors",
}, (o: { field?: string; motif?: string; border?: string }) => [
  box({ size: [2.0, 0.012, 1.4], position: [0, 0.006, 0], radius: 0.004, color: o.field ?? "#7d2e26",
    shader: wool(o.field ?? "#7d2e26", o.motif ?? "#d8c39b", o.border ?? "#1f2a3a", [2.0, 1.4]) }),
]);

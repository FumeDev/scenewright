// A closed hardcover book lying flat. Built in its own space: resting on y = 0, centered on x = z = 0,
// front (the page edges) toward +Z, spine on the -X side.
import { box, element } from "scenewright/std";

export default element(
  {
    name: "book",
    size: [0.22, 0.032, 0.16],
    about: "closed hardcover book lying flat, spine on -X, page edges face +Z; `color` = covers and spine, `pages` = page edges",
  },
  (o: { color?: string; pages?: string }) => {
    const cover = o.color ?? "#7a2e2e";
    const pages = o.pages ?? "#efe6d2";
    const T = 0.003; // cover thickness
    return [
      // bottom cover, full size, resting on y = 0
      box({ size: [0.22, T, 0.16], position: [0, T / 2, 0], color: cover, material: "matte" }),
      // top cover
      box({ size: [0.22, T, 0.16], position: [0, 0.032 - T / 2, 0], color: cover, material: "matte" }),
      // spine on the -X side, joining the covers
      box({ size: [0.006, 0.032 - 2 * T, 0.16], position: [-0.107, 0.016, 0], color: cover, material: "matte" }),
      // block of pages between the covers, inset 4 mm on the front, back and +X sides
      box({ size: [0.21, 0.032 - 2 * T, 0.152], position: [0.001, 0.016, 0], color: pages, material: "matte" }),
    ];
  },
);

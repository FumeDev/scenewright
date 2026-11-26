// A clothbound hardcover lying flat: covers and spine in woven cloth, cream page edges.
// Built in its own space: resting on y = 0, centered; spine on −x, page edges toward +z.
import { box, element } from "scenewright/std";
import { bookCloth, pageEdges } from "../materials.ts";

export default element({
  name: "book",
  size: [0.22, 0.032, 0.16],
  about: "a closed clothbound book lying flat, spine on −x; `color` is the cloth, `pages` the paper",
}, (o: { color?: string; pages?: string }) => {
  const cover = o.color ?? "#7a2e2e", pages = o.pages ?? "#e9dcc0";
  const cloth = bookCloth(cover), paper = pageEdges(pages);
  const T = 0.003;
  return [
    box({ size: [0.22, T, 0.16], position: [0, T / 2, 0], radius: 0.0012, color: cover, shader: cloth }),
    box({ size: [0.22, T, 0.16], position: [0, 0.032 - T / 2, 0], radius: 0.0012, color: cover, shader: cloth }),
    box({ size: [0.008, 0.032, 0.16], position: [-0.106, 0.016, 0], radius: 0.003, color: cover, shader: cloth }),
    box({ size: [0.212, 0.032 - 2 * T, 0.152], position: [0.002, 0.016, 0], color: pages, shader: paper }),
  ];
});

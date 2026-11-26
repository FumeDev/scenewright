// A cloth drops onto a ball on a floor, drapes over it, and settles while the camera orbits.
import { drape } from "drape";
import { card, fadeUp, key, orbit, over, place, rgb, solid, sphere, stage, text, vector, video, wgsl } from "scenewright/std";

// One source of truth: the visible ball and the cloth's collision sphere are the same sphere.
const BALL = { center: [0, 0.5, 0] as [number, number, number], radius: 0.5 };

// A checker painted by a surface shader, so the folds show through the squares' distortion.
const CHECKER = wgsl`fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let cell = floor(pt.uv * 14.0);
    let even = (i32(cell.x) + i32(cell.y)) % 2 == 0;
    s.color = select(vec3f(0.62, 0.08, 0.05), vec3f(0.90, 0.72, 0.38), even);
    return s;
}`;

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const ball = sphere({ id: "ball", radius: BALL.radius, position: BALL.center, color: "#2a5d9f", material: "glossy" });
  const cloth = drape({ id: "cloth", ball: BALL, size: 1.6, height: 1.6, points: 64, shader: CHECKER, material: "matte" });

  const shot = stage([ball, cloth], {
    id: "shot",
    ground: { color: "#cfc8ba", roughness: 0.9 },
    camera: orbit({ target: [0, 0.7, 0], distance: 3.3, azimuth: key([0, 20], [6, 75, "inOutSine"]), elevation: 22 }),
  });

  const title = vector([
    place(card(text("Drape: a cloth solver", { size: 40, weight: 600, color: "#e8e4da" }), { color: "#0b1020d9", padding: [26, 18], radius: 14, ...fadeUp(0.2) }), "top-left", { margin: 70 }),
  ], { id: "titles" });

  return over(over(solid(rgb("#1c2230")), shot, { id: "scene" }), title, { id: "final" });
});

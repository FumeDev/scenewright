// A small round-topped side table, built in its own space: resting on y = 0, centered on x = z = 0.
// Top: a cylinder of radius 0.25 and thickness 0.03 whose flat top surface is at exactly y = 0.50.
// Legs: four slim straight legs inside the 0.5 x 0.5 footprint, reaching y = 0 and up into the underside of the top.
import { cylinder, element } from "scenewright/std";

export default element({
  name: "sidetable",
  size: [0.5, 0.5, 0.5],
  about: "small round side table, flat top at 0.5 m; `color` is the wood color",
}, (o: { color?: string }) => {
  const wood = o.color ?? "#8b5e3c";

  // Top: 0.03 m thick, its center at 0.485 so the top face sits at 0.485 + 0.015 = 0.50.
  const top = cylinder({ radius: 0.25, height: 0.03, position: [0, 0.485, 0], color: wood });

  // Legs: 0.48 m tall from the floor, reaching 0.48 so they meet the underside of the top (0.47).
  const leg = (x: number, z: number) =>
    cylinder({ radius: 0.02, height: 0.48, position: [x, 0.24, z], color: wood });

  return [top, leg(-0.15, -0.15), leg(0.15, -0.15), leg(-0.15, 0.15), leg(0.15, 0.15)];
});

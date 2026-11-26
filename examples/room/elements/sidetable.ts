// A round side table in walnut: a top with a rounded edge on three tapered legs joined by a low ring.
// Built in its own space: resting on y = 0, centered on x = z = 0.
import { element, lathe, torus } from "scenewright/std";
import { wood } from "../materials.ts";

export default element({
  name: "sidetable",
  size: [0.48, 0.55, 0.48],
  about: "round walnut side table, top at 55 cm; `color` sets the wood",
}, (o: { color?: string }) => {
  const c = o.color ?? "#5b3a24";
  const topGrain = wood(c, 0), legGrain = wood(c, 1);
  const top = lathe({ profile: [[0, 0], [0.225, 0.0], [0.22888, 0.00051], [0.2325, 0.00201], [0.23561, 0.00439], [0.23799, 0.0075], [0.23949, 0.01112], [0.24, 0.015], [0.23949, 0.01888], [0.23799, 0.0225], [0.23561, 0.02561], [0.2325, 0.02799], [0.22888, 0.02949], [0.225, 0.03], [0, 0.03]], offset: [0, 0.52, 0], color: c, shader: topGrain });
  const legs = [0, 120, 240].map((a) => {
    const r = (a * Math.PI) / 180;
    return lathe({ profile: [[0.012, 0], [0.016, 0.1], [0.02, 0.52], [0, 0.52]], offset: [Math.cos(r) * 0.15, 0, Math.sin(r) * 0.15], color: c, shader: legGrain });
  });
  const ring = torus({ radius: 0.13, tube: 0.008, position: [0, 0.17, 0], color: c, shader: legGrain });
  return [top, ...legs, ring];
});

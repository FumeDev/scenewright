// A floor lamp: a brushed-brass stem on a weighted round base, a linen drum shade lit from inside.
// Built in its own space: resting on y = 0, centered on x = z = 0.
import { cylinder, element, lathe, sphere, torus } from "scenewright/std";
import { brass, lampShade } from "../materials.ts";

export default element({
  name: "floorlamp",
  size: [0.42, 1.6, 0.42],
  about: "brass floor lamp with a linen drum shade, lit; `shade` is the linen color, `glow` how bright it is (default 2); `light: false` keeps the glowing shade but drops the bulb, so the lamp does not light the room (much cheaper to path-trace)",
}, (o: { shade?: string; glow?: number; light?: boolean }) => {
  const metal = brass();
  const shade = o.shade ?? "#efe3cc";
  return [
    lathe({ profile: [[0, 0], [0.15, 0], [0.155, 0.006], [0.15, 0.018], [0.11, 0.026], [0.02, 0.03], [0, 0.03]], color: "#c9a060", shader: metal }),
    cylinder({ radius: 0.011, height: 1.34, position: [0, 0.03 + 0.67, 0], color: "#c9a060", shader: metal }),
    lathe({ profile: [[0.2, 0], [0.21, 0.3], [0.205, 0.3], [0.195, 0.002]], offset: [0, 1.3, 0], color: shade, shader: lampShade(shade, o.glow ?? 2) }),
    // The fabric is rolled over a wire ring at both edges: a soft bead, not a cut edge.
    torus({ radius: 0.2005, tube: 0.0045, position: [0, 1.3015, 0], color: shade, shader: lampShade(shade, (o.glow ?? 2) * 0.6) }),
    torus({ radius: 0.2085, tube: 0.0045, position: [0, 1.5985, 0], color: shade, shader: lampShade(shade, (o.glow ?? 2) * 0.6) }),
    // The bulb is the only part the path tracer samples as a light. It sits inside the opaque
    // shade, so nearly every ray aimed at it is blocked: costly for little light in a sunlit room.
    ...(o.light === false ? [] : [sphere({ radius: 0.045, position: [0, 1.4, 0], color: "#fff1d6", emissive: [9, 6.3, 3.4] })]),
  ];
});

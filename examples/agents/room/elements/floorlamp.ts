// Floor lamp: round base disc, thin pole, and a glowing drum shade whose top sits at y = 1.55 m.
// Built in its own space: resting on y = 0, centered on x = z = 0.
import { cylinder, element, group3d, lathe, sphere } from "scenewright/std";

// sRGB hex ("#ffb36b") to linear light, one channel at a time.
function linearOf(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const ch = (i: number) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [ch(0), ch(2), ch(4)];
}

export default element(
  {
    name: "floorlamp",
    size: [0.36, 1.55, 0.36],
    about: "floor lamp with a glowing drum shade (top at 1.55 m); `shade` is the glow color, `metal` the pole and base color",
  },
  (o: { shade?: string; metal?: string }) => {
    const shadeHex = o.shade ?? "#ffb36b";
    const metal = o.metal ?? "#2b2b2b";
    const glow = linearOf(shadeHex).map((c) => c * 3) as [number, number, number];

    // Base disc, radius 0.14, height 0.02, resting on the floor.
    const base = cylinder({ id: "floorlamp-base", radius: 0.14, height: 0.02, color: metal, material: "metal" });

    // Thin pole from the base up into the shade (top at 1.45, inside the drum).
    const pole = cylinder({ id: "floorlamp-pole", radius: 0.012, height: 1.45, color: metal, material: "metal" });

    // Hollow drum shade: outer wall up from y 0 to 0.28, then back down the inside.
    // Placed with offset so its bottom sits at 1.27 and its top at 1.55.
    const shade = lathe({
      id: "floorlamp-shade",
      offset: [0, 1.27, 0],
      profile: [[0.13, 0], [0.18, 0.28], [0.172, 0.28], [0.122, 0.01]],
      color: shadeHex,
      emissive: glow,
    });

    // Small bright bulb inside the shade, centered at y 1.40, on the pole top.
    const bulb = sphere({
      id: "floorlamp-bulb",
      radius: 0.05,
      offset: [0, 1.35, 0],
      color: shadeHex,
      emissive: [glow[0] * 3, glow[1] * 3, glow[2] * 3],
    });

    return group3d([base, pole, shade, bulb]);
  },
);

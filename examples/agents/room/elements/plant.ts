// A potted houseplant: a hollow terracotta pot, dark soil, four short stems and eleven leaves fanning out.
// Built in its own space: resting on y = 0, centered on x = z = 0, front toward +Z.
import { cylinder, element, lathe, sphere } from "scenewright/std";

// Leaves are flattened ellipsoids. A leaf starts at its stem top `base` and points along a direction given by
// `theta` (azimuth, degrees, 0 = +X, 90 = +Z) and `phi` (degrees away from vertical). `len` is its full length,
// `wide` its half-width. Its center sits halfway along its axis, so the tip is at base + len * direction.
type Leaf = { theta: number; phi: number; len: number; wide: number; stem: number };

const STEM_RADIUS = 0.02;   // stems stand this far from the pot center
const STEM_TOP = 0.3;       // leaves start where the stems end
const SOIL_TOP = 0.23;      // dark soil disc, just below the rim (0.24)

const LEAVES: Leaf[] = [
  // four cardinal leaves reach 0.21 m out (x, z) — base offsets of 0.02 m are cancelled by len * sin(phi) = 0.19
  { theta: 0,   phi: 24, len: 0.467, wide: 0.04,  stem: 0 },
  { theta: 180, phi: 24, len: 0.467, wide: 0.04,  stem: 180 },
  { theta: 90,  phi: 24, len: 0.467, wide: 0.04,  stem: 90 },
  { theta: 270, phi: 24, len: 0.467, wide: 0.04,  stem: 270 },
  // the tallest leaf: its tip is at y = 0.75
  { theta: 315, phi: 12, len: 0.46,  wide: 0.04,  stem: 270 },
  { theta: 45,  phi: 20, len: 0.42,  wide: 0.035, stem: 0 },
  { theta: 135, phi: 18, len: 0.44,  wide: 0.035, stem: 180 },
  { theta: 225, phi: 22, len: 0.40,  wide: 0.035, stem: 180 },
  { theta: 20,  phi: 34, len: 0.34,  wide: 0.03,  stem: 0 },
  { theta: 160, phi: 34, len: 0.34,  wide: 0.03,  stem: 180 },
  { theta: 250, phi: 36, len: 0.34,  wide: 0.03,  stem: 270 },
];

export default element(
  {
    name: "plant",
    size: [0.42, 0.75, 0.42],
    about: "potted houseplant with eleven leaves; `leaf` is the leaf color, `pot` the terracotta pot color",
  },
  (o: { leaf?: string; pot?: string }) => {
    const leafColor = o.leaf ?? "#3f7d3a";
    const potColor = o.pot ?? "#b5651d";

    // Pot: outside up from the base, over the rim, and back down a straight inner wall to a floor at y = 0.19.
    const pot = lathe({
      profile: [[0, 0], [0.085, 0], [0.12, 0.24], [0.104, 0.24], [0.104, 0.19], [0, 0.19]],
      color: potColor,
      material: "matte",
    });

    // Dark soil sitting on the pot floor, just below the rim.
    const soil = cylinder({
      radius: 0.102,
      height: SOIL_TOP - 0.19 + 0.01,   // 0.19 .. 0.24 would reach the rim; stop 0.01 short -> top at 0.23
      position: [0, 0.19 + (SOIL_TOP - 0.19) / 2, 0],
      color: "#2e2118",
      material: "matte",
    });

    const stemAt = (azimuth: number) => {
      const r = (azimuth * Math.PI) / 180;
      return [STEM_RADIUS * Math.cos(r), STEM_RADIUS * Math.sin(r)] as const;
    };

    // Four short stems from the soil up to the leaf bases.
    const stems = [0, 90, 180, 270].map((a) => {
      const [x, z] = stemAt(a);
      return cylinder({
        radius: 0.006,
        height: STEM_TOP - SOIL_TOP + 0.01,
        position: [x, SOIL_TOP - 0.005 + (STEM_TOP - SOIL_TOP + 0.01) / 2, z],
        color: leafColor,
        material: "matte",
      });
    });

    const leaves = LEAVES.map((l) => {
      const [bx, bz] = stemAt(l.stem);
      const t = (l.theta * Math.PI) / 180;
      const p = (l.phi * Math.PI) / 180;
      const dir = [Math.sin(p) * Math.cos(t), Math.cos(p), Math.sin(p) * Math.sin(t)];
      const half = l.len / 2;
      const center: [number, number, number] = [bx + dir[0] * half, STEM_TOP + dir[1] * half, bz + dir[2] * half];
      const thick = 0.012;
      return sphere({
        radius: half,
        scale: [thick / half, 1, l.wide / half],
        position: center,
        // Euler order is Z (tilt), then Y (turn about the vertical axis): leaf points along `dir`.
        rotate: [0, -l.theta, -l.phi],
        color: leafColor,
        material: "matte",
      });
    });

    return [pot, soil, ...stems, ...leaves];
  },
);

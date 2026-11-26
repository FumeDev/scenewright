// (Adapted from the plant a sub-agent built for examples/agents/room, with textured materials.)
// A potted houseplant: a hollow terracotta pot, dark soil, four short stems and eleven leaves fanning out.
// Built in its own space: resting on y = 0, centered on x = z = 0, front toward +Z.
import { customMesh, cylinder, element, lathe, shape } from "scenewright/std";
import { leaf, soil as soilShader, terracotta } from "../materials.ts";

// A leaf starts at its stem top and leaves it in a direction given by `theta` (azimuth, degrees,
// 0 = +X, 90 = +Z) and `phi` (degrees away from vertical), then arches over. `len` is its length
// along the blade, `wide` roughly its half-width.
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
    size: [0.6, 0.73, 0.6],
    about: "potted houseplant with eleven leaves; `leaf` is the leaf color, `pot` the terracotta pot color",
  },
  (o: { leaf?: string; pot?: string }) => {
    const leafColor = o.leaf ?? "#2f5e2a";
    const potColor = o.pot ?? "#b06a45";
    const leafSkin = leaf(leafColor);

    // Pot: outside up from the base, over the rim, and back down a straight inner wall to a floor at y = 0.19.
    const pot = lathe({
      profile: [[0, 0], [0.085, 0], [0.12, 0.24], [0.104, 0.24], [0.104, 0.19], [0, 0.19]],
      color: potColor,
      material: "matte",
      shader: terracotta(potColor),
    });

    // Dark soil sitting on the pot floor, just below the rim.
    const soil = cylinder({
      radius: 0.102,
      height: SOIL_TOP - 0.19 + 0.01,   // 0.19 .. 0.24 would reach the rim; stop 0.01 short -> top at 0.23
      position: [0, 0.19 + (SOIL_TOP - 0.19) / 2, 0],
      color: "#2e2118",
      material: "matte",
      shader: soilShader(),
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

    // Each leaf is a thin blade, not a solid: it leaves the stem along `phi`, arches outward and
    // droops more toward the tip (outer leaves more), folds a little along its middle vein,
    // and twists slightly. All eleven are one mesh.
    const positions: [number, number, number][] = [], indices: number[] = [];
    const ALONG = 18, ACROSS = 6;
    LEAVES.forEach((l, li) => {
      const [bx, bz] = stemAt(l.stem);
      const t = (l.theta * Math.PI) / 180;
      const side: [number, number, number] = [-Math.sin(t), 0, Math.cos(t)];
      const bend = ((10 + l.phi * 1.2) * Math.PI) / 180;
      const twist = (((li * 37) % 50) - 25) * (Math.PI / 180);
      let q: [number, number, number] = [bx, STEM_TOP, bz];
      const start = positions.length;
      for (let k = 0; k <= ALONG; k++) {
        const s = k / ALONG;
        const a = (l.phi * Math.PI) / 180 + bend * s * s;
        const tan: [number, number, number] = [Math.sin(a) * Math.cos(t), Math.cos(a), Math.sin(a) * Math.sin(t)];
        if (k > 0) q = [q[0] + tan[0] * l.len / ALONG, q[1] + tan[1] * l.len / ALONG, q[2] + tan[2] * l.len / ALONG];
        // Blade normal (up-ish side), then the side and normal turned by the twist about the spine.
        const up: [number, number, number] = [tan[1] * side[2] - tan[2] * side[1], tan[2] * side[0] - tan[0] * side[2], tan[0] * side[1] - tan[1] * side[0]];
        const tw = twist * s, c = Math.cos(tw), sn = Math.sin(tw);
        const sd = side.map((v, m) => v * c + up[m] * sn), nu = up.map((v, m) => v * c - side[m] * sn);
        const width = l.wide * 1.25 * Math.sin(Math.PI * Math.pow(s, 0.7)) + 0.002 * (1 - s);
        for (let w = 0; w <= ACROSS; w++) {
          const x = (w / ACROSS) * 2 - 1;
          const fold = 0.28 * Math.abs(x) * width;
          positions.push([q[0] + sd[0] * x * width + nu[0] * fold, q[1] + sd[1] * x * width + nu[1] * fold, q[2] + sd[2] * x * width + nu[2] * fold]);
        }
      }
      for (let k = 0; k < ALONG; k++) for (let w = 0; w < ACROSS; w++) {
        const a = start + k * (ACROSS + 1) + w, b = a + 1, c2 = a + ACROSS + 1, d = c2 + 1;
        indices.push(a, b, d, a, d, c2);
      }
    });
    // A shape's `position` is where its middle goes: put the blades back where they were built.
    const mid = [0, 1, 2].map((k) => (Math.min(...positions.map((v) => v[k])) + Math.max(...positions.map((v) => v[k]))) / 2) as [number, number, number];
    const leaves = [shape(customMesh({ positions, indices }), { position: mid, color: leafColor, material: "matte", shader: leafSkin })];

    return [pot, soil, ...stems, ...leaves];
  },
);

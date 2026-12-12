/** A finite volume of liquid rebounds in a shallow basin. */
import { fluidSurface, simulateParticles } from "scenewright/particles";
import { add, type Operation, program, type V3 } from "scenewright/scene";

const rate = 24;
const duration = 2;
const liquid = simulateParticles({
  duration,
  rate,
  seed: 13,
  radius: 0.038,
  substeps: 4,
  iterations: 3,
  emitters: [{
    count: 150,
    position: [-0.225, 0.25, 0],
    shape: { kind: "grid", cells: [10, 3, 5], spacing: 0.076 },
    velocity: [0.86, 0, 0.09],
    jitter: 0.001,
  }],
  fluid: { restDensity: 1000, viscosity: 4.5, support: 0.16 },
  drag: 0.38,
  // A reversing horizontal load keeps the wave moving after its first impact.
  acceleration: (t) => [-2.7 * Math.sin((t - 0.22) * 3.81), 0, 0.24 * Math.sin(t * 4.2)],
  contact: { friction: 0.02 },
  colliders: [{ kind: "container", center: [0, 0.245, 0], size: [1.24, 0.33, 0.55], friction: 0.035 }],
});

// Half a millimeter of clearance avoids coincident glass and water faces.
const glass = { color: "#f4fbfc", roughness: 0.018, transmission: 1, ior: 1.48 };
const brass = { metallic: 0.89, color: "#c19a68", roughness: 0.26 };
const rim: Operation[] = [];
function panel(name: string, x: number, z: number, width: number, depth: number) {
  const strip = (part: string, y: number, height: number, material: unknown, radius: number) =>
    add("basin/" + name + "/" + part, {
      position: [x, y, z] as V3,
      shape: { kind: "box", size: [width, height, depth], radius },
      material,
    });
  rim.push(
    strip("glass", 0.245, 0.33, glass, 0.0012),
    strip("lip", 0.415, 0.01, brass, 0.0018),
  );
}
panel("front", 0, 0.2805, 1.261, 0.01);
panel("back", 0, -0.2805, 1.261, 0.01);
panel("left", -0.6255, 0, 0.01, 0.551);
panel("right", 0.6255, 0, 0.01, 0.551);

export default program(
  {
    op: "world",
    background: "#626976",
    ground: { color: "#847971", roughness: 0.82 },
    sun: { azimuth: -55, elevation: 30, size: 8, intensity: 2.2, color: "#ffead0" },
  },
  add("basin/base", {
    shape: { kind: "box", size: [1.31, 0.07, 0.62], radius: 0.014 },
    position: [0, 0.035, 0],
    material: { metallic: 0.7, color: "#273239", roughness: 0.32 },
  }),
  add("basin/floor", {
    shape: { kind: "box", size: [1.273, 0.01, 0.583], radius: 0.002 },
    position: [0, 0.075, 0],
    material: {
      color: "#909fa4",
      roughness: 0.34,
      metallic: 0.25,
      shader: `fn surface(pt: SurfacePoint, base: Surface) -> Surface {
        var s = base;
        let grid = abs(fract(pt.local.xz * 20.0 + 0.5) - 0.5);
        let factor = smoothstep(0.006, 0.022, min(grid.x, grid.y));
        s.color = base.color * (0.40 + 0.55 * factor + 0.09 * noise2(pt.local.xz * 480.0));
        return s;
      }`,
    },
  }),
  rim,
  fluidSurface("liquid", liquid, {
    origin: [-0.62, 0.08, -0.275],
    size: [1.24, 0.55],
    cells: [30, 14],
    support: 0.22,
    material: {
      base: "glass", color: "#ffffff", roughness: 0.011, ior: 1.333,
      channels: { absorption: [4.3, 1.0, 0.65] },
    },
  }),
  { op: "camera", name: "main", position: [1.15, 1.19, 1.92], lookAt: [0, 0.195, 0], fov: 25 },
  { op: "render", duration, fps: rate, size: [960, 540], bounces: 12, samples: 48, indirectClamp: 8 },
);

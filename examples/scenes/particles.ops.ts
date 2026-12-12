/** Two timed streams of ceramic beads and their shared collision field. */
import { particleOperations, simulateParticles } from "scenewright/particles";
import { add, program } from "scenewright/scene";

const duration = 1.88;
const rate = 25;
const beads = simulateParticles({
  duration,
  rate,
  radius: 0.035,
  seed: 872,
  substeps: 5,
  iterations: 3,
  emitters: [
    { count: 28, interval: 0.04, position: [-0.42, 1.35, 0], velocity: [0.68, -2.15, 0], spread: 0.24 },
    { count: 28, interval: 0.04, position: [0.42, 1.35, 0], velocity: [-0.68, -2.15, 0], spread: 0.24 },
  ],
  wind: [0, 0, -0.06],
  drag: 0.85,
  contact: { bounce: 0.56, friction: 0.2 },
  colliders: [
    { kind: "sphere", center: [0, 0.34, 0], radius: 0.34, bounce: 0.76, friction: 0.08 },
    { kind: "plane", normal: [0, 1, 0], point: [0, 0, 0], bounce: 0.57, friction: 0.24 },
  ],
});

export default program(
  {
    op: "world",
    background: "#576476",
    ground: { color: "#45525c", roughness: 0.66 },
    sun: { azimuth: -58, elevation: 36, size: 7, intensity: 2.1, color: "#fff2dc" },
  },
  add("form", {
    shape: { kind: "sphere", radius: 0.34 },
    position: [0, 0.34, 0],
    material: { metallic: 0.78, color: "#99806b", roughness: 0.22 },
  }),
  particleOperations("beads", beads, {
    material: { roughness: 0.25, coat: { weight: 0.7, roughness: 0.17 } },
    color: (i) => i < 28 ? "#4cc2c3" : "#fa9e47",
  }),
  { op: "camera", name: "main", position: [0.9, 1.22, 3.2], lookAt: [0, 0.68, 0], fov: 29 },
  { op: "render", duration, fps: rate, size: [960, 540] },
);

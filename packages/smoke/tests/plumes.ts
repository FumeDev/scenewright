// Golden test: the film's two inks rising, curling and flowing around a disc, at 960x540.
// Same solver options as examples/agents/smoke/film.ts, so a change to the solver shows here first.
import { video } from "scenewright/std";
import { smokeFluid } from "smoke";

export default video({ size: [960, 540], fps: 30, duration: 3.5 }, () =>
  smokeFluid({
    size: [960, 540],
    sources: [
      { at: [0.38, 0.94], radius: 0.035, color: "#ff7a2b", drift: [38, 0] },
      { at: [0.62, 0.94], radius: 0.035, color: "#2bd4ff", drift: [-38, 0] },
    ],
    obstacle: { center: [0.5, 0.62], radius: 0.1 },
    buoyancy: 70,
    vorticity: 6,
    grid: [768, 432],
  }),
);

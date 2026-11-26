// Test: the booth and the announcer built twice in one film (two cut-in scenes), with their own
// id prefixes, so no node or object ids collide. Real-time renderer: this only checks the wiring.
import { orbit, sequence, stage, video, type SceneSpec } from "scenewright/std";
import { announcer } from "./announcer.ts";
import { booth, seat } from "./booth.ts";

const cut = (n: string, line: string, start: number, facing: number): SceneSpec => ({
  duration: 5,
  build: () => {
    const at: [number, number, number] = [n === "a" ? 0 : 30, 0, 0];
    const set = booth({ at, facing, id: `booth-${n}` });
    const gus = announcer({ at: seat(at, facing), facing, voice: line, start, id: `announcer-${n}` });
    const head = seat(at, facing);
    return stage([...set, ...gus], {
      id: `shot-${n}`, ground: false, backdrop: true, ambient: { sky: "#9cc3f0", ground: "#5a6a48", intensity: 1 },
      camera: orbit({ target: [head[0], 1.13, head[2]], distance: 1.6, azimuth: facing + 10, elevation: 4, fov: 32 }),
    });
  },
});

export default video({ size: [1280, 720], fps: 24, duration: 10 }, () =>
  sequence([cut("a", "./line1.m4a", 0.8, 0), cut("b", "./line2.m4a", 0.5, 90)]));

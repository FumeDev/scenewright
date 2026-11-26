// A test staging for the trackside parts: the speedway oval with plain boxes as cars.
import { box, cameras, lookFrom, oval, sheet, stage, trackSurface, video, type Shot, type Track } from "scenewright/std";
import { log } from "scenewright";
import { triangleCounts, trackGeometry, asphalt, catchFence, infieldGrass, innerWall, outerWall, pitRoad } from "./trackside.ts";

type V3 = [number, number, number];
// The engine's apron dips below y = 0 on the low side of a banked turn (see report): test with the ground lowered.
const GROUND = -2.4;
const SHOT = -1;   // a number picks one shot; -1 plays them all

export default video({ size: [1920, 1080], fps: 30, duration: 10 }, () => {
  const track: Track = oval({ id: "speedway", straight: 260, radius: 90, width: 20, banking: 16 });
  const O = trackGeometry(track).out;   // lanes below are given toward the OUTSIDE (positive = toward the wall)
  const pt = (s: number, lane: number, up = 0): V3 => { const p = track.at(s, lane * O); return [p.position[0], p.position[1] + up, p.position[2]]; };
  const cars = [[1040, 3], [1052, -3], [1020, 0], [230, 2], [250, -4], [690, 3], [700, -2]].map(([s, lane], i) => {
    const p = track.at(s, lane * O);
    return box({ id: `car${i}`, size: [4.8, 1.2, 1.9], radius: 0.2, position: [p.position[0], p.position[1] + 0.7, p.position[2]], rotate: [0, p.heading + 90, 0], color: ["#b8202a", "#14305e", "#d8d4c8", "#2c6b37", "#d9671f", "#5b2a7c", "#127a86"][i], material: "glossy", lint: false });
  });
  const ground = sheet({ id: "ground", size: [1800, 1800], position: [0, GROUND, 0], shader: infieldGrass(track), castShadow: false, lint: false });
  const surface = trackSurface(track, { id: "track", apron: 6, color: "#222", shader: asphalt(track) });
  const objects = [ground, surface, ...outerWall(track), ...catchFence(track), ...innerWall(track), ...pitRoad(track), ...cars];

  log(`triangles ${JSON.stringify(triangleCounts)} total ${Object.values(triangleCounts).reduce((a, b) => a + b, 0)}`);
  const look = (eye: V3, target: V3, fov = 40): Shot => ({ ...lookFrom(eye, target, fov) });
  const shots: Shot[] = [
    look(pt(1040, 0, 3), pt(940, 1, 1), 38),                  // down the front straight
    look(pt(165, 4, 1.4), pt(230, -9, 1.5), 34),              // turn 1, low
    look(pt(1040, -6, 1.6), pt(1000, 16, 2.5), 30),           // across the straight to the wall and fence
    look(pt(1035, -22, 6), pt(1000, -30, 0.5), 40),           // pit road from the infield
    look(pt(900, -9, 1.0), pt(850, -12, 1.0), 26),            // along the pit wall
    look(pt(240, 20, 3), pt(240, -10, 0), 40),                // outside, over the wall and fence, toward the track
    look(pt(15, 0, 2.2), pt(2, 0, 0.2), 46),                  // start/finish line
    look(pt(220, -6, 70), pt(200, 0, 0), 50),                 // high over the turn
    look(pt(245, 9, 1.3), pt(262, 16, 1.0), 36),              // the wall close, turn exit
    look(pt(300, 3, 1.5), pt(335, 3, 0), 40),                 // the groove and the surface
  ];
  const edit = SHOT >= 0 ? cameras([[0, shots[SHOT]]]) : cameras(shots.map((sh, i) => [i * 1.25, sh] as [number, Shot]));
  return stage(objects, {
    id: "look", render: "pathtrace", samples: 64, bounces: 4,
    lighting: "sunset", sun: { azimuth: -55, elevation: 22, intensity: 3.0, color: "#ffd9a8", size: 0.8 }, backdrop: true, ground: false,
    camera: { ...edit },
  });
});

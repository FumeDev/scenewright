// Every part of the film, by the interface its builder delivers. While a part is being built, a
// plain stand-in takes its place here; the film imports only this file.
import { type Object3D, type Track } from "scenewright/std";

type V3 = [number, number, number];

// The car and its wheels: elements/car.
import stockcarElement from "./elements/car/stockcar.ts";
import { wheel as carWheel } from "./elements/car/wheel.ts";
export const stockcar = (o: { paint?: string; accent?: string; number?: number; sponsor?: string; dirt?: number }) => stockcarElement(o);
// (One wheel object, copied to every corner of every car: one mesh, traced as instances.)
let theWheel: Object3D | undefined;
export const wheel = (): Object3D | undefined => (theWheel ??= carWheel());
export const carRig = { wheelbase: 2.75, wheelTrack: 1.62, wheelRadius: 0.34, wheelWidth: 0.3, rideHeight: 0.12 };

// Trackside (walls, fence, pit road, asphalt): elements/trackside.
import * as trackside from "./elements/trackside/trackside.ts";
export const asphalt = (t: Track) => trackside.asphalt(t, { apron: 6 });
export const outerWall = (t: Track): Object3D[] => trackside.outerWall(t);
export const catchFence = (t: Track): Object3D[] => trackside.catchFence(t);
export const innerWall = (t: Track): Object3D[] => trackside.innerWall(t);
export const pitRoad = (t: Track): Object3D[] => trackside.pitRoad(t);
export const infieldGrass = (t: Track) => trackside.infieldGrass(t, { apron: 6 });

// Grandstands and crowd: elements/stands.
import { grandstands as stands } from "./elements/stands/stands.ts";
export const grandstands = (t: Track, o?: { eyeAt?: (t: number) => V3 }): Object3D[] => stands(t, { eyeAt: o?.eyeAt, glass: "clear", room: ROOM_WIDTH });

// Sky, sun and landscape: elements/world. The sun and the sky come from one atmosphere, so they
// agree; `K` scales both together (and the landscape's haze, which glows in the sky's units).
import * as world from "./elements/world/world.ts";
const K = 1;
export const sky = () => world.sky();
export const sun = () => world.sunLook(K);
export const skyIntensity = K;
export const landscape = (t: Track): Object3D[] => world.landscape({ track: t, intensity: K });
export const atmosphere = () => world.atmosphere();

// The booth, built into the control tower on the grandstand roof at the start/finish line (its
// window looks onto the real track), and its announcer: elements/announcer.
import { announcer as gus } from "./elements/announcer/announcer.ts";
import { booth as boothSet, seat } from "./elements/announcer/booth.ts";
import { towerRoom } from "./elements/stands/stands.ts";
export const ROOM_WIDTH = 4.6;
/** The booth's floor point, which way it faces (its open side, away from the track), and the announcer's seat. */
export const boothPlace = (t: Track) => {
  const r = towerRoom(t);
  const facing = (Math.atan2(r.out[0], r.out[2]) * 180) / Math.PI;
  return { at: r.at, facing, seat: seat(r.at, facing) };
};
export const booth = (t: Track): Object3D[] => { const b = boothPlace(t); return boothSet({ at: b.at, facing: b.facing, id: "booth" }); };
export const announcer = (t: Track, said: { voice: string; start: number }[], look?: (t: number) => V3): Object3D[] => {
  const b = boothPlace(t);
  return gus({ at: b.seat, facing: b.facing, voice: said[0].voice, start: said[0].start, more: said.slice(1), id: "announcer", ...(look ? { look } : {}) });
};
export const lines = { line1: "./elements/announcer/line1.m4a", line2: "./elements/announcer/line2.m4a" };

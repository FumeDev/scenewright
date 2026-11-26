// An original stock-car race: eight cars on a banked oval, one continuous race, cut between
// cameras. Tests the drive library: the race is simulated once; every camera films that world.
//   sw race examples/race/film.ts      the order, laps, lanes and speeds at every cut
//   sw review examples/race/film.ts    strips around every cut and every flagged moment
import { box, bump, cameras, chase, image, onboard, oval, over, paint, pass, race, skid, stage, standStructure, stands, trackSurface, trackside, video, wgsl, type Rig } from "scenewright/std";
import stockcar from "./elements/stockcar.ts";
import spectator from "./elements/spectator.ts";

export default video({ size: [1280, 720], fps: 30, duration: 24 }, () => {
  const track = oval({ id: "speedway", straight: 220, radius: 75, width: 20, banking: 14 });
  const liveries: [string, string, string][] = [
    ["car-14", "#c8312b", "#f4f1e6"], ["car-3", "#1f4e9c", "#f2c230"], ["car-22", "#f2f2ee", "#1b1b1d"], ["car-8", "#2f7d3a", "#f4f1e6"],
    ["car-51", "#f0a12a", "#1b2a4a"], ["car-9", "#6a2c8f", "#f4f1e6"], ["car-30", "#121417", "#e8432f"], ["car-66", "#3aa6c9", "#f4f1e6"],
  ];
  const rigOf = (paint: string, stripe: string): Rig => ({
    body: stockcar({ paint, stripe }), wheelbase: 2.75, wheelTrack: 1.62, wheelRadius: 0.34, wheelWidth: 0.3, rideHeight: 0.2,
  });
  // A grid two abreast, 9 m apart, at racing speed already (~60 m/s, 215 km/h).
  const cars = liveries.map(([id, paint, stripe], k) => ({
    id, rig: rigOf(paint, stripe),
    start: { s: 200 - Math.floor(k / 2) * 9, lane: k % 2 === 0 ? 3 : -3 },
    pace: [[0, 60 - k * 0.15], [12, 61 - k * 0.1], [24, 60]] as [number, number][],
  }));
  const r = race(track, cars, [
    pass("car-3", "car-14", { at: 3, side: "left" }),
    bump("car-8", "car-22", { at: 9 }),
    skid("car-51", { at: 15, angle: 22 }),
  ]);

  // The track: grey asphalt with a white line along each edge and a dashed center line.
  const asphalt = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let across = pt.uv.x * ${track.width + 4};
    let along = pt.uv.y;
    var c = vec3f(0.11, 0.11, 0.115) * (0.85 + 0.3 * noise2(vec2f(across * 3.0, along * 0.7)));
    let edge = step(abs(across - 2.0), 0.12) + step(abs(across - ${track.width + 2}), 0.12);
    let dash = step(abs(across - ${(track.width + 4) / 2}), 0.08) * step(fract(along / 12.0), 0.5);
    c = mix(c, vec3f(0.85), clamp(edge + dash, 0.0, 1.0));
    s.color = c;
    s.roughness = 0.75;
    return s;
}`;
  const surface = trackSurface(track, { id: "track", color: "#222222", shader: asphalt });
  // Ground to the horizon: grass inside and out, a little below the track.
  const ground = box({ id: "ground", size: [2000, 0.02, 2000], position: [0, -0.05, 0], color: "#4c7a3a", material: "matte", lint: false });

  const edit = cameras([
    [0, chase(r, "car-14", { behind: 11, height: 3 })],
    [3.0, trackside(r, "car-3", { when: 4.6, out: 10, height: 2, fov: 28 })],
    [6.5, onboard(r, "car-3")],
    [9.0, chase(r, "car-8", { behind: 9, height: 2.4, side: 1.5 })],
    [12.5, trackside(r, "car-22", { when: 13.5, out: 14, height: 5, fov: 30 })],
    [14.5, chase(r, "car-51", { behind: 12, height: 4 })],
    [18.5, trackside(r, "car-14", { when: 21, out: -8, height: 4, ahead: 40, fov: 26 })],
  ]);

  // Grandstands along the front straight and both turns, full: a few shirt colors and skin
  // tones, bobbing out of step. Spectators the camera never comes within 60 m of are plain blocks.
  const seating = { out: 9, tiers: 14, from: 0, to: 520 };
  const people = [spectator({ shirt: "#c44a3a" }), spectator({ shirt: "#2f5fa8" }), spectator({ shirt: "#e8e2d4" }), spectator({ shirt: "#e0a33a" }), spectator({ shirt: "#3d7d4a" })];
  const block = box({ size: [0.46, 0.9, 0.42], color: "#8a7f74", material: "matte" });
  const crowd = paint(stands(track, { ...seating, spacing: 0.62 }), people, {
    id: "crowd", tints: ["#ffffff", "#e8d8c8", "#d8c8b8", "#f0f0ff"], bob: { height: 0.05, rate: 1.4 },
    lod: { near: 60, far: people.map(() => block), eyeAt: edit.eyeAt },
  });
  const structure = standStructure(track, { ...seating, id: "grandstand" });

  const scene = stage([ground, surface, structure, ...crowd, ...r.objects], {
    id: "race", lighting: "sunset", sun: { azimuth: 50, elevation: 35, intensity: 2.2 },
    camera: { ...edit, fov: 40 }, shadows: true,
  });
  // The sky behind it: a warm horizon fading up into blue.
  const sky = image(wgsl`fn image(uv: vec2f) -> vec4f {
    let c = mix(vec3f(0.95, 0.72, 0.5), vec3f(0.32, 0.5, 0.82), smoothstep(0.15, 0.75, 1.0 - uv.y));
    return vec4f(c, 1.0);
  }`, { id: "sky" });
  return over(sky, scene, { id: "final" });
});

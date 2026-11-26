// "Last to First" — an original stock-car race at golden hour. Car 77 starts last and takes the
// lead on the final lap; along the way one car is bumped and another skids wide, and the
// announcer, in his booth in the control tower above the start/finish line, calls it twice. One
// race, simulated once, in one world; every camera (the booth's too) films that same world.
//   sw race   examples/speedway/film.ts     the order at every cut
//   sw review examples/speedway/film.ts     strips around every cut and flagged moment
import {
  bloom, bump, cameras, chase, environment, image, key, lookFrom, onboard, oval, pass, race, skid, stage,
  tonemap, trackSurface, trackside, video, wgsl, type Rig, type Shot, type Track,
} from "scenewright/std";
import * as parts from "./parts.ts";

type V3 = [number, number, number];
const DURATION = 35;
const SUN = { azimuth: -55, elevation: 14, intensity: 3.2 };
const PACE77 = 61.3;
// The announcer's lines: into turn three at 9.2 s; the move for the lead after it happens.
const LINE1 = 9.2, LINE2 = 30.1;
// Exposure: the booth is lit by its own lamps, far dimmer than the sunlit track; its shots are
// exposed for the room, as a camera operator would (the window then runs bright).
const OUTSIDE = 0.95, BOOTH = 1.4;

// The field: original liveries, invented numbers.
const FIELD: [id: string, paint: string, accent: string, number: number, sponsor: string][] = [
  ["car-14", "#b8202a", "#f3efe4", 14, "HALDEN"], ["car-3", "#14305e", "#e8b530", 3, "VOLTRA"], ["car-22", "#eceae4", "#1a1a1c", 22, "ZENTRA"],
  ["car-8", "#2c6b37", "#f3efe4", 8, "BRIOL"], ["car-51", "#d9671f", "#1b2a4a", 51, "PYLON"], ["car-9", "#5b2a7c", "#f2c6dc", 9, "NOVEK"],
  ["car-30", "#16181b", "#e0402c", 30, "TARNO"], ["car-66", "#c9a227", "#1a1a1c", 66, "ELDRA"], ["car-77", "#127a86", "#f3efe4", 77, "KORVEX"],
];

export default video({ size: [1920, 1080], fps: 30, duration: DURATION }, () => {
  const track: Track = oval({ id: "speedway", straight: 260, radius: 90, width: 20, banking: 16 });
  const rig = (paint: string, accent: string, number: number, sponsor: string): Rig => ({
    ...parts.carRig, body: parts.stockcar({ paint, accent, number, sponsor, dirt: 0.45 }), ...(parts.wheel() ? { wheel: parts.wheel() } : {}),
  });

  // The race: two abreast, 77 last. It runs faster (it has the car today) and works up the middle.
  const cars = FIELD.map(([id, paint, accent, number, sponsor], k) => ({
    id, rig: rig(paint, accent, number, sponsor),
    start: { s: 120 - Math.floor(k / 2) * 10, lane: k % 2 === 0 ? 3 : -3 },
    pace: (id === "car-77" ? [[0, PACE77], [35, PACE77 + 0.4]] : [[0, 60 - k * 0.12], [20, 61 - k * 0.1], [35, 60.5 - k * 0.1]]) as [number, number][],
    ...(id === "car-77" ? { lane: [[0, -3], [3, 0], [12, -1], [20, 0.5], [28, -2]] as [number, number][] } : {}),
  }));
  const r = race(track, cars, [
    pass("car-77", "car-66", { at: 2.5, side: "left" }),
    pass("car-77", "car-30", { at: 5.0 }),
    bump("car-8", "car-22", { at: 17.5, strength: 1.2 }),
    skid("car-51", { at: 21.0, angle: 28, duration: 2.2 }),
    pass("car-77", "car-14", { at: 27.5, side: "left" }),
  ]);

  // ---- the edit ----
  const carAt = (id: string, t: number, up = 0.7): V3 => { const c = r.state(id, t); return [c.position[0], c.position[1] + up, c.position[2]]; };
  // Beside a car, moving with it: a tracking shot from a camera car in the next lane.
  const alongside = (id: string, side: number, back = 1.5, height = 1.1, fov = 34): Shot => ({
    ...lookFrom(
      (t) => { const c = r.state(id, t); const p = track.at(c.s - back, c.lane + side); return [p.position[0], p.position[1] + height, p.position[2]]; },
      (t) => carAt(id, t, 0.6), fov),
    subject: id,
  });
  // A helicopter over the infield: it trails `id` from the track's middle side and sinks toward
  // it, so the pack is seen against the crowded front of the grandstand (outside the oval).
  const aerial = (id: string, from: number, to: number): Shot => ({
    ...lookFrom(
      (t) => {
        const u = Math.min(1, Math.max(0, (t - from) / (to - from))), e = u * u * (3 - 2 * u);
        const c = r.state(id, t).position, k = 0.5 - 0.18 * e;
        return [c[0] * k, 105 - 60 * e, c[2] * k];
      },
      (t) => carAt(id, t, 0), 32),
  });   // (a wide establishing shot: about the place, not one car)
  // In the booth: a camera on the open side of the room, looking at the announcer, the track
  // behind him through the window. (Booth space: +Z away from the track.)
  const bp = parts.boothPlace(track);
  const inBooth = (side: number, back: number, fov: number): Shot => {
    const f = (bp.facing * Math.PI) / 180;
    const local = (x: number, y: number, z: number): V3 => [bp.seat[0] + x * Math.cos(f) + z * Math.sin(f), bp.seat[1] + y, bp.seat[2] - x * Math.sin(f) + z * Math.cos(f)];
    const eye = local(side, 1.22, back), head = local(0, 1.12, 0);
    return { ...lookFrom((t) => [eye[0] + 0.012 * Math.sin(t * 0.7), eye[1] + 0.008 * Math.sin(t * 1.1 + 1), eye[2]], () => head, fov), subject: "announcer.head" };
  };
  const edit = cameras([
    [0, aerial("car-14", 0, 4.5)],
    [4.5, trackside(r, "car-22", { when: 6, out: 2, height: 0.9, ahead: 70, fov: 16 })],
    [7.0, chase(r, "car-77", { behind: 9, height: 2.2, lead: 8, fov: 38 })],
    [9.0, inBooth(0.35, 1.7, 32)],
    [12.2, alongside("car-77", 4.2, -3.5, 1.3)],
    [15.0, onboard(r, "car-77", { offset: [0, 1.0, 2.55], fov: 58 })],
    [17.2, chase(r, "car-8", { behind: 8, height: 1.6, side: 1.2, fov: 40 })],
    [20.4, trackside(r, "car-51", { when: 21.8, out: -6, height: 9, ahead: 30, fov: 30 })],
    [23.5, chase(r, "car-77", { behind: 9, height: 2.2, lead: 8, fov: 38 })],
    [27.5, trackside(r, "car-77", { when: 29.5, out: 3, height: 0.7, ahead: 60, fov: 18 })],
    [30.0, inBooth(-0.4, 1.9, 40)],
    [33.0, aerial("car-77", 33, 35)],
  ]);

  // ---- the world ----
  const pano = parts.sky();
  const daylight = environment(pano, { intensity: parts.skyIntensity, id: "daylight" });
  const scenery = [
    ...parts.landscape(track),
    trackSurface(track, { id: "track", apron: 6, color: "#2a2a2c", ...(parts.asphalt(track) ? { shader: parts.asphalt(track) } : {}) }),
    ...parts.outerWall(track), ...parts.catchFence(track), ...parts.innerWall(track), ...parts.pitRoad(track),
    ...parts.grandstands(track, { eyeAt: edit.eyeAt }),
    ...parts.booth(track),
    ...parts.announcer(track, [{ voice: parts.lines.line1, start: LINE1 }, { voice: parts.lines.line2, start: LINE2 }]),
  ];
  const race3d = stage([...scenery, ...r.objects], {
    id: "race", render: "pathtrace", quality: "fast", samples: 128, bounces: 5, shutter: 0.5,
    sun: { ...parts.sun(), size: 0.55 },
    environment: daylight, backdrop: true, ground: false,
    ...(parts.atmosphere() ? { fog: parts.atmosphere() } : {}),
    tonemap: false,
    camera: { ...edit, aperture: 4 },
  });

  // ---- the film look: bloom, a filmic curve, a grade, the lens's falloff, grain ----
  const toned = tonemap(bloom(race3d, { threshold: 1.8, radius: 50, strength: 0.3, id: "glow" }), { id: "toned", exposure: key(
    [0, OUTSIDE], [9.0, BOOTH, "step"], [12.2, OUTSIDE, "step"], [30.0, BOOTH, "step"], [33.0, OUTSIDE, "step"]) });
  return image(wgsl`
var src: texture_2d<f32>;
fn grain(px: vec2f, seed: f32) -> f32 {
    let q = px / 1.6;
    let i = floor(q);
    let f = q - i;
    let s = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i + seed), hash21(i + vec2f(1.0, 0.0) + seed), s.x), mix(hash21(i + vec2f(0.0, 1.0) + seed), hash21(i + vec2f(1.0, 1.0) + seed), s.x), s.y) * 2.0 - 1.0;
}
fn image(uv: vec2f) -> vec4f {
    // A touch of lateral color at the edges, as a real lens has.
    let d = uv - vec2f(0.5);
    var c = vec3f(sample(src, uv - d * 0.0016).r, sample(src, uv).g, sample(src, uv + d * 0.0016).b);
    let l = luma(c);
    c = mix(c * vec3f(0.95, 1.0, 1.06), c * vec3f(1.06, 1.0, 0.9), smoothstep(0.05, 0.6, l));
    c *= mix(1.0, 0.72, smoothstep(0.4, 0.9, length(d * vec2f(1.0, 0.8)) * 1.6));
    let px = uv * sw.resolution;
    let seed = f32(sw.frame % 997u) * 13.7;
    let n = grain(px, seed) * 0.8 + grain(px * 0.5, seed + 3.1) * 0.5;
    c = max(c + vec3f(n * (0.011 * sqrt(clamp(l * (1.0 - l) * 4.0, 0.0, 1.0)) + 0.003)), vec3f(0.0));
    return vec4f(c, 1.0);
}`, { id: "graded", bind: { src: toned } });
});

// A battle for the lead, cut like a TV broadcast: the red #26 tows up behind the blue #17 down a
// long straight, pulls out on the left and goes by before the braking zone into Turn 1.
// One race, simulated once; five broadcast cameras film it; the graphics come from the same race
// (the order swaps on the tower when the red car is really ahead). Original cars and series: no
// real team, driver or sponsor marks. No sound.
//   sw race examples/f1/battle.ts      positions, gaps and speeds at every cut
//   sw review examples/f1/battle.ts    strips around every cut
import {
  box, cameras, chase, environment, image, key, lookFrom, onboard, over, pass, race, rect, stage, standStructure, stands,
  paint, text, trackFrom, trackSurface, trackside, vector, video, wgsl, type Rig, type VectorItem,
} from "scenewright/std";
import f1car, { f1Wheel } from "./elements/f1car.ts";
import spectator from "../race/elements/spectator.ts";

const W = 1920, H = 1080, DURATION = 15;
const RED_ID = "car-26", BLUE_ID = "car-17";
const RED = "#c3121e", BLUE = "#1546c4";

export default video({ size: [W, H], fps: 30, duration: DURATION }, () => {
  // ---------------------------------------------------------------- the circuit
  // A 1.35 km main straight (along +X), then Turn 1, a long right-hander, and back round.
  const track = trackFrom([[-700, 0], [650, 0], [725, -45], [735, -150], [660, -215], [-650, -215], [-735, -150], [-730, -55]], { id: "circuit", width: 14 });

  // ---------------------------------------------------------------- the race
  const rig = (accent: string, number: string): Rig => ({
    body: f1car({ accent, number, wheels: false, lint: false } as never),
    wheel: f1Wheel(), wheelbase: 3.4, wheelTrack: 1.58, wheelRadius: 0.36, wheelWidth: 0.34,
    rideHeight: 0.03, length: 5.85, width: 1.9, lean: 0.04, brake: 45, power: 12,
  });
  // Speeds in m/s: ~300 km/h at the top of the straight, braking hard (about 4 g) into Turn 1.
  const r = race(track, [
    { id: BLUE_ID, rig: rig(BLUE, "17"), start: { s: 300, lane: -1.5 }, pace: [[0, 80], [11.6, 84], [12.5, 36], [15, 44]] },
    { id: RED_ID, rig: rig(RED, "26"), start: { s: 286, lane: -1.5 }, pace: [[0, 83], [4, 89], [9.0, 89], [10.0, 85], [11.6, 85], [12.5, 36], [15, 45]] },
  ], [pass(RED_ID, BLUE_ID, { at: 4.6, side: "left" })]);
  // When the red car is really ahead (for the tower and the banner).
  let swap = DURATION;
  for (let t = 0; t < DURATION; t += 1 / 60) if (r.order(t)[0] === RED_ID) { swap = t; break; }

  // ---------------------------------------------------------------- the world
  const asphalt = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let width = ${(track.width + 2 * 3).toFixed(1)};
    let across = pt.uv.x * width;
    let along = pt.uv.y;
    // Aggregate grain, a darker rubbered racing line, white edge lines, red-white kerbs at the turns.
    let g = 0.6 * noise2(vec2f(across * 9.0, along * 9.0)) + 0.4 * noise2(vec2f(across * 0.8, along * 0.08));
    var c = vec3f(0.085, 0.085, 0.09) * (0.8 + 0.4 * g);
    let line = exp(-pow((across - width * 0.5 + 1.5) / 2.2, 2.0));
    c *= 1.0 - 0.28 * line;
    let edge = step(abs(across - 3.0), 0.1) + step(abs(across - (width - 3.0)), 0.1);
    c = mix(c, vec3f(0.82), clamp(edge, 0.0, 1.0));
    let kerbZone = step(${1330}.0, along) * step(along, ${1620}.0);
    let kerb = (1.0 - step(1.8, across)) + step(width - 1.8, across);
    let stripe = step(0.5, fract(along / 2.0));
    c = mix(c, mix(vec3f(0.75, 0.04, 0.04), vec3f(0.85), stripe), kerb * kerbZone);
    s.color = c;
    s.roughness = 0.82 - 0.12 * line;
    return s;
}`;
  const tarmac = trackSurface(track, { id: "track", apron: 3, color: "#222222", shader: asphalt, lint: false });
  const grass = box({
    id: "grass", size: [3000, 0.02, 3000], position: [0, -0.04, -100], color: "#3f6b2e", material: "matte", lint: false,
    shader: wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let n = noise2(pt.world.xz * 0.15) * 0.6 + noise2(pt.world.xz * 2.0) * 0.4;
    // Mowing stripes, as at a circuit.
    let stripe = step(0.5, fract(pt.world.x / 12.0));
    s.color = vec3f(0.07, 0.13, 0.045) * (0.8 + 0.35 * n) * (0.92 + 0.12 * stripe);
    s.roughness = 0.95;
    return s;
}`,
  });
  // Concrete walls along the main straight, painted in plain blocks of colour (no marks), and a
  // catch fence of posts above the outside wall.
  const wallShader = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let panel = floor(pt.world.x / 24.0);
    let k = fract(sin(panel * 12.9898) * 43758.5453);
    var c = select(vec3f(0.78, 0.78, 0.76), select(vec3f(0.06, 0.12, 0.3), vec3f(0.42, 0.03, 0.04), k > 0.66), k > 0.33);
    let top = smoothstep(0.85, 0.9, pt.world.y);
    c = mix(c, vec3f(0.85, 0.85, 0.83), top);
    s.color = c * (0.9 + 0.1 * noise2(pt.world.xy * 3.0));
    s.roughness = 0.7;
    return s;
}`;
  const walls = [-1, 1].map((side) => box({ id: `wall-${side < 0 ? "in" : "out"}`, size: [1360, 1.0, 0.4], position: [-25, 0.5, side * 15.5], color: "#cccccc", shader: wallShader, lint: false }));
  const post = box({ size: [0.1, 4.2, 0.1], color: "#5a5d62", material: "metal" });
  const fence = paint(Array.from({ length: 340 }, (_, i) => ({ pos: [-700 + i * 4, 0, -15.9] as [number, number, number] })), [post], { id: "fence" });
  // A grandstand along the outside of the straight, full.
  const seating = { out: 9.5, tiers: 12, from: 380, to: 1080 };
  const people = [spectator({ shirt: "#c44a3a" }), spectator({ shirt: "#2f5fa8" }), spectator({ shirt: "#e8e2d4" }), spectator({ shirt: "#e0c33a" }), spectator({ shirt: "#202020" })];
  const crowd = paint(stands(track, { ...seating, spacing: 0.6 }), people, { id: "crowd", tints: ["#ffffff", "#e8d8c8", "#d8c8b8", "#f0f0ff"], bob: { height: 0.04, rate: 1.6 } });
  const grandstand = standStructure(track, { ...seating, id: "grandstand", lint: false });
  // Low hills on the horizon.
  const hills = [[-500, -900, 900, 60], [400, -1100, 1300, 90], [1200, 600, 900, 70], [-1300, 500, 1100, 80]].map(([x, z, w, h], i) =>
    box({ id: `hill-${i}`, size: [w, h, 300], position: [x, h / 2 - 20, z], radius: 40, color: "#4d6a45", material: "matte", lint: false }));

  // The sky: a clear afternoon, hazy toward the horizon, with the sun.
  const sky = image(wgsl`
fn image(uv: vec2f) -> vec4f {
    let lon = (uv.x - 0.5) * 6.2831853;
    let lat = uv.y * 3.14159265;
    let d = vec3f(sin(lon) * sin(lat), cos(lat), cos(lon) * sin(lat));
    let up = max(d.y, 0.0);
    var c = mix(vec3f(0.62, 0.7, 0.8), vec3f(0.16, 0.32, 0.66), pow(up, 0.45)) * 0.9;
    let sun = normalize(vec3f(-0.45, 0.62, 0.55));
    c += vec3f(1.0, 0.95, 0.85) * (pow(max(dot(d, sun), 0.0), 900.0) * 900.0 + pow(max(dot(d, sun), 0.0), 8.0) * 0.6);
    c = select(c, vec3f(0.25, 0.3, 0.22), d.y < -0.02);
    return vec4f(c, 1.0);
}`, { id: "sky", size: [2048, 1024] });

  // ---------------------------------------------------------------- the cameras
  const both = (t: number): number[] => {
    const a = r.state(RED_ID, t).position, b = r.state(BLUE_ID, t).position;
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  };
  const edit = cameras([
    // 1. A long lens far down the straight: the pair coming at us, compressed, the red car tucked in.
    [0, trackside(r, BLUE_ID, { when: 2.4, out: -12, height: 2.4, ahead: 115, fov: 6.5, aim: 0.6 })],
    // 2. The red car's onboard camera (above the airbox): the blue gearbox getting bigger.
    [3.0, onboard(r, RED_ID, { offset: [0, 1.04, -0.3], look: 40, fov: 62 })],
    // 3. A helicopter alongside, high: the red car pulls out and draws level.
    [6.2, { ...lookFrom((t) => { const m = both(t); return [m[0] - 18, 34, m[2] + 62]; }, (t) => { const m = both(t); return [m[0] + 4, 0.5, m[2]]; }, 17), subject: RED_ID }],
    // 4. Trackside at the braking zone, panning: red ahead now, both on the brakes.
    [9.4, trackside(r, RED_ID, { when: 11.4, out: 9, height: 2.2, ahead: 25, fov: 13 })],
    // 5. Behind, into Turn 1: the new leader and the car it passed.
    [12.0, chase(r, BLUE_ID, { behind: 16, height: 3.2, lead: 30, fov: 34 })],
  ]);

  const shot = stage([grass, tarmac, ...walls, ...fence, grandstand, ...crowd, ...hills, ...r.objects], {
    id: "race", render: "pathtrace", samples: 64, bounces: 4,
    environment: environment(sky), backdrop: true, ground: false,
    sun: { azimuth: -39, elevation: 38, intensity: 3.2, color: "#fff2dc", size: 0.6 },
    camera: { ...edit, aperture: 0 }, exposure: 1.0,
  });

  // ---------------------------------------------------------------- broadcast graphics
  // (An original look: dark translucent panels, team colour bars, white type.)
  const font = "Helvetica Neue";
  const panel = "#101318";
  const g: VectorItem[] = [];
  // Items fade together by their own opacity times the keys (a group would re-place them).
  type K = [number, number, string?];
  const fading = (items: VectorItem[], keys: K[], offset?: ReturnType<typeof key>) => items.map((it) => {
    const own = typeof it.opacity === "number" ? (it.opacity as number) : 1;
    return { ...it, opacity: key(...(keys.map(([t, v, e]) => (e ? [t, v * own, e] : [t, v * own])) as never[])), ...(offset ? { offset } : {}) } as VectorItem;
  });
  // Live bug, top right.
  g.push(rect({ at: [W - 230, 44], size: [186, 44], radius: 4, color: panel, opacity: 0.86 }));
  g.push(rect({ at: [W - 216, 60], size: [12, 12], radius: 6, color: "#e8302f" }));
  g.push(text("LIVE  GP", { at: [W - 196, 52], size: 24, weight: 700, color: "#ffffff", font }));
  // Timing tower, top left: lap, then the two cars; they trade places at the swap.
  const towerX = 44, towerY = 44, rowH = 46;
  g.push(rect({ at: [towerX, towerY], size: [300, 44], radius: 4, color: panel, opacity: 0.9 }));
  g.push(text("LAP 37 / 52", { at: [towerX + 16, towerY + 9], size: 24, weight: 700, color: "#ffffff", font }));
  const row = (pos: number, code: string, colour: string, gap: string, y: number) => [
    rect({ at: [towerX, y], size: [300, rowH - 4], radius: 3, color: panel, opacity: 0.82 }),
    text(String(pos), { at: [towerX + 14, y + 8], size: 24, weight: 700, color: "#ffffff", font }),
    rect({ at: [towerX + 44, y + 9], size: [6, 24], color: colour }),
    text(code, { at: [towerX + 62, y + 8], size: 24, weight: 700, color: "#ffffff", font }),
    text(gap, { at: [towerX + 284, y + 10], anchor: "top-right", size: 20, color: "#c9cdd4", font }),
  ];
  const y1 = towerY + 48, y2 = y1 + rowH;
  g.push(...fading([...row(1, "KOR", BLUE, "LEADER", y1), ...row(2, "VAL", RED, "+0.284", y2)], [[0, 1], [swap, 0, "step"]]));
  g.push(...fading([...row(1, "VAL", RED, "LEADER", y1), ...row(2, "KOR", BLUE, "+0.157", y2)], [[0, 0], [swap, 1, "step"]]));
  // A flash on the leader's row as the places change.
  g.push(rect({ at: [towerX, y1], size: [300, rowH - 4], radius: 3, color: "#ffffff", opacity: key([0, 0], [swap, 0.55, "step"], [swap + 0.5, 0]) }));

  // Lower third over the opening shot: the battle.
  const lower = (from: number, to: number, items: VectorItem[]) => fading(items, [[0, 0], [from, 0], [from + 0.25, 1], [to - 0.25, 1], [to, 0]], key([0, [0, 12]], [from, [0, 12]], [from + 0.3, [0, 0], "outCubic"]));
  g.push(...lower(0.4, 2.9, [
    rect({ at: [120, H - 190], size: [700, 104], radius: 4, color: panel, opacity: 0.88 }),
    rect({ at: [120, H - 190], size: [8, 104], color: "#ffffff" }),
    text("BATTLE FOR THE LEAD", { at: [150, H - 176], size: 34, weight: 800, color: "#ffffff", font }),
    rect({ at: [150, H - 124], size: [6, 24], color: BLUE }),
    text("T. KORVEN  #17", { at: [166, H - 126], size: 24, color: "#dfe3ea", font }),
    rect({ at: [400, H - 124], size: [6, 24], color: RED }),
    text("M. VALLE  #26", { at: [416, H - 126], size: 24, color: "#dfe3ea", font }),
    text("GAP  0.284s", { at: [790, H - 126], anchor: "top-right", size: 24, weight: 700, color: "#ffffff", font }),
  ]));

  // Onboard telemetry for the red car: speed, gear, and the overtaking flap open.
  const kmh = (t: number) => Math.round(r.state(RED_ID, t).speed * 3.6);
  // Updated five times a second, each reading shown until the next different one.
  const runs: { label: string; from: number; to: number }[] = [];
  for (let t = 3.0; t < 6.2 - 1e-6; t += 0.2) {
    const label = String(kmh(t));
    if (runs.length && runs[runs.length - 1].label === label) runs[runs.length - 1].to = Math.min(6.2, t + 0.2);
    else runs.push({ label, from: t, to: Math.min(6.2, t + 0.2) });
  }
  const speeds = runs.map(({ label, from, to }) => text(label, { at: [W / 2 + 40, H - 150], anchor: "top-right", size: 56, weight: 800, color: "#ffffff", font, opacity: key([0, 0], [from, 1, "step"], [to, 0, "step"]) }));
  g.push(...fading([
    rect({ at: [W / 2 - 200, H - 170], size: [400, 100], radius: 6, color: panel, opacity: 0.85 }),
    rect({ at: [W / 2 - 200, H - 170], size: [400, 6], color: RED }),
    text("KM/H", { at: [W / 2 + 50, H - 128], size: 20, color: "#aab0b8", font }),
    text("8", { at: [W / 2 - 150, H - 150], size: 56, weight: 800, color: "#ffffff", font }),
    text("GEAR", { at: [W / 2 - 116, H - 128], size: 20, color: "#aab0b8", font }),
    rect({ at: [W / 2 + 118, H - 146], size: [64, 30], radius: 3, color: "#2fbf5a", opacity: key([0, 0], [4.1, 1, "step"]) }),
    text("DRS", { at: [W / 2 + 150, H - 143], anchor: "top", size: 22, weight: 800, color: "#ffffff", font }),
  ], [[0, 0], [3.0, 1, "step"], [6.2, 0, "step"]]));
  g.push(...speeds);
  g.push(text("ONBOARD  VALLE", { at: [W / 2, H - 205], anchor: "top", size: 22, weight: 700, color: "#ffffff", font, opacity: key([0, 0], [3.0, 1, "step"], [6.2, 0, "step"]) }));

  // The overtake banner, once it is done.
  g.push(...lower(swap + 0.4, Math.min(DURATION, swap + 4.2), [
    rect({ at: [120, H - 190], size: [620, 104], radius: 4, color: panel, opacity: 0.9 }),
    rect({ at: [120, H - 190], size: [8, 104], color: RED }),
    text("OVERTAKE", { at: [150, H - 176], size: 34, weight: 800, color: "#ffffff", font }),
    text("VALLE TAKES THE LEAD FROM KORVEN", { at: [150, H - 126], size: 24, color: "#dfe3ea", font }),
  ]));

  // The finish of a broadcast picture: a touch of contrast and a gentle vignette.
  const graded = image(wgsl`
var src: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    var c = sample(src, uv).rgb;
    c = (c - 0.5) * 1.06 + 0.5;
    c *= mix(1.0, 0.86, smoothstep(0.45, 0.95, distance(uv, vec2f(0.5))));
    return vec4f(max(c, vec3f(0.0)), 1.0);
}`, { id: "graded", bind: { src: shot } });
  return over(graded, vector(g, { id: "graphics" }), { id: "broadcast" });
});

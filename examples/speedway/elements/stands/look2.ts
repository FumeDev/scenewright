// Test film for the grandstands: the banked oval with its stands, seen from the track and from far.
import { box, cameras, log, image, lookFrom, oval, over, stage, trackSurface, video, wgsl } from "scenewright/std";
import { grandstands, stats } from "./stands.ts";

export default video({ size: [1280, 720], fps: 30, duration: 15 }, () => {
  const track = oval({ id: "speedway", straight: 260, radius: 90, width: 20, banking: 16 });
  const asphalt = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    s.color = vec3f(0.10, 0.10, 0.105) * (0.85 + 0.3 * noise2(pt.uv * vec2f(30.0, 0.6)));
    s.roughness = 0.8;
    return s;
}`;
  const surface = trackSurface(track, { id: "track", color: "#222222", shader: asphalt });
  const ground = box({ id: "ground", size: [2000, 0.02, 2000], position: [0, -0.05, 0], color: "#4c7a3a", material: "matte", lint: false });
  const p = (s: number, lane: number, y: number): [number, number, number] => { const q = track.at(s, lane); return [q.position[0], y, q.position[2]]; };
  const edit = cameras([
    [0, lookFrom(p(-150, -45, 14), p(-108, -38, 8), 50)],      // the start end, from beyond it
    [3, lookFrom(p(-120, -80, 26), p(-100, -40, 10), 50)],     // the start end, from behind
    [6, lookFrom(p(370, 5, 5), p(375, -30, 8), 55)],           // the other end, from the track
    [9, lookFrom(p(130, -100, 30), p(130, -40, 14), 50)],      // behind: the rear wall
    [12, lookFrom(p(130, -2, 3), p(150, -34, 18), 70)],        // the start/finish from the track
  ]);
  const crowd = grandstands(track, { eyeAt: edit.eyeAt });
  const scene = stage([ground, surface, ...crowd], {
    id: "look", lighting: "sunset", sun: { azimuth: 50, elevation: 35, intensity: 2.2 },
    camera: { ...edit, fov: 45 }, shadows: true,
  });
  const sky = image(wgsl`fn image(uv: vec2f) -> vec4f {
    let c = mix(vec3f(0.95, 0.72, 0.5), vec3f(0.32, 0.5, 0.82), smoothstep(0.15, 0.75, 1.0 - uv.y));
    return vec4f(c, 1.0);
  }`, { id: "sky" });
  log(`stands: ${stats.seats} seats, ${stats.people} people, ${stats.triangles} unique triangles`);
  return over(sky, scene, { id: "final" });
});

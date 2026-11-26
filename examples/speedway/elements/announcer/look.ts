// Test film: Gus in his booth, saying line 1, on a close camera. Outside the window, a stand-in
// for the speedway (grass, a straight of track, a grandstand) so the window has something to show.
import { orbit, sheet, box, stage, video, wgsl } from "scenewright/std";
import { announcer } from "./announcer.ts";
import { booth, seat } from "./booth.ts";

export default video({ size: [1920, 1080], fps: 24, duration: 6 }, () => {
  const at: [number, number, number] = [0, 0, 0];
  const set = booth({ at });
  const cam: [number, number, number] = [0.12, 1.2, 0.75];
  const gus = announcer({ at: seat(at), voice: "./line1.m4a", start: 1.0, look: (t) => (t < 0.45 ? [0.6, 0.95, 0.0] : t > 4.6 && t < 5.3 ? [-1.2, 1.5, -0.2] : cam) });

  // Outside: the ground 9 m below the booth, a straight of track 40 m away, a stand across it.
  const outside = sheet({ id: "outside.ground", size: [600, 600], position: [0, -9, -100], color: "#4d6b34", castShadow: false, lint: false, shader: wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let z = pt.world.z;
    let track = step(-70.0, z) * step(z, -48.0);
    let line = step(abs(z + 50.0), 0.25) + step(abs(z + 68.0), 0.25);
    s.color = mix(vec3f(0.07, 0.13, 0.04) * (0.8 + 0.4 * noise2(pt.world.xz * 0.3)), vec3f(0.05, 0.05, 0.055), track);
    s.color = mix(s.color, vec3f(0.8), line);
    s.roughness = 0.9;
    return s;
}` });
  const stand = box({ id: "outside.stand", size: [260, 22, 30], position: [0, 2, -110], color: "#8a8f99", castShadow: false, lint: false, rotate: [0, 0, 0] });
  const roof = box({ id: "outside.roof", size: [260, 1.5, 34], position: [0, 14, -108], color: "#d8dde4", castShadow: false, lint: false });

  return stage([...set, ...gus, outside, stand, roof], {
    id: "shot", render: "pathtrace", samples: 64, bounces: 6,
    ground: false, backdrop: true,
    lighting: "studio", sun: { azimuth: 200, elevation: 32, intensity: 2.2 },
    ambient: { sky: "#9cc3f0", ground: "#5a6a48", intensity: 1 },
    camera: orbit({ target: [0, 1.13, -0.52], distance: 1.25, azimuth: 6, elevation: 2, fov: 30, focus: 1.25, blur: 0.02 }),
  });
});

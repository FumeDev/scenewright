// One film, one set of geometry. The orbit, cast shadows, scan and locator
// all use the same native animation and camera, even behind the center sphere.
import { key, video, wgsl } from "scenewright";
import { material, studio } from "scenewright/author";

export default video({ size: [960, 540], fps: 30, duration: 6 }, () => {
  const s = studio({
    render: { lens: { vignette: .44, grain: .045 } },
    world: {
      lighting: "studio", ground: false, background: "#142736",
      sun: { azimuth: -48, elevation: 41, intensity: 1.35 },
      ambient: { sky: "#dae8ff", ground: "#a59f90", intensity: .48 },
    },
    materials: {
      brass: material.brushedBrass({ weathering: .18 }),
      blue: material.enamel({ color: [.02,.11,.18] }),
    },
  });
  s.plane("table", { size: [60,60], position: [0,0,0], castShadow: false,
    material: material.slate({ color: [.023,.031,.048], aggregateSize: .007 }) });
  s.cylinder("base", { height: .1, radius: .48, position: [0,.05,0], material: "blue" });
  const inlay = s.cylinder("inlay", { height: .012, radius: .45, position: [0,.106,0], material: "brass" });
  s.cylinder("post", { height: .328, radius: .04, position: [0,.276,0], material: "brass" });
  // The moving marker sits on the circular guide by design.
  s.group("dial", { position: [0,.74,0], rotation: [-24,5,-12], check: false });
  const globe = s.sphere("dial/globe", { radius: .3, position: [0,0,0], material: "blue" });
  s.torus("dial/band", { radius: .30, tube: .006, position: [0,0,0], material: "brass" });
  s.torus("dial/guide", { radius: .64, tube: .012, position: [0,0,0], material: "brass" });
  s.group("dial/turn", { rotation: key([0,[0,-45,0]], [6,[0,315,0]]) });
  const marker = s.sphere("dial/turn/marker", { radius: .064, position: [.64,0,0], material: material.enamel() });
  s.camera("main", { target: [0,.48,0], distance: 3.35, fov: 29, elevation: 21, azimuth: key([0,-20], [6,26]) });

  const shot = s.frame();
  return shot.effect(wgsl`
fn image(uv: vec2f, t: f32) -> vec4f {
    let id = sw_id(uv);
    let body = sw_color(uv);
    var rgb = body.rgb;
    if (id == ${shot.id(inlay)}u) {
        // Registration marks belong to the brass base, even as the view moves.
        let p = (sw_point(uv) - sw_center(id)).xz;
        let r = length(p);
        let phase = atan2(p.y, p.x);
        let tick = smoothstep(.89, .99, cos(phase * 48.0));
        let inner = select(.386, .353, cos(phase * 12.0) > .91);
        let marks = tick * smoothstep(inner, inner + .009, r) * (1.0 - smoothstep(.423, .433, r));
        rgb *= 1.0 - marks * .78;
    }
    if (id == ${shot.id(globe)}u) {
        // A traveling latitude on the visible surface, measured in world meters.
        let y = sw_point(uv).y - sw_center(id).y - 0.27 * sin(2.0944 * t);
        rgb += vec3f(.2, .7, .93) * exp(-abs(y) * 155.0);
    }
    let marker = ${shot.id(marker)}u;
    let at = sw_project(sw_center(marker));
    let delta = (uv - at.xy) * sw.resolution;
    let extent = sw_size(marker).x * .5;
    let edge = sw_project(sw_center(marker) + vec3f(0.0, extent, 0.0));
    let radius = 10.0 + length((at.xy - edge.xy) * sw.resolution);
    let ring = 1.0 - smoothstep(.6, 1.9, abs(length(delta) - radius));
    if (sw_depth(uv) > at.z - extent) { rgb += vec3f(1.0, .54, .16) * ring; }
    return vec4f(rgb, body.a);
}`);
});

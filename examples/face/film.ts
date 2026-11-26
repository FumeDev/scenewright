// Pebble: an original little character — a round, stone-smooth creature — saying one line.
// Tests the face tools: the mouth and brows are blend shapes (morph), the eyes look (gaze), the
// lids blink (blinks), and the mouth follows a recorded voice (voice + lipsync).
import {
  audio, blinks, customMesh, gaze, key, lipsync, morph, orbit, sphere, stage, video, voice, wgsl, type Mesh,
} from "scenewright/std";

type V3 = [number, number, number];

/** A sphere-like mesh (u around, v down), squashed to `size` radii, centered on the origin. */
function blob(size: V3, segments = 64, rings = 40): Mesh {
  const positions: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const phi = (j / rings) * Math.PI;
    for (let i = 0; i <= segments; i++) {
      const th = (i / segments) * Math.PI * 2;
      positions.push([Math.sin(phi) * Math.sin(th) * size[0], Math.cos(phi) * size[1], Math.sin(phi) * Math.cos(th) * size[2]]);
      uvs.push([i / segments, j / rings]);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segments; i++) {
    const a = j * (segments + 1) + i, b = a + 1, c = a + segments + 1, d = c + 1;
    indices.push(a, c, d, a, d, b);
  }
  return customMesh({ positions, indices, uvs });
}

/** A flat ellipse ring (the lips): outer radii `r`, `thick` meters wide, `depth` deep, facing +Z. */
function ring(r: [number, number], thick: number, depth: number, segments = 48): Mesh {
  const positions: V3[] = [], indices: number[] = [];
  // Four loops: outer front, inner front, inner back, outer back.
  const loops: [number, number][] = [[1, 0], [1 - thick / r[0], depth * 0.4], [1 - thick / r[0], -depth], [1, -depth * 0.6]];
  for (const [k, z] of loops) for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions.push([Math.cos(a) * r[0] * k, Math.sin(a) * r[1] * k, z]);
  }
  for (let l = 0; l < loops.length; l++) for (let i = 0; i < segments; i++) {
    const a = l * (segments + 1) + i, b = a + 1, c = ((l + 1) % loops.length) * (segments + 1) + i, d = c + 1;
    indices.push(a, b, d, a, d, c);
  }
  return customMesh({ positions, indices });
}

export default video({ size: [1280, 720], fps: 30, duration: 7 }, () => {
  audio("./media/line.m4a", { start: 0.6 });
  const v = voice("./media/line.m4a");
  const mouth = lipsync(v, { start: 0.6 });

  // Where things are: the body sits on the floor; the face looks toward +Z (the camera).
  const head: V3 = [0, 0.62, 0];
  const face = (x: number, y: number, z: number): V3 => [head[0] + x, head[1] + y, head[2] + z];
  // The body's surface: an ellipsoid of radii R around C. A face part at (x, y) sits on it,
  // `lift` meters out, tilted to lie along it.
  const R: V3 = [0.6, 0.552, 0.57], C: V3 = [0, 0.552, 0];
  const onBody = (x: number, y: number, lift: number): { at: V3; tilt: V3 } => {
    const u = x / R[0], v = (y - C[1]) / R[1];
    const z = R[2] * Math.sqrt(Math.max(0, 1 - u * u - v * v));
    const n = [x / (R[0] * R[0]), (y - C[1]) / (R[1] * R[1]), z / (R[2] * R[2])];
    const l = Math.hypot(n[0], n[1], n[2]);
    const at: V3 = [x + (n[0] / l) * lift, y + (n[1] / l) * lift, z + (n[2] / l) * lift];
    const deg = 180 / Math.PI;
    return { at, tilt: [-Math.asin(n[1] / l) * deg, Math.atan2(n[0], n[2]) * deg, 0] };
  };

  // The body: a soft, slightly flattened ball of blue-grey stone.
  const stone = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let n = 0.6 * noise3(pt.local * 9.0) + 0.4 * noise3(pt.local * 23.0);
    s.color = base.color * (0.85 + 0.3 * n);
    s.roughness = 0.55 + 0.2 * n;
    return s;
}`;
  const body = sphere({ id: "pebble", radius: 0.6, scale: [1, 0.92, 0.95], on: [0, 0], color: "#7f93a8", shader: stone, lint: false }); // (a close-up: cut off on purpose)

  // Eyes: white balls with a dark iris on their front (+Z), turned by gaze().
  const iris = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let front = normalize(pt.local).z;
    s.color = mix(vec3f(0.95, 0.94, 0.9), vec3f(0.24, 0.16, 0.08), smoothstep(0.82, 0.84, front));
    s.color = mix(s.color, vec3f(0.01), smoothstep(0.93, 0.94, front));
    s.roughness = 0.15;
    return s;
}`;
  // Pebble looks at the camera, glances aside at 3.2 s, and back.
  const look = (t: number): V3 => (t > 3.2 && t < 4.4 ? [1.4, 0.9, 2.5] : [0, 0.75, 4]);
  const eyes = [-1, 1].map((side) => {
    const c = face(side * 0.2, 0.17, 0.43);
    return sphere({ id: `pebble.eye-${side < 0 ? "l" : "r"}`, radius: 0.13, position: c, color: "#f2f0ea", shader: iris, rotate: gaze(c, look, { saccades: 1.5, seed: side + 5 }) });
  });

  // Lids: a shell around each eye. Open, its lower half is folded up inside the upper (only a
  // cap shows); a blink unfolds it down over the eye — a blend shape weighted by blinks().
  const full = blob([0.142, 0.142, 0.142], 32, 20);
  const fold = (y: number) => (y < 0.07 ? 0.07 + (0.07 - y) * 0.15 : y);
  const folded = customMesh({
    positions: Array.from({ length: full.vertices.length / 8 }, (_, i) => [full.vertices[i * 8], fold(full.vertices[i * 8 + 1]), full.vertices[i * 8 + 2]] as V3),
    indices: full.indices,
  });
  const close = (p: V3, n: V3, i: number): V3 => [0, full.vertices[i * 8 + 1] - p[1], 0];
  const blink = blinks({ every: 2.8, seed: 4, at: [0.4] });
  const lids = [-1, 1].map((side) => morph(folded, { close }, { close: blink }, {
    id: `pebble.lid-${side < 0 ? "l" : "r"}`, position: face(side * 0.2, 0.17, 0.43), color: "#71859a", shader: stone,
  }));

  // Brows: little arches that lift when Pebble is surprised (the start) and knit when thinking.
  const browMesh = blob([0.11, 0.022, 0.03], 24, 10);
  const brows = [-1, 1].map((side) => morph(browMesh, {
    raise: (p) => [0, 0.03 + 0.012 * (1 - Math.abs(p[0]) / 0.11), 0],
    knit: (p) => [0, -0.025 * Math.max(0, -side * p[0] / 0.11), 0],
  }, {
    raise: key([0, 0], [0.7, 1, "outBack"], [1.6, 0.2, "inOutSine"], [5.4, 0.3], [5.9, 0.9, "outBack"]),
    knit: key([0, 0], [2.6, 0], [3.0, 1, "inOutSine"], [3.9, 1], [4.3, 0, "inOutSine"]),
  }, (() => {
    const b = onBody(side * 0.2, head[1] + 0.33, 0.012);
    return { id: `pebble.brow-${side < 0 ? "l" : "r"}`, position: b.at, rotate: [b.tilt[0], b.tilt[1], side * -6] as V3, color: "#3d4a57" };
  })()));

  // Mouth: lips (a ring) and the dark inside, both blend shapes driven by the voice.
  const lipsMesh = ring([0.12, 0.035], 0.028, 0.03);
  const shapes = {
    // (In proportion to how far up or down the ring a point is: the corners stay, nothing tears.)
    open: (p: V3): V3 => [0, p[1] < 0 ? 0.09 * (p[1] / 0.035) : 0.015 * (p[1] / 0.035), 0],
    wide: (p: V3): V3 => [p[0] * 0.35, p[1] * -0.3, 0],
    round: (p: V3): V3 => [-p[0] * 0.45, p[1] * 0.5, 0.025],
    closed: (p: V3): V3 => [0, -p[1] * 0.85, 0],
  };
  const m1 = onBody(0, head[1] - 0.12, 0.012), m2 = onBody(0, head[1] - 0.12, 0.006);
  const lips = morph(lipsMesh, shapes, mouth, { id: "pebble.lips", position: m1.at, rotate: m1.tilt, color: "#5a3c44" });
  const inside = morph(blob([0.1, 0.03, 0.01], 32, 12), {
    open: (p) => [0, p[1] < 0 ? 0.085 * (p[1] / 0.03) : 0.012 * (p[1] / 0.03), 0],
    wide: (p) => [p[0] * 0.35, -p[1] * 0.3, 0],
    round: (p) => [-p[0] * 0.45, p[1] * 0.4, 0],
    closed: (p) => [0, -p[1] * 0.9, 0],
  }, mouth, { id: "pebble.mouth", position: m2.at, rotate: m2.tilt, color: "#1a0d10" });

  return stage([body, ...eyes, ...lids, ...brows, lips, inside], {
    id: "shot", render: "pathtrace", quality: "fast", samples: 128, lighting: "soft",
    ground: { color: "#d8cfc0" }, backdrop: true,
    camera: orbit({ target: [0, 0.62, 0], distance: 2.2, azimuth: 8, elevation: 6, fov: 32, aperture: 2.8 }),
  });
});

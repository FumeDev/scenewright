// The room itself: oak floor, plaster walls and ceiling, white skirting, and one tall window in
// the left wall (x = −2) that the sun comes through. Built in its own space: the floor is at
// y = 0, the room is centered on x = z = 0. Interior 4 × 4 m, 2.7 m high; walls 12 cm thick.
import { box, element, sheet } from "scenewright/std";
import { oakFloor, plaster, satinPaint } from "../materials.ts";

export const ROOM = { half: 2, height: 2.7, wall: 0.12, window: { z0: -1.35, z1: 0.15, y0: 0.82, y1: 2.32 } };

export default element({
  name: "room",
  size: [4.24, 2.82, 4.24],
  about: "a 4 × 4 m room, 2.7 m high, with a tall window in the −x wall; `walls` and `trim` set the colors",
}, (o: { walls?: string; trim?: string }) => {
  const { half: h, height: H, wall: t, window: win } = ROOM;
  const walls = plaster(o.walls ?? "#e6dccb");
  const trim = satinPaint(o.trim ?? "#f1ede4");
  const W = (size: [number, number, number], position: [number, number, number]) => box({ size, position, color: o.walls ?? "#e6dccb", material: "matte", shader: walls });
  const T = (size: [number, number, number], position: [number, number, number]) => box({ size, position, color: o.trim ?? "#f1ede4", shader: trim });
  const full = H + 0.12;
  const pieces = [
    sheet({ size: [2 * h, 2 * h], cells: 1, color: "#6b4a2f", shader: oakFloor() }),
    // Ceiling, and the back (−z), right (+x) and front (+z) walls.
    W([2 * h + 2 * t, 0.12, 2 * h + 2 * t], [0, H + 0.06, 0]),
    W([2 * h + 2 * t, full, t], [0, full / 2, -h - t / 2]),
    W([2 * h + 2 * t, full, t], [0, full / 2, h + t / 2]),
    W([t, full, 2 * h], [h + t / 2, full / 2, 0]),
    // The left wall around the window opening.
    W([t, win.y0, 2 * h], [-h - t / 2, win.y0 / 2, 0]),
    W([t, full - win.y1, 2 * h], [-h - t / 2, (full + win.y1) / 2, 0]),
    W([t, win.y1 - win.y0, win.z0 + h], [-h - t / 2, (win.y0 + win.y1) / 2, (-h + win.z0) / 2]),
    W([t, win.y1 - win.y0, h - win.z1], [-h - t / 2, (win.y0 + win.y1) / 2, (win.z1 + h) / 2]),
  ];
  // Skirting boards, 10 cm tall, along every wall.
  for (const [size, at] of [
    [[2 * h, 0.1, 0.016], [0, 0.05, -h + 0.008]], [[2 * h, 0.1, 0.016], [0, 0.05, h - 0.008]],
    [[0.016, 0.1, 2 * h], [h - 0.008, 0.05, 0]], [[0.016, 0.1, 2 * h], [-h + 0.008, 0.05, 0]],
  ] as [[number, number, number], [number, number, number]][]) pieces.push(T(size, at));
  // The window: a painted frame lining the opening, a sill, glazing bars, and the glass.
  const zc = (win.z0 + win.z1) / 2, yc = (win.y0 + win.y1) / 2, wz = win.z1 - win.z0, wy = win.y1 - win.y0;
  const f = 0.055, x = -h - t / 2;
  pieces.push(
    T([t + 0.002, f, wz], [x, win.y0 + f / 2, zc]), T([t + 0.002, f, wz], [x, win.y1 - f / 2, zc]),
    T([t + 0.002, wy, f], [x, yc, win.z0 + f / 2]), T([t + 0.002, wy, f], [x, yc, win.z1 - f / 2]),
    T([0.07, 0.03, wz + 0.1], [-h + 0.03, win.y0 - 0.015, zc]),
    T([0.03, wy - 2 * f, 0.03], [x, yc, zc]), T([0.03, 0.03, wz - 2 * f], [x, win.y0 + (wy * 2) / 3, zc]),
    box({ size: [0.006, wy - 2 * f, wz - 2 * f], position: [x + 0.012, yc, zc], color: "#f4fbff", material: "glass" }),
  );
  return pieces;
});

// A small stroke font for decals painted by surface() shaders: every glyph is a few polylines on a
// 4 × 6 grid, drawn with round-capped strokes of any weight. Text becomes a list of line segments
// (cap height = 1) that materials.ts turns into unrolled WGSL distance functions.

type P = [number, number];
type Glyph = { w: number; lines: P[][] };

/** Points along an ellipse arc, angles in degrees (0 = +x, counter-clockwise). */
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 8): P[] {
  const out: P[] = [];
  for (let k = 0; k <= n; k++) {
    const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
}

const G: Record<string, Glyph> = {
  A: { w: 4, lines: [[[0, 0], [2, 6], [4, 0]], [[0.7, 2], [3.3, 2]]] },
  B: { w: 4, lines: [[[0, 0], [0, 6], [2.6, 6], ...arc(2.6, 4.6, 1.3, 1.4, 90, -90, 6), [0, 3.2]], [[2.6, 3.2], ...arc(2.7, 1.6, 1.3, 1.6, 90, -90, 6), [0, 0]]] },
  C: { w: 4, lines: [arc(2.2, 3, 2.2, 3, 50, 310, 14)] },
  D: { w: 4, lines: [[[0, 0], [0, 6], [1.6, 6], ...arc(1.6, 3, 2.4, 3, 90, -90, 10), [0, 0]]] },
  E: { w: 3.6, lines: [[[3.6, 6], [0, 6], [0, 0], [3.6, 0]], [[0, 3.1], [2.8, 3.1]]] },
  F: { w: 3.6, lines: [[[3.6, 6], [0, 6], [0, 0]], [[0, 3.1], [2.8, 3.1]]] },
  G: { w: 4.2, lines: [[...arc(2.2, 3, 2.2, 3, 45, 330, 14), [4.2, 1.2], [4.2, 2.7], [2.4, 2.7]]] },
  H: { w: 4, lines: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3.1], [4, 3.1]]] },
  I: { w: 0.01, lines: [[[0, 0], [0, 6]]] },
  J: { w: 3.4, lines: [[[3.4, 6], [3.4, 1.7], ...arc(1.7, 1.7, 1.7, 1.7, 0, -180, 8)]] },
  K: { w: 4, lines: [[[0, 0], [0, 6]], [[4, 6], [0, 2.2]], [[1.4, 3.4], [4, 0]]] },
  L: { w: 3.4, lines: [[[0, 6], [0, 0], [3.4, 0]]] },
  M: { w: 4.8, lines: [[[0, 0], [0, 6], [2.4, 1.8], [4.8, 6], [4.8, 0]]] },
  N: { w: 4, lines: [[[0, 0], [0, 6], [4, 0], [4, 6]]] },
  O: { w: 4.4, lines: [arc(2.2, 3, 2.2, 3, 0, 360, 20)] },
  P: { w: 4, lines: [[[0, 0], [0, 6], [2.4, 6], ...arc(2.4, 4.4, 1.6, 1.6, 90, -90, 8), [0, 2.8]]] },
  Q: { w: 4.4, lines: [arc(2.2, 3, 2.2, 3, 0, 360, 20), [[2.6, 1.4], [4.4, -0.2]]] },
  R: { w: 4, lines: [[[0, 0], [0, 6], [2.4, 6], ...arc(2.4, 4.4, 1.6, 1.6, 90, -90, 8), [0, 2.8]], [[2.2, 2.8], [4, 0]]] },
  S: { w: 4, lines: [[...arc(2, 4.5, 1.9, 1.5, 20, 270, 9), ...arc(2, 1.5, 2, 1.5, 90, -160, 9)]] },
  T: { w: 4, lines: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]] },
  U: { w: 4, lines: [[[0, 6], [0, 2], ...arc(2, 2, 2, 2, 180, 360, 10), [4, 6]]] },
  V: { w: 4, lines: [[[0, 6], [2, 0], [4, 6]]] },
  W: { w: 5.4, lines: [[[0, 6], [1.3, 0], [2.7, 4.6], [4.1, 0], [5.4, 6]]] },
  X: { w: 4, lines: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]] },
  Y: { w: 4, lines: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]] },
  Z: { w: 4, lines: [[[0, 6], [4, 6], [0, 0], [4, 0]]] },
  "0": { w: 4, lines: [arc(2, 3, 2, 3, 0, 360, 20)] },
  "1": { w: 2.2, lines: [[[0, 4.6], [2.2, 6], [2.2, 0]]] },
  "2": { w: 4, lines: [[...arc(2, 4, 2, 2, 160, -30, 9), [0, 0], [4, 0]]] },
  "3": { w: 4, lines: [[...arc(2, 4.5, 1.8, 1.5, 160, -90, 9), [1.6, 3]], [[2, 3], ...arc(2, 1.6, 2, 1.6, 90, -160, 9)]] },
  "4": { w: 4, lines: [[[3, 0], [3, 6], [0, 1.8], [4, 1.8]]] },
  "5": { w: 4, lines: [[[3.8, 6], [0.4, 6], [0.1, 3.4], ...arc(2, 2, 2, 2, 135, -160, 10)]] },
  "6": { w: 4, lines: [[...arc(2, 3, 2, 3, 70, 185, 6), ...arc(2, 1.9, 2, 1.9, 180, 540, 18)]] },
  "7": { w: 4, lines: [[[0, 6], [4, 6], [1.4, 0]]] },
  "8": { w: 4, lines: [arc(2, 4.6, 1.7, 1.4, -90, 270, 14), arc(2, 1.6, 2, 1.6, 90, 450, 16)] },
  "9": { w: 4, lines: [[...arc(2, 3, 2, 3, 250, 365, 6), ...arc(2, 4.1, 2, 1.9, 0, 360, 18)]] },
  "-": { w: 2.4, lines: [[[0, 2.8], [2.4, 2.8]]] },
  ".": { w: 0.01, lines: [[[0, 0], [0, 0.05]]] },
  "/": { w: 3, lines: [[[0, 0], [3, 6]]] },
  "&": { w: 4.2, lines: [[[4.2, 0], ...arc(1.6, 4.7, 1.1, 1.2, -40, 220, 8), [3.6, 1.6]], [[3.6, 1.6], ...arc(1.7, 1.5, 1.7, 1.5, 0, -270, 8), [1.7, 3.2]]] },
  "!": { w: 0.01, lines: [[[0, 6], [0, 1.6]], [[0, 0], [0, 0.05]]] },
  "+": { w: 3.6, lines: [[[0, 3], [3.6, 3]], [[1.8, 1.2], [1.8, 4.8]]] },
  "#": { w: 4, lines: [[[1.2, 0], [1.6, 6]], [[2.6, 0], [3, 6]], [[0, 2], [4, 2]], [[0, 4], [4, 4]]] },
};

export interface TextShape {
  /** Segments [x0, y0, x1, y1] with the cap height = 1, baseline at y = 0, starting at x = 0. */
  segs: [number, number, number, number][];
  /** Width of the whole line, in cap heights (stroke not included). */
  width: number;
}

/**
 * Lay out one line of text as stroke segments. `weight` is the stroke width as a share of the cap
 * height (it widens the spacing to match); `track` adds space between letters; `slant` leans it.
 */
export function strokeText(str: string, o: { weight?: number; track?: number; slant?: number; condense?: number } = {}): TextShape {
  const weight = o.weight ?? 0.16, track = o.track ?? 0.1, slant = o.slant ?? 0, condense = o.condense ?? 1;
  const segs: TextShape["segs"] = [];
  let x = 0;
  const gap = 0.14 + weight + track;
  const chars = [...str.toUpperCase()];
  chars.forEach((ch, n) => {
    if (ch === " ") { x += 0.5; return; }
    const g = G[ch];
    if (!g) throw new Error(`strokeText: no glyph for "${ch}"`);
    for (const line of g.lines) {
      for (let k = 0; k + 1 < line.length; k++) {
        const [ax, ay] = line[k], [bx, by] = line[k + 1];
        const X = (px: number, py: number) => x + (px / 6) * condense + slant * (py / 6);
        segs.push([X(ax, ay), ay / 6, X(bx, by), by / 6]);
      }
    }
    x += (g.w / 6) * condense + (n + 1 < chars.length ? gap : 0);
  });
  return { segs, width: x };
}

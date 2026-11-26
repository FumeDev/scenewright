// Color parsing and interpolation (isomorphic, no DOM).

const NAMED = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', cyan: '#00ffff',
  magenta: '#ff00ff', lime: '#00ff00', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000',
  silver: '#c0c0c0', gold: '#ffd700', coral: '#ff7f50', salmon: '#fa8072', crimson: '#dc143c', indigo: '#4b0082',
  violet: '#ee82ee', turquoise: '#40e0d0', tomato: '#ff6347', orchid: '#da70d6', khaki: '#f0e68c', beige: '#f5f5dc',
  ivory: '#fffff0', lavender: '#e6e6fa', tan: '#d2b48c', brown: '#a52a2a', skyblue: '#87ceeb', hotpink: '#ff69b4',
  slategray: '#708090', slategrey: '#708090', aqua: '#00ffff', fuchsia: '#ff00ff', transparent: '#00000000',
};

/** Parse a CSS-ish color into [r,g,b,a] (0-255, a 0-1). Returns null if not a recognizable color. */
export function parseColor(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (NAMED[s]) s = NAMED[s];
  if (s[0] === '#') {
    const h = s.slice(1);
    if (!/^[0-9a-f]+$/.test(h)) return null;
    if (h.length === 3 || h.length === 4) {
      const v = [...h].map((c) => parseInt(c + c, 16));
      return [v[0], v[1], v[2], h.length === 4 ? v[3] / 255 : 1];
    }
    if (h.length === 6 || h.length === 8) {
      const v = [0, 2, 4, 6].slice(0, h.length / 2).map((i) => parseInt(h.slice(i, i + 2), 16));
      return [v[0], v[1], v[2], h.length === 8 ? v[3] / 255 : 1];
    }
    return null;
  }
  let m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3) return null;
    const ch = (x) => (x.endsWith('%') ? (parseFloat(x) / 100) * 255 : parseFloat(x));
    const a = p[3] == null ? 1 : p[3].endsWith('%') ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
    const out = [ch(p[0]), ch(p[1]), ch(p[2]), a];
    return out.some((n) => Number.isNaN(n)) ? null : out;
  }
  m = s.match(/^hsla?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3) return null;
    const h = ((parseFloat(p[0]) % 360) + 360) % 360;
    const sat = parseFloat(p[1]) / 100;
    const l = parseFloat(p[2]) / 100;
    const a = p[3] == null ? 1 : p[3].endsWith('%') ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
    const k = (n) => (n + h / 30) % 12;
    const f = (n) => l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const out = [f(0) * 255, f(8) * 255, f(4) * 255, a];
    return out.some((n) => Number.isNaN(n)) ? null : out;
  }
  return null;
}

export function isColor(s) {
  return parseColor(s) !== null;
}

export function formatColor([r, g, b, a]) {
  const c = (n) => Math.round(Math.min(255, Math.max(0, n)));
  if (a >= 0.999) return '#' + [r, g, b].map((n) => c(n).toString(16).padStart(2, '0')).join('');
  return `rgba(${c(r)},${c(g)},${c(b)},${+a.toFixed(3)})`;
}

export function lerpColor(a, b, p) {
  const A = parseColor(a), B = parseColor(b);
  if (!A || !B) return p < 1 ? a : b;
  return formatColor([0, 1, 2, 3].map((i) => A[i] + (B[i] - A[i]) * p));
}

function lin(c) {
  c /= 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance of [r,g,b]. */
export function luminance([r, g, b]) {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio (1..21) between two [r,g,b] colors. */
export function contrastRatio(rgb1, rgb2) {
  const l1 = luminance(rgb1), l2 = luminance(rgb2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

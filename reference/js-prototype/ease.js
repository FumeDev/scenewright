// Easing functions. Every ease maps progress p in [0,1] to eased progress.
// Names are forgiving: "outCubic", "easeOutCubic", "ease-out-cubic", "out-cubic" all resolve to the same curve.

const c1 = 1.70158;
const c2 = c1 * 1.525;
const c3 = c1 + 1;
const c4 = (2 * Math.PI) / 3;
const c5 = (2 * Math.PI) / 4.5;

function outBounce(x) {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

const pow = (n) => ({
  in: (x) => Math.pow(x, n),
  out: (x) => 1 - Math.pow(1 - x, n),
  inOut: (x) => (x < 0.5 ? Math.pow(2, n - 1) * Math.pow(x, n) : 1 - Math.pow(-2 * x + 2, n) / 2),
});

const families = {
  quad: pow(2),
  cubic: pow(3),
  quart: pow(4),
  quint: pow(5),
  sine: {
    in: (x) => 1 - Math.cos((x * Math.PI) / 2),
    out: (x) => Math.sin((x * Math.PI) / 2),
    inOut: (x) => -(Math.cos(Math.PI * x) - 1) / 2,
  },
  expo: {
    in: (x) => (x === 0 ? 0 : Math.pow(2, 10 * x - 10)),
    out: (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x)),
    inOut: (x) =>
      x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2,
  },
  circ: {
    in: (x) => 1 - Math.sqrt(1 - x * x),
    out: (x) => Math.sqrt(1 - (x - 1) * (x - 1)),
    inOut: (x) =>
      x < 0.5 ? (1 - Math.sqrt(1 - 4 * x * x)) / 2 : (Math.sqrt(1 - Math.pow(-2 * x + 2, 2)) + 1) / 2,
  },
  back: {
    in: (x) => c3 * x * x * x - c1 * x * x,
    out: (x) => 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2),
    inOut: (x) =>
      x < 0.5
        ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
        : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2,
  },
  elastic: {
    in: (x) => (x === 0 ? 0 : x === 1 ? 1 : -Math.pow(2, 10 * x - 10) * Math.sin((x * 10 - 10.75) * c4)),
    out: (x) => (x === 0 ? 0 : x === 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1),
    inOut: (x) =>
      x === 0
        ? 0
        : x === 1
          ? 1
          : x < 0.5
            ? -(Math.pow(2, 20 * x - 10) * Math.sin((20 * x - 11.125) * c5)) / 2
            : (Math.pow(2, -20 * x + 10) * Math.sin((20 * x - 11.125) * c5)) / 2 + 1,
  },
  bounce: {
    in: (x) => 1 - outBounce(1 - x),
    out: outBounce,
    inOut: (x) => (x < 0.5 ? (1 - outBounce(1 - 2 * x)) / 2 : (1 + outBounce(2 * x - 1)) / 2),
  },
};

// Damped spring settling at 1 (slight overshoot), normalized so f(1) === 1.
function spring(x) {
  if (x >= 1) return 1;
  const v = 1 - Math.exp(-6.5 * x) * Math.cos(9 * x);
  return v / (1 - Math.exp(-6.5) * Math.cos(9));
}

function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const fx = (t) => ((ax * t + bx) * t + cx) * t;
  const fy = (t) => ((ay * t + by) * t + cy) * t;
  const dfx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = fx(t) - x;
      if (Math.abs(err) < 1e-6) break;
      const d = dfx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    return fy(Math.min(1, Math.max(0, t)));
  };
}

const table = {
  linear: (x) => x,
  spring,
  // "step"/"cut"/"hold": the value jumps to the new keyframe exactly at its time.
  step: (x) => (x >= 1 ? 1 : 0),
};
for (const [fam, fns] of Object.entries(families)) {
  const F = fam[0].toUpperCase() + fam.slice(1);
  table['in' + F] = fns.in;
  table['out' + F] = fns.out;
  table['inOut' + F] = fns.inOut;
}

const aliases = {
  ease: 'inOutCubic',
  easein: 'inCubic',
  easeout: 'outCubic',
  easeinout: 'inOutCubic',
  in: 'inCubic',
  out: 'outCubic',
  inout: 'inOutCubic',
  smooth: 'inOutCubic',
  cut: 'step',
  hold: 'step',
  none: 'linear',
  bounce: 'outBounce',
  elastic: 'outElastic',
  back: 'outBack',
  overshoot: 'outBack',
};

const lowerIndex = {};
for (const k of Object.keys(table)) lowerIndex[k.toLowerCase()] = k;

/** Canonical ease name for a user-supplied name, or null if unknown. */
export function canonicalEase(name) {
  if (Array.isArray(name)) return name.length === 4 && name.every((n) => typeof n === 'number') ? name : null;
  if (typeof name !== 'string') return null;
  let k = name.replace(/[-_\s]/g, '').toLowerCase();
  if (aliases[k]) return aliases[k];
  if (k.startsWith('ease') && k.length > 4) k = k.slice(4);
  if (aliases[k]) return aliases[k];
  return lowerIndex[k] || null;
}

export const EASE_NAMES = Object.keys(table);

const bezierCache = new Map();

/** Resolve an ease (name or [x1,y1,x2,y2] cubic-bezier) to a function. Unknown names fall back to linear. */
export function easeFn(name) {
  if (name == null) return table.linear;
  if (Array.isArray(name)) {
    const key = name.join(',');
    if (!bezierCache.has(key)) bezierCache.set(key, cubicBezier(...name));
    return bezierCache.get(key);
  }
  const c = canonicalEase(name);
  return (c && table[c]) || table.linear;
}

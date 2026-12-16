/**
 * Open polylines in metres. Keep point order and material IDs fixed across poses.
 * These measurements operate on the supplied geometry, before any GPU deformation.
 */
type Point = readonly number[];
type Points = readonly Point[];
type V3 = [number, number, number];
const sub = (a: Point, b: Point): V3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const add = (a: Point, b: Point): V3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const mul = (a: Point, k: number): V3 => [a[0]*k, a[1]*k, a[2]*k];
const dot = (a: Point, b: Point) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a: Point, b: Point): V3 =>
  [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = (a: Point) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Point) => mul(a, 1/norm(a));
const mix = (a: Point, b: Point, u: number) => add(mul(a, 1-u), mul(b, u));
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const inside = (u: number) => u > 1e-7 && u < 1-1e-7;

function validate(points: Points, expected?: number) {
  if (!Array.isArray(points) || points.length < 2) throw Error("Need at least two strand points");
  if (expected !== undefined && points.length !== expected) {
    throw Error("Strand topology changed. Keep the same point count and order across poses");
  }
  for (let i = 0; i < points.length; ++i) {
    const p = points[i];
    if (!p || p.length !== 3 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) {
      throw Error("Expected three finite coordinates at vertex " + i);
    }
  }
}

// Project the guide onto the normal plane. Resolve an ambiguous bend using
// the least aligned world axis, so seeks and reverse playback agree.
function transverse(axis: Point, guide: Point) {
  let v = sub(guide, mul(axis, dot(axis,guide)));
  if (norm(v) < 1e-12) {
    const basis: V3 = [0,0,0], components = axis.map(Math.abs);
    basis[components.indexOf(Math.min(...components))] = 1;
    v = sub(basis, mul(axis, dot(axis,basis)));
  }
  return unit(v);
}

// Rotate from one unit tangent towards the next. Opposite tangents admit many arcs.
function turn(a: Point, b: Point, u: number) {
  const n = cross(a, b), sine = norm(n), cosine = dot(a, b);
  let tangent: V3;
  if (sine > 1e-12) tangent = unit(cross(n, a));
  else if (cosine > 0) return unit(mix(a, b, u));
  else tangent = transverse(a,b);
  const angle = u * Math.atan2(sine, cosine);
  return add(mul(a, Math.cos(angle)), mul(tangent, Math.sin(angle)));
}

// A freely jointed chain reaches every radius from max(2*longest - sum, 0)
// to sum. Intersect this shell with the next link sphere, then choose the
// closest point on the resulting circle to a guide from the free-end pose.
function pinTip(out: V3[], lengths: number[], tip: V3) {
  const n = out.length - 1;
  const outer = [0], inner = [0];
  outer[n] = inner[n] = 0;
  let longest = 0;
  for (let i = n-1; i >= 0; --i) {
    longest = Math.max(longest, lengths[i]);
    outer[i] = lengths[i] + outer[i+1];
    inner[i] = Math.max(0, 2*longest - outer[i]);
  }
  const tolerance = outer[0]*1e-10;
  const shift = sub(tip, out[n]);
  for (let i = 0; i < n; ++i) {
    const delta = sub(tip,out[i]), d = norm(delta), length = lengths[i];
    if (d > outer[i]+tolerance || d < inner[i]-tolerance) {
      throw Error(`Pinned strand tip is unreachable from point ${i}: ${d} m, required ${inner[i]}–${outer[i]} m. Change the end path or release the pin.`);
    }
    if (i === n-1) break;
    // Spread the free tip's offset by material length before projecting.
    const guide = add(out[i+1], mul(shift, 1-outer[i+1]/outer[0]));
    const toward = sub(guide, out[i]), guideSize = norm(toward);
    const direction: V3 = guideSize > tolerance ? unit(toward) : [1,0,0];
    if (d <= tolerance*.01) {
      out[i+1] = add(out[i], mul(direction,length));
      continue;
    }
    const axis = mul(delta,1/d);
    const lo = Math.max(inner[i+1], Math.abs(d-length));
    const hi = Math.min(outer[i+1], d+length);
    const radius = Math.max(lo, Math.min(hi, norm(sub(tip,guide))));
    const cosine = Math.max(-1, Math.min(1, ((d-radius)*(d+radius)+length*length)/(2*d*length)));
    const sine = Math.sqrt(1-cosine*cosine);
    const offset = add(mul(axis, length*cosine), mul(transverse(axis,direction), length*sine));
    out[i+1] = add(out[i], offset);
  }
  out[n] = tip;
  for (let i = 0; i < n; ++i) {
    if (Math.abs(norm(sub(out[i+1],out[i])) - lengths[i]) > tolerance) {
      throw Error("Pinned strand lost precision at segment "+i+". Recenter or rescale the pose");
    }
  }
}

/**
 * Sample an open strand between two poses at fraction u in [0,1].
 * The first point moves linearly. Each segment rotates and interpolates
 * its length, preserving equal endpoint lengths through a complete turn.
 * The far end is free by default. Pass {pinEnd:true} to keep it on its linear
 * path with freely rotating joints. Unreachable poses throw. Check clearance
 * and grips again after sampling, especially at singular straight poses.
 * Bake these points at the intended frame rate before linear GPU playback.
 */
export function strandPose(a: Points, b: Points, u: number, options: {pinEnd?: boolean} = {}): V3[] {
  validate(a);
  validate(b, a.length);
  if (!Number.isFinite(u) || u < 0 || u > 1) throw Error("Strand fraction u must be in [0,1]");
  const out = [mix(a[0], b[0], u)], lengths = [];
  for (let i = 1; i < a.length; i++) {
    const x = sub(a[i], a[i-1]), y = sub(b[i], b[i-1]), lx = norm(x), ly = norm(y);
    if (!lx || !ly) throw Error("Cannot rotate zero-length segment " + (i-1) + ". Fix the collapsed pose");
    if (u === 0 || u === 1) out.push(mix(a[i], b[i], u));
    else {
      const direction = turn(mul(x, 1/lx), mul(y, 1/ly), u);
      const length = (1-u)*lx + u*ly;
      lengths.push(length);
      out.push(add(out[i-1], mul(direction, length)));
    }
  }
  if (options.pinEnd && lengths.length) pinTip(out, lengths, mix(a[a.length-1], b[b.length-1], u));
  return out;
}

/** Absolute error in total polyline length (metres). Local strains can cancel. */
export function lengthError(points: Points, targetMetres: number) {
  validate(points);
  if (!Number.isFinite(targetMetres) || targetMetres <= 0) throw Error("Target length must be positive and finite");
  let length = 0;
  for (let i = 1; i < points.length; i++) length += norm(sub(points[i], points[i-1]));
  return {error: Math.abs(length-targetMetres), length,
    detail: `Length ${length} m, target ${targetMetres} m. Check interpolated poses as well as keys.`};
}

function requirePair(points: Points, other?: Points) {
  validate(points);
  if (other !== undefined) validate(other);
  else if (points.length < 4) throw Error("No nonadjacent segments. Supply four or more vertices or a second strand");
}

// Stationary parameters of the squared distance between infinite lines.
function parameters(u: Point, v: Point, offset: Point): [number, number] | undefined {
  const n = cross(u, v), denominator = dot(n, n);
  if (!denominator) return;
  return [dot(cross(offset, v), n)/denominator, dot(cross(offset, u), n)/denominator];
}

/**
 * Maximum overlap in metres between equal-radius capsules in one pose.
 * Omit other for self-clearance, excluding only incident pairs. For a densely
 * sampled centreline, short intervening edges can create local overlap even on
 * a straight section. Choose a sampling distance of at least one diameter.
 */
export function strandClearance(points: Points, radius: number, other?: Points) {
  requirePair(points, other);
  if (!Number.isFinite(radius) || radius <= 0) throw Error("Strand radius must be positive and finite");
  const q = other ?? points;
  let distance = Infinity, segments = [-1, -1], fractions = [0, 0];
  for (let i = 0; i+1 < points.length; i++) {
    const a = points[i], b = points[i+1], u = sub(b, a), uu = dot(u, u);
    for (let j = other ? 0 : i+2; j+1 < q.length; j++) {
      const c = q[j], d = q[j+1];
      if (separated(a,b,c,d,0,distance) || separated(a,b,c,d,1,distance) || separated(a,b,c,d,2,distance)) continue;
      const v = sub(d, c), vv = dot(v, v);
      function check(s: number, t: number) {
        const delta = sub(mix(a, b, s), mix(c, d, t)), gap = norm(delta);
        if (gap < distance) { distance = gap; segments = [i, j]; fractions = [s, t]; }
      }
      const st = parameters(u, v, sub(c, a));
      if (st && st.every(x => x >= 0 && x <= 1)) check(st[0], st[1]);
      else {
        // A boundary optimum has an endpoint on at least one segment.
        check(0, vv ? clamp(dot(sub(a, c), v)/vv) : 0);
        check(1, vv ? clamp(dot(sub(b, c), v)/vv) : 0);
        check(uu ? clamp(dot(sub(c, a), u)/uu) : 0, 0);
        check(uu ? clamp(dot(sub(d, a), u)/uu) : 0, 1);
      }
    }
  }
  const clearance = distance - 2*radius;
  return {error: Math.max(0, -clearance), clearance, segments, fractions,
    detail: `Segments ${segments.join(" and ")} have ${clearance} m signed surface clearance.`};
}

function separated(a: Point, b: Point, c: Point, d: Point, axis: number, gap: number) {
  return Math.max(a[axis], b[axis]) + gap < Math.min(c[axis], d[axis])
    || Math.max(c[axis], d[axis]) + gap < Math.min(a[axis], b[axis]);
}

function bounds(points: Point[], index: number) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], p[k]);
    hi[k] = Math.max(hi[k], p[k]);
  }
  return {lo, hi, index};
}

// Sweep x, then cull the other two axes before exact geometric tests.
function candidates<T extends ReturnType<typeof bounds>>(boxes: T[], visit: (a: T, b: T) => void) {
  boxes.sort((a, b) => a.lo[0] - b.lo[0]);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i+1; j < boxes.length; j++) {
      const b = boxes[j];
      if (b.lo[0] > a.hi[0]) break;
      if (separated(a.lo,a.hi,b.lo,b.hi,1,0) || separated(a.lo,a.hi,b.lo,b.hi,2,0)) continue;
      visit(a, b);
    }
  }
}

// Split a cubic at real extrema. A sign change on a monotone span isolates
// one transversal coplanarity event, even with multiple passes in a frame.
function roots(a: number, b: number, c: number, d: number) {
  const at = (x: number) => ((a*x+b)*x+c)*x+d;
  // Own the arriving boundary exactly once. Otherwise inserting a sample at
  // a crossing suppresses the sign change in both neighboring intervals.
  const eps = 16*Number.EPSILON*(Math.abs(a)+Math.abs(b)+Math.abs(c)+Math.abs(d));
  const onEnd = Math.abs(at(1)) <= eps;
  const cuts = [0,1], values: number[] = [];
  const disc = b*b - 3*a*c;
  if (a && disc > 0) {
    const q = -b - Math.sign(b || 1)*Math.sqrt(disc);
    cuts.push(q/(3*a), c/q);
  } else if (!a && b) cuts.push(-c/(2*b));
  const within = cuts.filter(x => x >= 0 && x <= 1).sort((x,y) => x-y);
  for (let i = 1; i < within.length; i++) {
    let lo = within[i-1], hi = within[i];
    const left = at(lo), right = hi === 1 && onEnd ? 0 : at(hi);
    if (!left || !right || (left > 0) === (right > 0)) continue;
    for (let k = 0; k < 52; k++) {
      const mid = (lo+hi)*.5;
      if ((at(mid) > 0) === (left > 0)) lo = mid;
      else hi = mid;
    }
    values.push((lo+hi)*.5);
  }
  if (onEnd && Math.abs(3*a+2*b+c) > eps) values.push(1);
  return values;
}

const det = (a: Point, b: Point, c: Point) => dot(cross(a, b), c);
type Crossing = {u: number; segments: number[]; fractions: number[]; point: V3};

/**
 * Detect interior centreline crossings during LINEAR point interpolation.
 * Omit both other poses for self-crossings. Returns error 1 on any witness,
 * count, and the first hit in (start, end] at fraction first.u. An interior
 * hit exactly at end counts as contact even if the next pose reverses.
 * Excludes tangencies, coplanar sliding, segment tips, thickness and curved motion.
 * For strandPose, test each consecutive pair of the baked linear samples.
 */
export function strandCrossing(start: Points, end: Points, otherStart?: Points, otherEnd?: Points) {
  requirePair(start, otherStart);
  validate(end, start.length);
  if (!!otherStart !== !!otherEnd) throw Error("Supply both poses for the other strand");
  if (otherStart && otherEnd) validate(otherEnd, otherStart.length);
  const sweep = (p: Points, q: Points, side: number) => p.slice(1).map((b, i) => ({
    ...bounds([p[i], b, q[i], q[i+1]], i), side, a: p[i], b, c: q[i], d: q[i+1],
  }));
  const edges = sweep(start, end, 0);
  if (otherStart && otherEnd) edges.push(...sweep(otherStart, otherEnd, 1));
  let count = 0, first: Crossing | undefined;
  candidates(edges, (x,y) => {
    if (otherStart ? x.side === y.side : Math.abs(x.index-y.index) < 2) return;
    if (otherStart ? x.side > y.side : x.index > y.index) [x,y] = [y,x];
    const a = sub(x.b, x.a), b = sub(y.b, y.a), c = sub(y.a, x.a);
    const da = sub(sub(x.d, x.c), a), db = sub(sub(y.d, y.c), b), dc = sub(sub(y.c, x.c), c);
    for (const u of roots(
      det(da,db,dc),
      det(da,db,c)+det(da,b,dc)+det(a,db,dc),
      det(da,b,c)+det(a,db,c)+det(a,b,dc),
      det(a,b,c),
    )) {
      const v = add(a, mul(da,u)), w = add(b, mul(db,u)), r = add(c, mul(dc,u));
      const st = parameters(v,w,r);
      if (!st || !inside(st[0]) || !inside(st[1])) continue;
      const hit = mul(v, st[0]), residual = norm(sub(hit, add(r, mul(w, st[1]))));
      if (residual > 1e-8 * Math.max(norm(v), norm(w))) continue;
      count++;
      if (!first || first.u > u) first = {u, segments: [x.index, y.index], fractions: st, point: add(mix(x.a,x.c,u),hit)};
    }
  });
  return {error: count ? 1 : 0, count, first,
    detail: first ? `Segments ${first.segments.join(" and ")} ${first.u === 1 ? "meet at the sample boundary" : "cross at interval fraction "+first.u}. Repose the span.`
      : "No strict interior centreline crossing under linear interpolation."};
}

// Segment vs. triangle with all edge, vertex and coplanar contacts excluded.
function piercing(a: Point, b: Point, [o,p,q]: Point[]) {
  const d = sub(b,a), u = sub(p,o), v = sub(q,o), h = cross(d,v), denominator = dot(u,h);
  if (Math.abs(denominator) <= 1e-12 * norm(d) * norm(cross(u,v))) return;
  const s = sub(a,o), m = cross(s,u);
  const x = dot(s,h)/denominator, y = dot(d,m)/denominator, t = dot(v,m)/denominator;
  if (inside(x) && inside(y) && inside(1-x-y) && inside(t)) return mix(a,b,t);
}

type Piercing = {faces: number[]; edge: number[]; point: V3};
/**
 * Check one pose of a triangulated sheet, with zero-based vertex triples.
 * Returns error 1 for any strict edge-through-face witness and counts pierced
 * face pairs once. Skips pairs sharing a vertex ID, boundaries and coplanar
 * stacking. Cannot establish layer order, thickness or between-pose motion.
 */
export function sheetPiercing(vertices: Points, faces: readonly (readonly number[])[]) {
  validate(vertices);
  if (faces.length < 2) throw Error("Sheet needs two or more faces to check for piercing");
  const boxes = faces.map((face,i) => {
    if (face.length !== 3 || !face.every(k => Number.isInteger(k) && k >= 0 && k < vertices.length)) {
      throw Error("Expected three valid vertex indices in face " + i);
    }
    const pts = face.map(k => vertices[k]);
    const a = sub(pts[1],pts[0]), b = sub(pts[2],pts[0]);
    if (norm(cross(a,b)) <= 1e-12*norm(a)*norm(b)) throw Error("Degenerate sheet face " + i);
    return {...bounds(pts, i), face, pts};
  });
  const disjoint = (a: typeof boxes[number], b: typeof boxes[number]) => !a.face.some(k => b.face.includes(k));
  if (!boxes.some(a => boxes.some(b => disjoint(a,b)))) throw Error("No disjoint sheet faces to test");
  let count = 0, first: Piercing | undefined;
  candidates(boxes, (x,y) => {
    if (!disjoint(x,y)) return;
    for (const [a,b] of [[x,y],[y,x]]) for (let k = 0; k < 3; k++) {
      const next = (k+1)%3;
      const point = piercing(a.pts[k], a.pts[next], b.pts);
      if (point) {
        count++;
        first ??= {faces:[a.index,b.index], edge:[a.face[k],a.face[next]], point};
        return;
      }
    }
  });
  return {error: count ? 1 : 0, count, first,
    detail: first ? `Edge ${first.edge.join("–")} of face ${first.faces[0]} pierces face ${first.faces[1]}. Adjust the fold.`
      : "No strict piercing between disjoint faces in this pose."};
}

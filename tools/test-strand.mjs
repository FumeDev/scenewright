// node --experimental-strip-types --test tools/test-strand.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {
  strandPose, lengthError, strandClearance, strandCrossing, sheetPiercing,
} from "../lib/scenewright/strand.ts";

const near = (a,b,eps=1e-9) => assert.ok(Math.abs(a-b)<eps, `${a} vs ${b}`);
const blend = (a,b,u) => a.map((p,i) => p.map((x,j) => x*(1-u) + b[i][j]*u));
const line = [[0,0,0],[1,0,0]];

test("equal-length keys shrink during a Cartesian turn but not a direction turn", () => {
  const a = [[0,0,0],[1,0,0],[1,2,0]];
  const b = [[1,0,0],[0,0,0],[0,0,2]];
  near(lengthError(a,3).error,0);
  near(lengthError(b,3).error,0);
  near(lengthError(blend(a,b,.5),3).length,Math.SQRT2);
  const middle = strandPose(a,b,.5);
  assert.deepEqual(middle[0],[.5,0,0]);
  near(lengthError(middle,3).error,0);
  near(lengthError(middle.slice(0,2),1).error,0);
  assert.deepEqual(strandPose(a,b,0),a);
  assert.deepEqual(strandPose(a,b,1),b);
  assert.deepEqual(strandPose(a,b,.5),middle);
  // Neither key, nor the other output frames, should alias the new pose.
  middle[0][0] = 99;
  assert.equal(a[0][0],0);
  assert.equal(b[0][0],1);
});

test("each segment length interpolates independently through near-parallel and nearly opposite turns", () => {
  const a = [[0,0,0],[2,0,0],[2,1,0],[2,1,1],[2,1,3]];
  const b = [[0,2,0],[1,2,0],[1,0,.00001],[1,0,-1],[1,.00001,1]];
  for (let frame=0; frame<=30; ++frame) {
    const t = frame/30;
    const p = strandPose(a,b,t), reverse = strandPose(b,a,1-t);
    for (let i=1; i<a.length; i++) {
      const len = points => lengthError(points.slice(i-1,i+1),1).length;
      near(len(p),(1-t)*len(a)+t*len(b));
      reverse[i].forEach((v,k) => near(v,p[i][k]));
    }
  }
});

test("pinEnd preserves both moving anchor positions and each link length", () => {
  const a = [[0,0,0],[1,0,0],[2,0,0],[3,0,0]];
  const b = [[1,2,0],[1,3,0],[1,4,0],[1,5,0]];
  for (let f=0; f<=48; ++f) {
    const t = f/48;
    const p = strandPose(a,b,t,{pinEnd:true}), target = blend(a,b,t);
    assert.deepEqual(p[0],target[0]);
    assert.deepEqual(p.at(-1),target.at(-1));
    for (let i=1; i<p.length; i++) near(lengthError(p.slice(i-1,i+1),1).error,0);
    assert.deepEqual(strandPose(a,b,t,{pinEnd:true}),p);
  }
  // Two links can fold completely while the tips coincide.
  const back = [[2,0,0],[1,0,0],[0,0,0]];
  const folded = strandPose(a.slice(0,3),back,.5,{pinEnd:true});
  assert.deepEqual(folded[0],folded[2]);
  near(lengthError(folded,2).error,0);
});

test("pinEnd reports unreachable chords, including a dominant link", () => {
  assert.throws(() => strandPose(line,[[0,0,0],[0,1,0]],.5,{pinEnd:true}),/unreachable/);
  const a = [[0,0,0],[3,0,0],[4,0,0]];
  const b = [[0,0,0],[-3,0,0],[-4,0,0]];
  assert.throws(() => strandPose(a,b,.5,{pinEnd:true}),/unreachable.*2–4 m/);
  const p = strandPose(a,b,.25,{pinEnd:true});
  near(lengthError(p,4).error,0);
  near(lengthError(p.slice(0,2),3).error,0);
  assert.deepEqual(p[2],[2,0,0]);
});

test("capsule gaps use segment interiors, end caps, parallel and collapsed segments", () => {
  const other = [[.4,-1,.05],[.4,1,.05]];
  const hit = strandClearance(line,.1,other);
  near(hit.error,.15);
  near(hit.clearance,-.15);
  near(hit.fractions[0],.4);
  near(hit.fractions[1],.5);
  const corner = [[1.3,.4,0],[1.5,.4,0]];
  near(strandClearance(line,.1,corner).clearance,.3);
  near(strandClearance(line,.2,[[.4,.4,0],[.5,.4,0]]).error,0);
  near(strandClearance(line,.1,[[.3,.1,0],[.3,.1,0]]).error,.1);
  near(strandClearance([[0,0,0],[0,0,0]],.1,[[0,0,0],[0,0,0]]).error,.2);
});

test("self-clearance skips incident edges and gives segment indices", () => {
  const clear = [[0,0,0],[1,0,0],[1,1,0],[0,1,0]];
  const crossed = [[0,0,0],[1,1,0],[0,1,0],[1,0,0]];
  near(strandClearance(clear,.1).clearance,.8);
  const c = strandClearance(crossed,.1);
  assert.deepEqual(c.segments,[0,2]);
  near(c.error,.2);
});

test("an interior crossing between clear samples has a time, pair, fractions and point", () => {
  const a = [[.4,-1,1],[.4,1,1]], b = [[.4,-1,-3],[.4,1,-3]];
  for (const p of [a,b]) assert.equal(strandClearance(line,.1,p).error,0);
  const hit = strandCrossing(line,line,a,b);
  assert.equal(hit.error,1);
  assert.equal(hit.count,1);
  near(hit.first.u,.25);
  near(hit.first.fractions[0],.4);
  near(hit.first.fractions[1],.5);
  near(hit.first.point[2],0);
  const self = strandCrossing([...line,...a],[...line,...b]);
  assert.deepEqual(self.first.segments,[0,2]);
  near(self.first.u,.25);
  near(strandCrossing(b,a,line,line).first.u,.75);
});

test("sampling the instant of a crossing preserves one hit on the arriving interval", () => {
  const b = z => [[.5,-1,z],[.5,1,z]];
  const pass = (u,v) => strandCrossing(line,line,b(u),b(v));
  const first = pass(.1,0);
  assert.equal(first.first.u,1);
  assert.equal(first.count,1);
  assert.match(first.detail,/sample boundary/);
  assert.equal(first.count + pass(0,-.1).count, pass(.1,-.1).count);
  assert.equal(pass(.1,1e-8).count,0);
});

test("the cubic sweep can count three proper passes in one time step", () => {
  // Cross of edge directions = [t²,-t,1]. The coplanarity polynomial
  // is 0.05 * (t - 0.2) * (t - 0.5) * (t - 0.8).
  const a = t => [[0,0,0],[1,t,0]];
  const b = t => {
    const c = [.5+.05*(t-1.5), .5*t-.5-.05*.66, -.5*t-.05*.08];
    return [c,[c[0],c[1]+1,c[2]+t]];
  };
  const hits = strandCrossing(a(0),a(1),b(0),b(1));
  assert.equal(hits.count,3);
  near(hits.first.u,.2);
});

test("the strict sweep excludes endpoint hits, parallel motion and line extensions", () => {
  for (const x of [0,1,1.1,-.1]) {
    const b = z => [[x,-1,z],[x,1,z]];
    assert.equal(strandCrossing(line,line,b(1),b(-1)).error,0);
  }
  const a = [[.3,-1,0],[.3,1,0]];
  assert.equal(strandCrossing(line,line,a,a).count,0);
  assert.equal(strandCrossing(line,line,a,[[.3,-1,1],[.3,1,1]]).count,0);
  assert.equal(strandCrossing(line,line,[[0,1,0],[1,1,0]],[[0,-1,0],[1,-1,0]]).count,0);
});

const tri = [[0,0,0],[2,0,0],[0,2,0]], faces = [[0,1,2],[3,4,5]];
test("sheet piercing detects a through-fold and counts a pair only once", () => {
  const vertices = [...tri,[.3,.3,1],[.3,.3,-1],[.5,.5,.4]];
  for (const scale of [1e-5,1,1e4]) {
    const hit = sheetPiercing(vertices.map(v => v.map(x => x*scale)),faces);
    assert.equal(hit.count,1);
    assert.equal(hit.error,1);
    assert.deepEqual(hit.first.faces,[1,0]);
    assert.deepEqual(hit.first.edge,[3,4]);
    near(hit.first.point[0],.3*scale);
    near(hit.first.point[2],0);
  }
});

test("coplanar stacking, hinge sharing and isolated vertex touch are permitted", () => {
  assert.equal(sheetPiercing([...tri,...tri],faces).error,0);
  const touch = [...tri,[.2,.2,0],[.3,.3,.1],[.4,.4,.1]];
  assert.equal(sheetPiercing(touch,faces).error,0);
  const mesh = [...tri,[0,1,0],[5,0,0],[5,1,0],[6,0,0]];
  assert.equal(sheetPiercing(mesh,[[0,1,2],[1,0,3],[4,5,6]]).error,0);
});

test("invalid geometry and missing eligible pairs cannot yield a pass", () => {
  assert.throws(() => strandPose(line,line,1.5),/fraction/);
  assert.throws(() => strandPose(line,[...line,[1,1,1]],0),/topology/);
  assert.throws(() => strandPose(line,[[0,0,0],[0,0,0]],.5),/zero-length/);
  assert.throws(() => lengthError([[0,0,0],[0,NaN,0]],1),/vertex 1/);
  assert.throws(() => lengthError(line,0),/length/);
  assert.throws(() => strandClearance(line,.1),/nonadjacent/);
  assert.throws(() => strandClearance(line,-1,line),/radius/);
  assert.throws(() => strandCrossing(line,line,line),/both poses/);
  assert.throws(() => strandCrossing(line,line,line,tri),/topology/);
  assert.throws(() => sheetPiercing(tri,faces),/indices/);
  assert.throws(() => sheetPiercing([...tri,...tri],[[0,0,0],[3,4,5]]),/Degenerate/);
  assert.throws(() => sheetPiercing(tri,[[0,1,2],[2,1,0]]),/disjoint/);
});

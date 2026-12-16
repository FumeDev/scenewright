// node --experimental-strip-types --test tools/test-carve.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {carve} from "../lib/scenewright/carve.ts";

const near = (a,b,tol=1e-12) => assert.ok(Math.abs(a-b) <= tol, a+" vs "+b);
const settings = {
  size:[.4,.08,.2], cells:[40,20], radius:.025,
  path:[[.5,[-.2,.09,0]], [1.5,[.2,.09,0]], [2,[.2,.18,0]]],
};
const index = (i,j) => j*41+i;

test("partial sweep leaves future and off-axis material intact, past cuts persist",()=>{
  const j = carve(settings);
  assert.deepEqual(j.center(0),[-.2,.09,0]);
  assert.deepEqual(j.center(1),[0,.09,0]);
  assert.deepEqual(j.center(3),[.2,.18,0]);
  assert.ok(j.heights(.49).every(v=>v===.08));
  const half = j.heights(1), end = j.heights(2);
  near(half[index(0,10)],.065);
  near(half[index(20,10)],.065);
  near(half[index(21,10)],.09-Math.sqrt(.025**2-.01**2));
  near(half[index(24,10)],.08);
  near(half[index(4,12)],.075);
  near(half[index(4,13)],.08);
  near(end[index(40,10)],.065);
  assert.deepEqual(end,j.heights(9));
  assert.deepEqual(half,j.heights(1));
  half[0] = 0;
  assert.equal(j.heights(1)[0],.08);
});

test("vertical plunge, held pose, side wall and isolated point",()=>{
  const j = carve({...settings,path:[[0,[0,.12,0]], [1,[0,.06,0]], [2,[0,.06,0]]]});
  near(j.heights(.5)[index(20,10)],.065);
  near(j.heights(1)[index(20,10)],.035);
  near(j.heights(1)[index(20,12)],.045);
  assert.deepEqual(j.heights(1),j.heights(2));
  const p = carve({...settings,path:[[1,[0,.06,0]]]});
  assert.deepEqual(j.heights(1),p.heights(1));
  const off = carve({...settings,path:[[0,[1,.06,1]]]});
  assert.ok(off.heights(1).every(y=>y===.08));
});

test("inclined pass bottoms at the tangent, even for vertices away from the centerline",()=>{
  const r = .025, slope = .15;
  const path = [[0,[-.2,.055,0]], [1,[.2,.115,0]]];
  const a = carve({...settings,path});
  const b = carve({...settings,path:[[0,path[1][1]], [1,path[0][1]]]});
  for (const z of [0,.01,.02]) {
    const idx = index(20,10+z*100);
    const expected = .085 - Math.sqrt((r*r-z*z)*(1+slope*slope));
    near(a.heights(1)[idx],expected);
    near(b.heights(1)[idx],expected);
  }
  const clipped = a.heights(.4);
  near(clipped[index(20,10)],.08);
  near(clipped[index(17,10)],.079-Math.sqrt(r*r-.01**2));
});

test("oblique reversing sweep agrees with independent dense sphere samples",()=>{
  const path = [[0,[-.15,.06,-.09]], [.36,[.17,.08,.08]], [.78,[.11,.14,-.03]], [1,[-.17,.065,.01]]];
  const job = carve({...settings,path,radius:.04});
  const samples = job.heights(.987);
  for (const [i,j] of [[6,3],[17,9],[28,14],[32,14],[29,8],[6,11],[29,4],[0,18]]) {
    const x = i*.01-.2, z = j*.01-.1;
    let expected = .08;
    for (let k=0;k<=20000;++k) {
      const p = job.center(.987*k/20000);
      const d2 = .04**2-(x-p[0])**2-(z-p[2])**2;
      if (d2>=0) expected = Math.min(expected,p[1]-Math.sqrt(d2));
    }
    near(samples[index(i,j)],expected,1e-7);
  }
});

test("a fast move between frames still cuts the whole span, and does not cut across corners",()=>{
  const j = carve({...settings,path:[
    [0,[-.2,.09,0]], [.002,[.2,.09,0]], [.005,[.2,.09,.1]],
    [.009,[-.2,.09,.1]], [.01,[-.2,.14,.1]],
  ]});
  const {deform:{frames}} = j.bake({fps:30,duration:1/30});
  assert.equal(frames.length,2);
  near(frames[1][index(20,10)][1],.065);
  near(frames[1][index(20,15)][1],.08);
  near(frames[1][index(40,15)][1],.065);
  near(frames[1][index(20,20)][1],.065);
});

test("audit distinguishes regrowth, unsupported removal and previously cut regions",()=>{
  const j = carve(settings), from = 1, to = 1.2;
  const before = j.heights(from), after = j.heights(to);
  const inspect = () => j.audit({from,to,before,after});
  assert.equal(inspect().error,0);
  // A monotonically shrinking height field can still be wrong.
  after[index(38,10)] -= .006;
  const report = inspect();
  assert.equal(report.kind,"unsupported removal");
  assert.equal(report.vertex,index(38,10));
  assert.match(report.detail,/vertex .*X .*Z .*1–1.2 s/);
  near(report.error,.006);
  after[index(0,10)] += .008;
  assert.equal(inspect().kind,"regrowth");
  near(inspect().error,.008);
  const lowered = j.heights(to);
  lowered[index(0,10)] -= .004;
  near(j.audit({from,to,before,after:lowered}).error,.004);
  lowered[index(30,10)] = .05;
  near(j.audit({from,to,before,after:lowered}).error,.025);
  const post = j.heights(4);
  post[index(40,10)] = .06;
  near(j.audit({from:3,to:4,before:j.heights(3),after:post}).error,.005);
});

function closedVolume({positions,triangles}) {
  let signed = 0;
  const edges = new Set();
  for (const [i,j,k] of triangles) {
    for (const [a,b] of [[i,j],[j,k],[k,i]]) {
      assert.notEqual(a,b);
      assert.ok(!edges.has([a,b].join()));
      edges.add([a,b].join());
    }
    const a=positions[i], b=positions[j], c=positions[k];
    signed += a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
  }
  for (const edge of edges) assert.ok(edges.has(edge.split(",").reverse().join()));
  assert.equal(positions.length - edges.size/2 + triangles.length,2);
  return signed/6;
}

test("closed mesh has outward winding and stable topology throughout a native deformation",()=>{
  for (const cells of [[1,1],[16,10],[5,3]]) {
    const j = carve({...settings,cells});
    near(closedVolume(j.mesh(0)),.4*.08*.2);
    const mesh = j.bake({fps:8,duration:1.53});
    assert.equal(mesh.deform.kind,"cache");
    assert.equal(mesh.deform.rate,8);
    const {frames} = mesh.deform;
    assert.equal(frames.length,14);
    for (let f=0;f<frames.length;f++) {
      const reference = j.mesh(f/8);
      assert.deepEqual(reference.triangles,mesh.triangles);
      assert.deepEqual(reference.positions,frames[f]);
      if (f) assert.equal(j.audit({from:(f-1)/8,to:f/8,before:frames[f-1],after:frames[f]}).error,0);
    }
    if (cells[0]===16) assert.ok(closedVolume(j.mesh(1.5))<closedVolume(j.mesh(0)));
    frames[1][0][1]-=.02;
    const result=j.audit({from:0,to:1/8,before:frames[0],after:frames[1]});
    near(result.error,.02);
    assert.equal(result.kind,"unsupported removal");
    frames[1][0][0]+=.1;
    assert.throws(()=>j.audit({from:0,to:1/8,before:frames[0],after:frames[1]}),/grid order/);
  }
});

test("refuse malformed states and oversized bakes before allocating frames",()=>{
  for (const bad of [
    {radius:0}, {radius:NaN}, {cells:[4,1.5]}, {size:[1,-1,1]}, {path:[]},
    {path:[[5,[0,.1,0]],[3,[0,.1,0]]]}, {path:[[0,[0,0,0]]]}, {path:[[0,[NaN,1,0]]]},
  ]) assert.throws(()=>carve({...settings,...bad}),/carve/);
  const j=carve(settings);
  assert.throws(()=>j.heights(NaN),/seconds/);
  assert.throws(()=>j.bake({fps:30,duration:600}),/64 MiB/);
  assert.throws(()=>j.bake({fps:0,duration:1}),/positive/);
  const before=j.heights(0), after=j.heights(1);
  assert.throws(()=>j.audit({from:2,to:1,before,after}),/after from/);
  assert.throws(()=>j.audit({from:0,to:1,before,after:[.1]}),/heights/);
  after[5]=NaN;
  assert.throws(()=>j.audit({from:0,to:1,before,after}),/non-finite/);
});

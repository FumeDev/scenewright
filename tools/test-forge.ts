// node --experimental-strip-types --test tools/test-forge.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { billet, rotary, turningProfile, type RotaryOptions } from "../lib/scenewright/forge.ts";

const near=(a:number,b:number,tol=1e-10)=>assert.ok(Math.abs(a-b)<tol,a+" vs "+b);
const base:RotaryOptions={height:.24,stock:.1,target:()=>.05,cells:[32,24],
  passes:[{during:[1,3],turns:10,bit:.03}]};

test("localized cut on first lap, monotonicity, untouched base, no regrowth after stopping",()=>{
  const job=rotary(base), first=job.radii(1+1/13);
  assert.ok(job.radii(1).every(r=>r===.1));
  near(first[24*32+16],.05,.00003);
  near(first[24*32],.1);
  near(first[16],.1);
  const end=job.radii(3);
  assert.ok(end.every((r,i)=>r<=first[i] && r>=.05-1e-10));
  assert.deepEqual(job.radii(9),end);
  assert.ok(job.finish().max<.003);
});

test("every emitted chip is on the actual cutter and a radius just reduced, including reverse feed",()=>{
  const job=rotary({...base,target:(u,a)=>.064+.009*Math.cos(a*4+u),
    passes:[{during:[1,3],turns:-9,bit:.026}]});
  const chips=job.chips(17);
  assert.equal(chips.length,17);
  assert.deepEqual(chips,job.chips(17));
  for (const {time,vertex,origin:[x,y,z],tangent} of chips) {
    const {center:[a,b],bit,yaw}=job.pose(time), angle=2*Math.PI*(vertex%32)/32-yaw*Math.PI/180;
    near(Math.hypot(x-a,y-b,z),bit);
    const r=job.radii(time)[vertex];
    assert.ok(r<job.radii(time-1e-7)[vertex]);
    near(x,r*Math.cos(angle)); near(z,r*Math.sin(angle)); near(y,Math.floor(vertex/32)*.01);
    near(tangent[2],Math.cos(angle));
  }
  assert.deepEqual(rotary({...base,target:()=>.1}).chips(50),[]);
});

test("compensation protects deep scallops, finer pass reaches valleys",()=>{
  const job=rotary({...base,stock:(u,a)=>.09+.004*Math.cos(4*a),
    target:(u,a)=>.05+.027*Math.cos(5*a+u),passes:[
      {during:[0,2],turns:10,bit:.038,allowance:.004},
      {during:[2.2,5],turns:-32,bit:.009,band:[0,1]}]});
  const rough=job.radii(2), fine=job.radii(5);
  rough.forEach((r,i)=>{
    const g=baseGoal(i);
    assert.ok(r>=g+.004-1e-9 && fine[i]>=g-1e-9 && fine[i]<=r);
  });
  function baseGoal(i:number){return .05+.027*Math.cos(5*Math.PI*2*(i%32)/32+Math.floor(i/32)/24);}
  assert.ok(job.finish().mean<job.finish(2).mean*.7);
  assert.ok(job.chips(8,1).every(c=>c.pass===1));
});

test("closed consistently wound mesh, frame replay catches loss, growth and missed cuts",()=>{
  const job=rotary(base), {triangles,deform:{frames}}=job.bake({fps:10,duration:3});
  const edges=new Map<string,number>();
  for (const [a,b,c] of triangles) for (const [x,y] of [[a,b],[b,c],[c,a]]) {
    const id=[Math.min(x,y),Math.max(x,y)].join(",");
    edges.set(id,(edges.get(id)??0)+Math.sign(x-y));
  }
  assert.ok([...edges.values()].every(v=>v===0));
  assert.equal(edges.size*2,triangles.length*3);
  for (let i=1;i<frames.length;i++) {
    near(job.audit({from:(i-1)/10,to:i/10,before:frames[i-1],after:frames[i]}).error,0);
    assert.deepEqual(frames[i],job.mesh(i/10).positions);
  }
  const audit=()=>job.audit({from:1,to:1.1,before:frames[10],after:frames[11]});
  frames[11][0][0]-=.01;
  near(audit().error,.01); assert.match(audit().detail,/unsupported/);
  frames[11][0][0]+=.02;
  assert.match(audit().detail,/regrowth/);
  frames[11]=frames[10];
  assert.match(audit().detail,/missed/);
});

test("bounded profile, bad inputs and cache guards",()=>{
  const p=turningProfile([[0,.05],[.3,.08],[.4,.06],[1,.07]]);
  for (let i=0;i<=100;i++) assert.ok(p(i/100)>=.05 && p(i/100)<=.08);
  near(p(.3),.08);
  assert.throws(()=>rotary({...base,target:()=>.101}));
  assert.throws(()=>rotary({...base,passes:[...base.passes,...base.passes]}));
  assert.throws(()=>rotary(base).bake({fps:120,duration:250}));
});

test("continuous chord clips between control poses, independently checked by dense ball sampling",()=>{
  const job=rotary({...base,stock:billet(.2,.2),subdivisions:1,cells:[8,12]});
  near(job.radii(0)[1],Math.sqrt(2)*.1);
  const t=1+.47*2/13, sample=job.radii(t);
  for (const i of [0,1,2,3,4,5]) {
    let best=job.radii(0)[i];
    for (let k=0;k<=20000;k++) {
      const {center:[x,y],yaw,bit}=job.pose(1+(t-1)*k/20000);
      const a=i*Math.PI/4-yaw*Math.PI/180, d=bit*bit-(x*Math.sin(a))**2-(y-.24)**2;
      if (d>=0 && Math.cos(a)>0) best=Math.min(best,x*Math.cos(a)-Math.sqrt(d));
    }
    near(sample[96+i],best,.00001);
  }
  const start=job.mesh(0).positions;
  start[5][1]+=.025;
  near(job.audit({from:0,to:.5,before:start,after:job.mesh(.5).positions}).error,.025);
});

test("a manual first groove can run below the protected target and survives later passes",()=>{
  const job=rotary({...base,park:.18,passes:[
    {during:[.5,1.5],bit:.008,trace:[[0,0,.5,.098],[.2,0,.5,.036],[1,90,.5,.036]]},
    {during:[2,4],bit:.02,turns:18},
  ]});
  const id=12*32;
  near(job.radii(.6)[id],.098);
  const groove=job.radii(1.5);
  near(groove[id],.036,.00002);
  near(groove[id+16],.1);
  near(job.radii(4)[id],groove[id]);
  near(job.finish().gouge,.014,.0001);
  assert.deepEqual(job.radii(1.95),groove);
  for (const t of [1.51,1.75,1.99]) {
    assert.equal(job.pose(t).active,false);
    near(job.pose(t).center[0],.18);
  }
  near(job.pose(1.55).bit,.008);
  near(job.pose(1.95).bit,.02);
});

test("sector cuts the selected side across the seam and preserves remote stock",()=>{
  const job=rotary({...base,passes:[
    {during:[0,2],bit:.012,sector:[335,385],strokes:10,band:[.3,.7]},
    {during:[3,4],bit:.012,trace:[[0,90,.2],[1,90,.8]]},
  ]});
  const i=12*32, first=job.radii(2);
  assert.ok(first[i]<.052);
  near(first[i+16],.1); near(first[0],.1); near(first[i+8],.1);
  assert.ok(job.radii(4)[i+8]<.052);
  assert.equal(job.finish().gouge,0);
  assert.throws(()=>rotary({...base,passes:[{during:[0,1],bit:.01,trace:[[0,0,.4],[1,0,.4,.05]]}]}));
});

test("tilted and translated mount agrees across world-space cutter and stock",()=>{
  const job=rotary({...base,mount:{origin:[3,1,2],axis:[1,.2,.7],radial:[2,1,0]}});
  for (const {time,origin} of job.chips(8)) {
    const {yaw,bit}=job.pose(time), [x,y,z]=origin, a=yaw*Math.PI/180;
    const [u,v,w]=job.worldStock(time,[x*Math.cos(a)-z*Math.sin(a),y,z*Math.cos(a)+x*Math.sin(a)]);
    const [p,q,r]=job.worldTool(time);
    near(Math.hypot(u-p,v-q,w-r),bit);
    const point=job.world(origin);
    near(u,point[0]); near(v,point[1]); near(w,point[2]);
  }
  assert.throws(()=>rotary({...base,mount:{axis:[1,0,0],radial:[1,0,0]}}));
});

test("packed sparse histories equal every radius in the native cache and do not grow during holds except for poses",()=>{
  const job=rotary(base), fps=11,duration=4;
  const frames=job.bake({fps,duration}).deform.frames;
  let bytes="";
  const make=(count:number,o:{bytes?:string}={})=>{bytes=o.bytes!;return {kind:"buffer" as const,id:"test",count};};
  const part=job.surface(make,{fps,duration});
  part.bindings!();
  const data=Buffer.from(bytes,"base64"), f=(i:number)=>data.readFloatLE(i*4);
  assert.equal(data.length,part.bytes);
  for (let frame=0;frame<fps*duration;frame++) for (let i=0;i<32*25;i++) {
    const header=4*fps*duration+2*i;
    let k=f(header);
    while(k+1<f(header+1) && f(2*k+2)<=frame) k++;
    const [x,,z]=frames[frame][i];
    near(f(2*k+1),Math.hypot(x,z),1e-7);
  }
  const longer=job.surface(make,{fps,duration:duration+25});
  assert.equal(longer.bytes-part.bytes,16*25*fps);
});

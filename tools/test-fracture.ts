// node --experimental-strip-types --test tools/test-fracture.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {fracture,type BrittlePanel,type FractureSpec} from "../lib/scenewright/fracture.ts";

const near=(a:number,b:number,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+" vs "+b);
const slab:BrittlePanel={name:"plate",center:[0,1,0],size:[1,.5,.04],cells:[5,1],
  jitter:0,wave:2,strength:.5,decay:2,support:["bottom"]};
const config:FractureSpec={fps:30,duration:4,panels:[slab],
  drivers:[{name:"sphere",radius:.08,path:[[0,[0,1,1.1]],[1,[0,1,-.9]]]}]};

test("swept contact, propagation delay, subframe onset and no pre-contact change",()=>{
  const s=fracture(config);
  assert.equal(s.pieces.length,5);
  near(s.events[0].time,.5);
  near(s.events[0].point[2],.02);
  assert.deepEqual(s.status(.4999),{attached:5,anchors:5,released:0});
  s.pieces.forEach((p,i)=>{
    near(p.release,.5+.1*Math.abs(i-2));
    assert.deepEqual(s.pose(i,p.release-.000001).position,p.center);
  });
  assert.equal(s.events.filter(e=>e.kind==="contact").length,1);
  assert.equal(s.emissions({count:3}).length,3);
  assert.deepEqual(s.emissions()[0].origin,s.events[0].point);
  near(s.audit(2).error,0);
});

test("edge and corner proximity matter, even at high speed",()=>{
  const run=(x:number,y:number)=>fracture({...config,drivers:[{name:"probe",radius:.08,
    path:[[0,[x,y,1]],[.01,[x,y,-1]]]}]});
  assert.equal(run(.56,1.31).events.length,0);
  const s=run(.55,1.29);
  const z=.02+Math.sqrt(.08**2-.05**2-.04**2);
  near(s.events[0].time,(1-z)/200);
  near(s.audit(1).error,0);
});

test("below-threshold contact does not break or emit cracks",()=>{
  const s=fracture({...config,panels:[{...slab,strength:2.01}]});
  assert.equal(s.status(4).released,0);
  assert.equal(s.events.length,1);
  assert.deepEqual(s.emissions({kind:"crack"}),[]);
});

test("cutting the only bridge releases its island and preserves the supported side",()=>{
  const s=fracture({...config,panels:[{...slab,support:["left"],decay:.01}]});
  assert.equal(s.status(1).attached,2);
  assert.deepEqual(s.events.filter(e=>e.kind==="unsupported").map(e=>e.piece).sort(),[3,4]);
  near(s.audit(1).error,0);
});

test("link can carry a panel or transmit a delayed break",()=>{
  const panels:BrittlePanel[]=[{...slab,cells:[1,1]},{...slab,name:"hung",center:[1.4,1,0],cells:[1,1],support:[]}];
  assert.throws(()=>fracture({...config,panels}),/unsupported/);
  const links:FractureSpec["links"]=[{from:["plate",.5,.5],to:["hung",.5,.5]}];
  const s=fracture({...config,panels,links});
  near(s.pieces[1].release,.5);
  assert.equal(s.events.find(e=>e.piece===1)?.kind,"unsupported");
  panels[1].support=["left"];links[0].gain=.85;
  near(fracture({...config,panels,links}).pieces[1].release,1.2);
});

test("falling corner triggers a second panel after actual contact",()=>{
  const s=fracture({...config,panels:[{...slab,transfer:.1},
    {...slab,name:"tray",normal:[0,1,0],size:[2,1,.03],center:[0,.35,0],cells:[7,4]}]});
  const hit=s.events.find(e=>typeof e.source==="number"&&e.kind==="contact")!;
  assert.ok(hit.time>.5);
  assert.equal(s.status(hit.time-.00001,"tray").released,0);
  assert.ok(s.status(hit.time+.01,"tray").released>0);
  near(hit.point[1],.365);
  near(s.audit(4).error,0);
});

test("rotating corners clear floor, bounce, settle flat, and audit detects bad readback",()=>{
  const s=fracture(config);
  for(let i=0;i<=190;i++)near(s.audit(4*i/190).error,0);
  for(const b of s.pieces) {
    const times=s.events.filter(e=>e.piece===b.id);
    assert.ok(times.some(e=>e.kind==="bounce"));
    assert.ok(times.some(e=>e.kind==="rest"));
    near(Math.abs(s.pose(b.id,4).w[1]),1);
    near(Math.min(...b.vertices.map((_,i)=>s.point(b.id,i,4)[1])),0);
    assert.deepEqual(s.pose(b.id,3),s.pose(b.id,4));
  }
  near(s.audit(.25,(i,v)=>{
    const p=s.point(i,v,.25);if(i===3&&v===2)p[0]+=.05;return p;
  }).error,.05);
});

test("dense seeded Voronoi tiling preserves area, symmetric bonds, deterministic timeline",()=>{
  const options={...config,panels:[{...slab,cells:[27,15] as [number,number],jitter:.9}]};
  const s=fracture(options);
  let area=0;
  for(const b of s.pieces) {
    for(const id of b.neighbors)assert.ok(s.pieces[id].neighbors.includes(b.id));
    const front=b.vertices.slice(0,b.vertices.length/2);
    front.forEach(([x,y],i)=>{
      const [a,c]=front[(i+1)%front.length];
      area+=(x*c-a*y)/2;
    });
  }
  near(area,.5);
  assert.deepEqual(s.events,fracture(options).events);
});

test("driver penetration of a surviving plate and missing GPU corners are diagnosed",()=>{
  const s=fracture({...config,panels:[{...slab,strength:10}]});
  near(s.clearance(.5).error,0);
  near(s.clearance(.55).error,.08);
  assert.match(s.clearance(.55).detail,/sphere/);
  const scene={id:"surface",row:(_panel:string,_u:number,_v:number,i:number)=>i};
  const sample=s.pieces.map(b=>s.point(b.id,0,.5));
  const gpu={rows:()=>sample};
  near(s.gpuAudit(.5,scene,gpu).error,0);
  sample[2][0]-=.02;
  near(s.gpuAudit(.5,scene,gpu).error,.02);
  sample.pop();
  assert.throws(()=>s.gpuAudit(.5,scene,gpu),/readback size/);
});

test("tilted contact and packed body transforms survive oblique projection",()=>{
  const d=1/Math.sqrt(2);
  const s=fracture({...config,panels:[{...slab,normal:[0,d,d]}],drivers:[{
    name:"plunger",radius:.08,path:[[0,[0,1+1.1*d,1.1*d]],[1,[0,1-.9*d,-.9*d]]]}]});
  near(s.events[0].time,.5);
  near(s.audit(1).error,0);
  let raw=Buffer.alloc(0);
  const part=s.surface((count,o={})=>{
    raw=Buffer.from(o.bytes!,"base64");return {kind:"buffer",count,id:o.id!};
  });
  part.bindings!();
  const at=(row:number,col:number)=>raw.readFloatLE((row*4+col)*4);
  const panel=part.patches.plate;
  const id=2,edge=8,base=at(edge,1),frame=base+3*11;
  near(at(edge,0),id);
  near(at(edge,3),.5);
  assert.deepEqual(panel.rest![edge*4],s.pieces[id].vertices[0]);
  const rest=panel.rest![edge*4].map((x,i)=>x-at(base+i,3));
  const local=rest.map((_,i)=>rest.reduce((sum,x,j)=>sum+x*at(base+i,j),0));
  s.point(id,0,.5+11/60).forEach((x,i)=>{
    const p=at(frame+i,3)+local.reduce((sum,q,j)=>sum+q*at(frame+j,i),0);
    near(x,p,2e-7);
  });
});

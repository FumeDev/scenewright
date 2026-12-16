// node --experimental-strip-types --test tools/test-drivekit.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {driveKit,linkChain,type DriveSpec,type Lever,type Finger} from "../lib/scenewright/drivekit.ts";

type V=[number,number,number];
const dist=(a:V,b:V)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const near=(a:number,b:number,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,a+" vs "+b);
const lever:Lever={name:"one",point:[0,.16,.1],size:[.11,.04,.1],pivot:[0,.14,-.05],angle:18,stem:.012};
const finger:Finger={name:"one",root:[0,.34,-.126],pole:[0,.58,.15],lengths:[.17,.16,.082],pad:.024,radius:.012,hover:.04};
const spec:DriveSpec={levers:[lever],fingers:[finger],presses:[{lever:"one",at:1}],
  defaults:{approach:.15,down:.25,hold:.25,lift:.15}};

test("3D chain conserves all lengths inside, outside and at singularities",()=>{
  for(const lengths of [[.4,.2],[.1,.1,.1],[.39,.07,.02],[.12,.04,.19,.11,.07]]) {
    for(const target of [[0,0,0],[.01,.05,-.07],[1,2,3],[.3,0,0],[0,0,.1]] as V[]) {
      const r=linkChain({root:[0,0,0],pole:[0,0,1],approach:[0,0,1],target,lengths});
      lengths.forEach((l,i)=>near(dist(r.joints[i],r.joints[i+1]),l));
      const d=Math.hypot(...target);
      near(r.error,Math.max(0,d-r.far,r.near-d));
    }
  }
});

test("physical contact precedes motion, persists at a material offset, and clears on release",()=>{
  const job=driveKit({...spec,presses:[{lever:"one",at:1,offset:[.02,.035]}]});
  near(job.lever("one",.99).depth,0);
  near(job.lever("one",1).depth,0);
  assert.equal(job.finger("one",.999).lever,undefined);
  for(let k=0;k<=50;k++) {
    const t=1+k/100,cap=job.lever("one",t),arm=job.finger("one",t);
    near(dist(arm.contact,cap.seat([.02,.035])),0);
    near(dist(cap.point,lever.pivot!),dist(lever.point,lever.pivot!));
    near(job.audit(t).error,0);
  }
  const at=1.54,c=job.lever("one",at),f=job.finger("one",at);
  assert.equal(f.lever,undefined);
  assert.ok(dist(c.seat([.02,.035]),f.contact)>.001);
  assert.ok(c.depth>0&&c.depth<1);
  near(job.lever("one",1.8).depth,0);
  near(job.scan({fps:30,duration:2,substeps:4,margin:.001}).error,0);
});

test("orientation independent hinge, equivalent cyclic permutation of axes",()=>{
  const cycle=([x,y,z]:V):V=>[z,x,y];
  const a=driveKit(spec),b=driveKit({...spec,
    levers:[{...lever,axis:cycle([1,0,0]),normal:cycle([0,1,0]),point:cycle(lever.point),pivot:cycle(lever.pivot!)}],
    fingers:[{...finger,pole:cycle(finger.pole as V),root:cycle(finger.root as V)}]});
  for(const t of [.85,1,1.1,1.4,1.54,2]) {
    a.finger("one",t).joints.forEach((p,i)=>near(dist(cycle(p),b.finger("one",t).joints[i]),0));
    near(b.audit(t).error,0);
  }
});

test("spring travel and latch, detent, reset, threshold and decay have independent clocks",()=>{
  const linear:Lever={name:"one",size:lever.size,point:lever.point,travel:.035};
  const job=driveKit({...spec,levers:[{...linear,response:"latch",detent:true}],
    presses:[...spec.presses,{at:2.1,lever:"one",depth:.6}],resets:[{lever:"one",at:1.75}]});
  near(job.lever("one",1.24).output,0);
  near(job.lever("one",1.25).output,1);
  near(job.lever("one",1.72).depth,1);
  near(job.lever("one",1.75).output,0);
  near(job.lever("one",1.75).depth,1);
  near(job.lever("one",1.99).depth,0);
  near(job.lever("one",2.36).output,.6);
  const decay=driveKit({...spec,levers:[{...linear,response:"decay",decay:.25}]});
  near(decay.lever("one",1.5).output,Math.exp(-1));
  const light=driveKit({...spec,levers:[{...linear,response:"toggle",threshold:.6}],
    presses:[{at:1,lever:"one",depth:.5},{at:2,lever:"one"},{at:3,lever:"one"}]});
  near(light.lever("one",1.6).output,0);
  near(light.lever("one",2.6).output,1);
  near(light.lever("one",3.6).output,0);
  assert.equal(light.events.filter(e=>e.kind==="fire").length,2);
});

test("rapid second stroke inherits returning cap without a discontinuity",()=>{
  const job=driveKit({...spec,presses:[...spec.presses,{lever:"one",at:1.56}]});
  const next=job.lever("one",1.56);
  assert.ok(next.depth>0&&next.depth<1);
  near(next.depth,job.lever("one",1.56-1e-8).depth,1e-6);
  near(job.audit(1.56).error,0);
  assert.ok(!job.finger("one",1.53).lever);
});

test("one moving mount can transfer between two levers, no stale pad contact",()=>{
  const second:Lever={...lever,name:"two",point:[.14,.16,.1],pivot:[.14,.14,-.05]};
  const job=driveKit({...spec,levers:[lever,second],
    fingers:[{...finger,root:t=>[.055+.01*Math.cos(t),.34,-.126],home:[.071,.25,.103]}],
    presses:[...spec.presses,{lever:"two",finger:"one",at:2.6}]});
  near(job.scan({duration:4,fps:60}).error,0);
  near(job.finger("one",2.05).center[0],.071);
  assert.equal(job.finger("one",2.05).lever,undefined);
  near(job.finger("one",2.75).contact[0],.14);
});

test("plate and capsule obstructions, measured slip, and unreachable commands fail with witnesses",()=>{
  const arm=driveKit(spec).finger("one",1.24);
  const p=arm.joints[1];
  const blocked=driveKit({...spec,obstacles:[{a:p,b:p,radius:.02,name:"post"}]});
  assert.ok(blocked.audit(1.24).error>.02);
  assert.match(blocked.audit(1.24).detail,/post/);
  const base=driveKit({...spec,keepouts:[{name:"deck",center:[0,.05,.1],size:[.5,.09,.5]}]});
  assert.match(base.audit(1.25).detail,/deck/);
  const short=driveKit({...spec,fingers:[{...finger,lengths:[.05,.05]}]});
  assert.ok(short.audit(1.25).reach>.1);
  const rig=driveKit(spec),pose=rig.pose(1.3);
  pose.fingers[0].contact[0]+=.008;
  near(rig.audit(1.3,0,pose).contact,.008);
});

test("invalid and conflicting commands are rejected",()=>{
  assert.throws(()=>driveKit({...spec,presses:[...spec.presses,...spec.presses]}),/overlap/);
  assert.throws(()=>driveKit({...spec,resets:[{at:1.25,lever:"one"}]}),/reset/);
  assert.throws(()=>driveKit({...spec,presses:[{at:0,lever:"one",offset:[.1,0]}]}),/outside/);
  assert.throws(()=>driveKit({...spec,levers:[{...lever,detent:true}],presses:[...spec.presses,{at:2,lever:"one"}]}),/reset/);
  assert.throws(()=>driveKit({...spec,levers:[{...lever,angle:-2}]}),/hinge/);
});

test("moving carriage transforms the mount and pole without drifting across a held cap",()=>{
  const job=driveKit({...spec,carriage:{position:t=>[.01*t,0,0],axis:[0,1,0],angle:t=>5*t}});
  for(const t of [1,1.15,1.25,1.43,1.5]) {
    const pose=job.finger("one",t);
    near(dist(pose.joints[0],job.world(finger.root as V,t)),0);
    near(dist(pose.contact,job.lever("one",t).point),0);
    near(job.audit(t).error,0);
  }
});

test("master changes released damping without introducing displacement or velocity jumps",()=>{
  const job=driveKit({...spec,
    levers:[{...lever,response:"decay",frequency:2,decay:.25,heldDecay:1},
      {...lever,name:"master",point:[.3,.16,.1],pivot:[.3,.14,-.05]}],
    fingers:[finger,{...finger,name:"master",root:[.3,.34,-.126],pole:[.3,.58,.15]}],
    presses:[...spec.presses,{at:1.5,lever:"master",hold:.5}],
    masters:[{lever:"master",decay:2}]});
  const ring=(t:number)=>job.lever("one",t);
  near(ring(1.25).velocity,4*Math.PI);
  near(ring(1.5).output,Math.exp(-.25));
  near(ring(1.75).output,Math.exp(-1.25));
  near(ring(2.25).output,Math.exp(-1.5));
  near(ring(2.5).output,Math.exp(-2.5));
  for(const time of [1.5,1.75,2.25]) {
    const a=ring(time-1e-9),b=ring(time+1e-9);
    near(a.motion,b.motion,1e-6);near(a.velocity,b.velocity,1e-6);
  }
});

test("retrigger imparts a velocity impulse and leaves displacement continuous",()=>{
  const job=driveKit({...spec,levers:[{...lever,response:"decay",frequency:2,decay:2}],
    presses:[...spec.presses,{at:1.88,lever:"one",depth:.7}]});
  const a=job.lever("one",2.13-1e-9),b=job.lever("one",2.13+1e-9);
  near(a.motion,b.motion,1e-6);near(b.velocity-a.velocity,4*Math.PI*.7,1e-6);
});

test("downstroke exactly on a frame fires on that frame",()=>{
  const job=driveKit({...spec,levers:[{...lever,response:"latch"}],presses:[{at:.55,down:.15,lever:"one"}]});
  near(job.lever("one",20/30).output,0);
  near(job.lever("one",21/30).output,1);
  near(job.events.find(e=>e.kind==="fire")!.time,.7);
});

test("spring return, pad clearance and release use separate clocks",()=>{
  const k=driveKit(spec);
  const [s]=k.timeline();
  near(s.release,1.5);
  near(s.clear,1.65);
  near(s.rest!,1.71);
  assert.ok(k.lever("one",s.clear).depth>0);
  near(k.lever("one",s.rest!).depth,0);
  const [frame]=k.timeline(30);
  assert.deepEqual([frame.touch,frame.bottom,frame.release,frame.clear,frame.rest],[30,38,45,50,52]);
  const two=driveKit({...spec,presses:[...spec.presses,{at:1.6,lever:"one"}]});
  assert.equal(two.timeline()[0].rest,null);
  near(two.timeline()[0].clear,1.55);
  const l=driveKit({...spec,levers:[{...lever,detent:true}],resets:[{lever:"one",at:2}]});
  near(l.timeline()[0].rest!,2.21);
  assert.equal(driveKit({...spec,levers:[{...lever,detent:true}]}).timeline()[0].rest,null);
  assert.throws(()=>two.timeline(0));
});

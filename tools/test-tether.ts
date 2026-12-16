// node --experimental-strip-types --test tools/test-tether.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {ropePath,ropeTube,ropeClearance} from "../lib/scenewright/rope.ts";
import {strandClearance,strandCrossing,lengthError} from "../lib/scenewright/strand.ts";
import {tether,tetherPlayback} from "../lib/scenewright/tether.ts";

const radius=.012,segments=40;
const path=ropePath({radius,bend:.22,through:[[-.4,.65,0],[0,.3,0],[.4,.65,0]]});
const initial=path.fit(path.length);
const pins=[0,1].map(u=>({u,at:(t:number)=>[(u*2-1)*(.4+.097*(.5-.5*Math.cos(3*t))),.65,0]}));
const setup={initial,pins,segments,fps:24,duration:1};
const near=(a:number,b:number,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,a+" vs "+b);

test("30s tightening and release, moving grips, local and global length",()=>{
  const sim=tether({...setup,duration:30,strict:true});
  assert.equal(sim.bake.frames.length,721);
  assert.ok(sim.worst.error<=radius*.001,sim.worst.detail);
  for(const [i,p] of sim.bake.frames.entries()){
    assert.deepEqual(p[0],pins[0].at(i/24));assert.deepEqual(p[segments],pins[1].at(i/24));
    assert.ok(lengthError(p,path.length).error<.0004);
    assert.equal(strandClearance(p,radius).error,0);
  }
});
test("release a moving grip, free fall and floor contact",()=>{
  const initial=ropePath({radius,through:[[0,.5,0],[1,.5,0]]}).fit(1);
  const pins=[0,.5,1].map(u=>({u,at:(t:number)=>t<=.25?[u,.5+t,0]:null}));
  const sim=tether({...setup,pins,initial,floor:0,damping:0});
  assert.ok(sim.stepsTaken>120);
  assert.ok(sim.pose(.2916666667).at(.5)[1]>.75);
  near(sim.pose(1).at(.5)[1],radius*1.02,1e-6);
  for(const p of sim.bake.frames.flat())assert.ok(p[1]>=radius);
});
test("moving capsule catches an edge between vertices",()=>{
  const initial=ropePath({radius,through:[[-.5,.5,0],[.5,.5,0]]}).fit(1);
  const guards=(t:number)=>[{a:[0,.3+.3*t,-.2],b:[0,.3+.3*t,.2],radius:.045}];
  const sim=tether({...setup,segments:25,initial,pins:[],guards});
  for(let f=0;f<=24;f++){
    const pose=sim.pose(f/24);
    const check=ropeClearance(pose,25,guards(f/24));
    assert.equal(check.error,0,check.detail);
    // The material is free to slide over the support. Test the actual
    // x=0 crossing of the polyline, including a mid-edge contact.
    const p=pose.points(25),axisY=.3+.3*f/24;
    const j=p.findIndex(v=>v[0]>=0);
    assert.ok(j>0);
    const a=p[j-1],b=p[j],y=a[1]-a[0]*(b[1]-a[1])/(b[0]-a[0]);
    assert.ok(y>=axisY+.057);
    if(f===4)near(y,axisY+.057, .0003);
  }
});
test("saved bake round trips, random seeks and ring identity",()=>{
  const motion=tether(setup);
  const copy=tetherPlayback(JSON.parse(JSON.stringify(motion.bake)));
  const tube=ropeTube({...setup,pose:copy.pose});
  for(let f=23;f>=0;f--){
    const p=copy.pose(f/24).points(segments);
    assert.deepEqual(p,motion.bake.frames[f]);
    near(copy.pose(f/24).chordBound(segments),0);
    for(let i=0;i<=segments;i++){
      const ring=tube.data[f*(segments+1)+i];
      near(Math.hypot(...p[i].map((x,j)=>x-ring.p[j])),0);
      near(Math.hypot(...ring.x),radius);
    }
  }
});
test("loose trefoil tightens without any saved-frame clearance or sweep failures",()=>{
  const through=Array.from({length:37},(_,i)=>{
    const a=Math.PI+.42+i*(2*Math.PI-.84)/36;
    return [.14*(Math.sin(a)+2*Math.sin(2*a)),.6-.14*(Math.cos(a)-2*Math.cos(2*a)),.07*Math.sin(3*a)];
  });
  through.unshift([.64,1,.07]);
  through.push([-.64,1,-.07]);
  const route=ropePath({radius:.023,bend:.031,through});
  const sim=tether({initial:route.fit(route.length),segments:68,duration:3,fps:30,iterations:48,
    pins:[0,1].map(u=>({u,at:(t:number)=>[(1-2*u)*(.64+.395*(1-Math.cos(2*t))),1,(1-2*u)*.07]}))});
  assert.ok(sim.worst.error<.0005,sim.worst.detail);
  let gap=Infinity;
  for(const [i,p] of sim.bake.frames.entries()){
    const self=strandClearance(p,.023);
    gap=Math.min(gap,self.clearance);
    assert.equal(self.error,0,self.detail);
    if(i)assert.equal(strandCrossing(sim.bake.frames[i-1],p).count,0);
    assert.ok(lengthError(p,route.length).error<.003);
  }
  assert.ok(gap<.001,"expected actual self contact");
});
test("pin and convergence diagnostics identify the failing constraint",()=>{
  assert.throws(()=>tether({...setup,pins:[{u:.111,at:()=>[0,0,0]}]}),/link boundary/);
  assert.throws(()=>tether({...setup,pins:[pins[0],{u:1,at:()=>[2,0,0]}]}),/available length/);
  assert.throws(()=>tether({...setup,segments:65}),/diameter/);
  assert.throws(()=>tether({...setup,strict:true,iterations:1,tolerance:1e-12}),/link/);
  assert.throws(()=>tether({...setup,pins:[{u:0,at:t=>t===0?[-.4,.65,0]:[0,.65,0]}]}),/sudden/);
});
test("axial compression without gravity follows an artist-selected plane",()=>{
  const initial=ropePath({radius,through:[[-.5,.5,0],[.5,.5,0]]}).fit(1);
  const pins=[0,1].map(u=>({u,at:(t:number)=>[(u-.5)*(1-.2*t),.5,0]}));
  const sim=tether({...setup,initial,pins,gravity:[0,0,0],sag:[0,0,1]});
  assert.ok(sim.pose(.04166666667).at(.5)[2]>0);
  for(const p of sim.bake.frames){
    near(p[20][1],.5);
    assert.ok(lengthError(p,1).error<.0005);
  }
});

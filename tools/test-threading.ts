// Node 22.15+   node --experimental-strip-types --test tools/test-threading.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {lengthError,strandCrossing} from "../lib/scenewright/strand.ts";
import {ropeTube} from "../lib/scenewright/rope.ts";
import type {ThreadOptions,ThreadGuide} from "../lib/scenewright/threading.ts";
const hooks=registerHooks({resolve(id,ctx,next){
  if(id==="scenewright/rope")return {shortCircuit:true,url:new URL("../lib/scenewright/rope.ts",import.meta.url).href};
  return next(id,ctx);
}});
const {threading,threadSweep}=await import("../lib/scenewright/threading.ts");
hooks.deregister();
const near=(a:number,b:number,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+" vs "+b);
const distance=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));

test("off-frame crossing with safe endpoints and a finite-thickness near miss",()=>{
  const pose=(z:number)=>[[-1,0,0],[1,0,0],[0,-1,z],[0,1,z]];
  const a=pose(-.78),b=pose(2.03);
  assert.ok(threadSweep(a,a,.02).safe&&threadSweep(b,b,.02).safe);
  const sweep=threadSweep(a,b,.02);
  assert.ok(!sweep.safe&&sweep.witness!.clearance<0);
  assert.equal(strandCrossing(a,b).error,1);
  assert.ok(threadSweep(pose(.08),pose(.041),.02).safe);
  assert.ok(!threadSweep(pose(.08),pose(.039),.02).safe);
});

test("moving torus clips mid-edge between safe poses",()=>{
  const options:ThreadOptions={length:.7,radius:.01,rate:1,anchor:0,
    keys:[-1.25,.75].map((z,time)=>({time,material:.35,via:[[0,0,0],[1,0,0]],
      eyes:{ring:{center:[0,0,z],axis:[0,0,1],across:[1,0,0],inner:.1,wire:.02}}}))};
  const {audit}=threading({...options,strict:false});
  assert.ok(!audit.safe&&audit.witness!.time>.5&&audit.witness!.time<.75);
  assert.ok(audit.witness!.clearance<.0003);
  assert.throws(()=>threading(options),/Aperture ring.*material.*intermediate pose/);
});
const options:ThreadOptions={
  radius:.016,length:1.8,anchor:0,
  keys:[[-.18,.8,0],[.27,.85,1.3],[.15,.97,2.4],[-.15,1.1,3.5]].map(([depth,material,time])=>({
    time,material,via:[{bight:"fold",eye:"loop",depth,half:.08,back:.36}],
    eyes:{loop:{center:[.04*time,.35+.04*Math.sin(2*time),0],axis:[Math.sin(time*.2),0,Math.cos(time*.2)],across:[1,0,0],inner:.135,wire:.023}}
  }))
};
test("moving oblique eye, exact arclength between keys and two opposite passages",()=>{
  const plan=threading(options);
  assert.ok(plan.audit.safe&&plan.audit.tests>0);
  assert.deepEqual(plan.events.map(e=>[e.mark,e.direction]),[["anchor",1],["anchor",-1]]);
  assert.equal(plan.passages("loop",0).length,0);
  assert.deepEqual(plan.passages("loop",1.3).map(e=>e.direction),[1,-1]);
  assert.equal(plan.passages("loop",3.5).length,0);
  for(const key of options.keys){
    const mark=plan.guide(0,key.time)!;
    near(mark.material,key.material);
    near(distance(mark.position,plan.pose(key.time).at(key.material)),0);
  }
  for(let k=0;k<=111;k++){
    const t=3.5*k/111,vertices=plan.polyline(t),pose=plan.pose(t);
    near(lengthError(vertices.map(v=>v.position),1.8).error,0,1e-10);
    for(let j=1;j<vertices.length;j++)
      near(distance(vertices[j-1].position,vertices[j].position),vertices[j].material-vertices[j-1].material,1e-10);
    for(const hit of plan.passages("loop",t)){
      near(distance(hit.position,pose.at(hit.material)),0);
      assert.ok(hit.clearance>.035);
    }
  }
});
test("free end passes through an actual moving bight, tightens and slips free",()=>{
  const keys=[[0,-.09,.11,3.09],[1.1,.42,.11,2.91],[2.3,.42,.11,2.07],[3.25,.28,.06,2.23],[4.6,.42,.1,2.9]]
    .map(([time,depth,half,material])=>({time,material,
      eyes:{ring:{center:[.04*Math.sin(time),.65,0],axis:[0,1,0],across:[1,0,0],inner:.17,wire:.024}},
      via:[[-.54,.33,0],{bight:"loop",eye:"ring",depth,half,back:.32},[.12,.14,-.38],[0,.32,-.54],{through:"loop",run:.36}]}));
  const plan=threading({keys,length:3.28,radius:.018,anchor:3});
  assert.deepEqual(plan.events.map(e=>[e.eye,e.mark,e.direction]),[["ring","bight",1],["loop","end",1],["loop","end",-1]]);
  for(const e of plan.events){
    near(distance(e.position,plan.pose(e.time).at(e.material)),0);
    if(e.mark==="end")assert.ok(plan.window("loop",e.time).present);
  }
  assert.equal(plan.passages("loop",1.3).length,0);
  assert.equal(plan.passages("loop",2.3).length,1);
  assert.equal(plan.passages("loop",3.25).length,1);
  assert.equal(plan.passages("loop",4.6).length,0);
  const tube=ropeTube({fps:24,duration:4.6,segments:320,pose:plan.pose});
  assert.ok(tube.chordBound<.0006);
  assert.ok(plan.audit.safe);
});
test("crossing marks preserve their order and allow material to slide",()=>{
  const cross=(over:boolean)=>({cross:"X",center:[0,0,0],direction:over?[1,0,0]:[0,1,0],normal:[0,0,1],over,run:.25});
  const via=[cross(true),[.46,0,.08],[.46,-.45,.08],[0,-.45,-.05],cross(false)];
  const run=(via:ThreadGuide[])=>threading({length:2.7,radius:.012,anchor:0,keys:[{time:0,material:.32,via},{time:1,material:.46,via}]});
  const plan=run(via);
  for(const t of [0,.1234,.9,1]){
    const top=plan.guide(0,t)!,bottom=plan.guide(4,t)!;
    near(top.position[2],.0168);near(bottom.position[2],-.0168);
    assert.ok(bottom.material>top.material);
    near(distance(top.position,bottom.position),.0336);
  }
  assert.throws(()=>run(via.slice(0,-1)),/Missing opposite/);
  assert.throws(()=>run([...via.slice(0,-1),cross(true)]),/one over/);
});
test("a cropped-away fold never counts as a usable window",()=>{
  const plan=threading({...options,keys:options.keys.map(k=>({...k,material:.01}))});
  assert.ok(!plan.window("fold",1.3).present);
  assert.deepEqual(plan.passages("fold",1.3),[]);
});
test("malformed apertures and ambiguous topology give actionable errors",()=>{
  assert.throws(()=>threading({...options,anchor:5}),/Anchor/);
  assert.throws(()=>threading({...options,radius:.04}),/Widen/);
  assert.throws(()=>threading({...options,keys:[options.keys[0],{...options.keys[1],via:[[0,0,0]]}]}),/Keep guide order/);
  assert.throws(()=>threading({...options,keys:[options.keys[0],{...options.keys[1],via:[]}]}),/Slip an endpoint/);
  assert.throws(()=>threading({...options,keys:options.keys.map(k=>({...k,eyes:{}}))}),/Missing host/);
});
test("a single passage accepts a virtual mark past either tip for full pull-through",()=>{
  const plan=threading({length:1,radius:.013,anchor:0,
    eyes:{eye:{center:[0,0,0],axis:[0,0,1],across:[1,0,0],inner:.06,wire:.01}},
    keys:[1.5,-.5].map((material,time)=>({time,material,via:[{through:"eye",run:.2}]}))});
  assert.equal(plan.guide(0,0),null);
  assert.equal(plan.guide(0,1),null);
  assert.deepEqual(plan.events.map(e=>[e.mark,e.direction]),[["end",1],["start",1]]);
  near(plan.passages("eye",.5)[0].material,.5);
  near(plan.pose(.5).at(.5)[2],0);
});
test("adaptive re-solving preserves the small gap of a rotating overpass",()=>{
  const keys=[0,1].map(time=>{
    const a=time*.54,c=Math.cos(a),s=Math.sin(a);
    const rotate=(x:number,y:number,z:number)=>[x,y*c-z*s,y*s+z*c];
    const crossing=(over:boolean)=>({cross:"X",center:[0,0,0],normal:rotate(0,0,1),
      direction:over?[1,0,0]:rotate(0,1,0),over,run:.25,lift:.0123});
    return {time,material:.32,via:[crossing(true),rotate(.46,0,.08),rotate(.46,-.45,.08),rotate(0,-.45,-.05),crossing(false)]};
  });
  const plan=threading({length:2.7,radius:.012,gap:.00058,anchor:0,rate:1,keys});
  assert.ok(plan.audit.safe&&plan.steps>2);
  for(let j=0;j<=100;j++)assert.ok(distance(plan.guide(0,j/100)!.position,plan.guide(4,j/100)!.position)>=.02458);
});

// node --experimental-strip-types --test tools/test-footwork.ts
import {registerHooks} from "node:module";
// Node 22.15 added synchronous import hooks. Keep this test usable with
// earlier @types/node packages in checkout-wide type checks.
declare module "node:module" {
  function registerHooks(hooks:{resolve:(id:string,context:unknown,next:(id:string,context:unknown)=>unknown)=>unknown}):unknown;
}
import {test} from "node:test";
import assert from "node:assert/strict";
import type {FootworkOptions,RouteKey} from "scenewright/footwork";

// Resolve the same source modules the engine embeds, without a binary build.
registerHooks({resolve(id,context,next){
  if(id==="scenewright"||id.startsWith("scenewright/"))
    return {url:new URL("../lib/scenewright/"+(id.split("/")[1]??"index")+".ts",import.meta.url).href,shortCircuit:true};
  return next(id,context);
}});
const {actor}=await import("scenewright/actor");
const {footwork}=await import("scenewright/footwork");
type V=[number,number,number];
const body=actor();
const near=(a:number,b:number,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+" vs "+b);
const diff=(a:V,b:V,dt=1)=>a.map((x,i)=>(x-b[i])/dt) as V;
const same=(a:V,b:V,e=1e-8)=>near(Math.hypot(...diff(a,b)),0,e);
const route:RouteKey[]=[{time:.14,at:[-2.2,0,0]},{time:2.44,at:[-.56,0,0]},
  {time:2.97,at:[.56,0,0],jump:true},{time:5.24,at:[2.2,0,0]}];
const standing:RouteKey[]=[{time:0,at:[0,0,0]},{time:3,at:[0,0,0]}];
const walking:RouteKey[]=[{time:0,at:[0,0,0]},{time:4,at:[0,0,4.65]}];

test("planted heel and toe stay fixed as the other end rolls",()=>{
  const m=footwork(body,{route:walking});
  assert.ok(m.steps.length>=8);
  for(let i=0;i<m.steps.length;i++){
    const e=m.steps[i],s=e.side;
    if(i)assert.notEqual(s,m.steps[i-1].side);
    if(e.push){
      const a=m.pose(e.lift-.025).joints,b=m.pose(e.lift).joints;
      same(a[s+"Toe"],b[s+"Toe"]);
      assert.ok(b[s+"Heel"][1]>a[s+"Heel"][1]);
    }
    if(e.heel){
      const a=m.pose(e.strike).joints,b=m.pose(e.strike+.025).joints;
      same(a[s+"Heel"],b[s+"Heel"]);
      assert.ok(a[s+"Toe"][1]>b[s+"Toe"][1]);
    }
    const q=m.pose(.5*(e.lift+e.strike)).joints;
    assert.ok(Math.min(q[s+"Toe"][1],q[s+"Heel"][1])>.068);
  }
  const a=m.scan({fps:120,ground:()=>0});
  near(a.maxSlip,0);near(a.maxSwingMiss,0);near(a.penetration,0);
});
test("turning and speed ramps keep bone lengths and support with custom proportions",()=>{
  const rig=actor({height:1.53,leg:[.413,.401],arm:[.31,.245]});
  const m=footwork(rig,{route:[{time:0,at:[0,0,0]},{time:1.5,at:[1,0,1]},{time:3,at:[1,0,3]}],arms:"drive"});
  assert.ok(m.sample(0).speed<m.sample(.52).speed);
  assert.ok(m.sample(3).speed<m.sample(2.46).speed);
  for(let i=0;i<=180;i++){
    const t=i/60,q=m.pose(t).joints;
    assert.ok(m.sample(t).support.length);
    for(const s of ["left","right"]){
      near(Math.hypot(...diff(q[s+"Hip"],q[s+"Knee"])),.413);
      near(Math.hypot(...diff(q[s+"Knee"],q[s+"Ankle"])),.401);
      near(Math.hypot(...diff(q[s+"Wrist"],q[s+"Elbow"])),.245);
    }
  }
  near(m.scan().maxError,0);
});
test("shoulders rotate against the pelvis and opposite arm advances",()=>{
  const m=footwork(body,{route:walking});
  for(const e of m.steps.slice(2,-2)){
    const q=m.pose(e.strike).joints;
    const sign=e.side==="left"?1:-1;
    assert.ok(sign*(q.leftHip[2]-q.rightHip[2])>0);
    assert.ok(sign*(q.leftShoulder[2]-q.rightShoulder[2])<0);
    assert.ok(sign*(q.leftWrist[2]-q.rightWrist[2])<0);
  }
});
test("gap launch, apex and landing obey gravity including COM velocity continuity",()=>{
  const m=footwork(body,{route});
  const {takeoff,landing,velocity}=m.jumps[0],dt=1/200;
  const mass=(t:number)=>m.pose(t).joints.mass;
  assert.equal(m.sample(takeoff).support.length,2);
  assert.equal(m.sample(landing).support.length,2);
  for(let t=takeoff+dt;t<landing-dt;t+=dt){
    assert.equal(m.sample(t).support.length,0);
    const v0=diff(mass(t),mass(t-dt),dt),v1=diff(mass(t+dt),mass(t),dt);
    same(diff(v1,v0,dt),[0,-9.81,0],1e-7);
  }
  const h=1e-5;
  same(diff(mass(takeoff),mass(takeoff-h),h),velocity,.002);
  same(diff(mass(landing+h),mass(landing),h),[velocity[0],velocity[1]-9.81*(landing-takeoff),velocity[2]],.002);
  for(const toe of ["leftToe","rightToe"]){
    const a=m.pose(takeoff).joints[toe],b=m.pose(landing).joints[toe];
    same(diff(m.pose(takeoff+h).joints[toe],a,h),[0,0,0],.006);
    same(diff(b,m.pose(landing-h).joints[toe],h),[0,0,0],.006);
  }
  const audit=m.scan({during:[0,5.6],fps:120,ground:x=>Math.abs(x)<.35?null:0});
  near(audit.maxError,0);near(audit.penetration,0);near(audit.maxBallistic,0);
  assert.equal(audit.unsupported,0);
  assert.ok(audit.peakWristSpeed<6);
  assert.ok(m.scan({ground:x=>Math.abs(x)<.65?null:0}).unsupported>0);
});
test("flight reaches a raised landing and supports a custom gravity",()=>{
  const m=footwork(body,{gravity:4.2,route:[{time:1,at:[0,0,0]},{time:1.8,at:[0,.15,1],jump:true}]});
  near(m.pose(1.8).joints.leftToe[1],.15);
  const y=(t:number)=>m.pose(t).joints.mass[1];
  near((y(1.3)-2*y(1.4)+y(1.5))/.01,-4.2);
  near(m.scan().maxError,0);
});
test("manual crouch, moving fingertip hold and release are continuous and repeatable",()=>{
  const point=(t:number):V=>[.24,1.32+.041*Math.sin(4*t),.51];
  const options:FootworkOptions={route:standing,actions:[{during:[.9,1.7],pose:{hips:[0,.838,0],head:[17,0,0]}}],
    holds:[{side:"left",during:[1,1.6],goal:t=>({at:point(t),turn:[90,0,0],anchor:"indexTip",curl:{middle:.7}})}]};
  const m=footwork(body,options);
  for(let i=0;i<=60;i++)same(m.pose(1+i*.01).joints.leftIndexTip,point(1+i*.01));
  for(const t of [.58,.68,.9,1,1.6,1.7,1.92,2.02]){
    const a=m.pose(t-1e-6).joints,b=m.pose(t+1e-6).joints;
    for(const key of ["leftIndexTip","leftElbow","leftWrist","head","leftSole"])same(a[key],b[key],.00002);
  }
  const p=m.perform("walker");
  same(p.pose(2.6).joints.leftWrist,p.pose(0).joints.leftWrist);
  same(p.pose(1.42).joints.leftIndexTip,point(1.42));
  near(m.scan().maxError,0);
});
test("unreachable hold reports a residual instead of stretching or sliding the feet",()=>{
  const m=footwork(body,{route:standing,holds:[{side:"left",during:[1,2],goal:{at:[2,1.2,0],anchor:"palm"}}]});
  const q=m.scan();
  assert.ok(q.maxError>1);near(q.maxSlip,0);
  assert.match(q.worst!.detail,/leftHand/);
});
test("stops and short walks close both feet, including a reversed lead",()=>{
  const m=footwork(body,{first:"right",route:[{time:0,at:[0,0,0]},{time:1,at:[0,0,.19]},
    {time:1.6,at:[0,0,.19]},{time:3,at:[0,0,1.2]}]});
  assert.equal(m.steps[0].side,"right");
  for(const t of [1,1.3,1.6]){
    const p=m.pose(t);
    near(p.joints.leftSole[2],.19);near(p.joints.rightSole[2],.19);
    assert.equal(m.sample(t).support.length,2);
  }
  near(m.scan().maxError,0);
});
test("interval and flight conflicts fail early",()=>{
  assert.throws(()=>footwork(body,{route:[]}),/two keys/);
  assert.throws(()=>footwork(body,{route:[...standing,standing[1]]}),/increasing/);
  assert.throws(()=>footwork(body,{route,actions:[{during:[2.6,2.7],pose:{jaw:14}}]}),/flight/);
  assert.throws(()=>footwork(body,{route:[{time:0,at:[0,0,0]},{time:.16,at:[0,0,.4]},{time:.65,at:[0,0,1],jump:true}]}),/prepare/);
});

// node --experimental-strip-types --test tools/test-kinematics.ts
import {registerHooks} from "node:module";
// Node 22.15 added synchronous import hooks. Keep this test usable with
// earlier @types/node packages in checkout-wide type checks.
declare module "node:module" {
  function registerHooks(hooks:{resolve:(id:string,context:unknown,next:(id:string,context:unknown)=>unknown)=>unknown}):unknown;
}
import {test} from "node:test";
import assert from "node:assert/strict";
import type {Vec3 as V} from "scenewright/character";
import type {ActorPose,Performance} from "scenewright/actor";

// Resolve the same source modules the engine embeds, without a binary build.
registerHooks({resolve(id,context,next){
  if(id==="scenewright"||id.startsWith("scenewright/"))
    return {url:new URL("../lib/scenewright/"+(id.split("/")[1]??"index")+".ts",import.meta.url).href,shortCircuit:true};
  return next(id,context);
}});
const {actor}=await import("scenewright/actor");
const {footwork}=await import("scenewright/footwork");
const {kinematics,bodyGuards}=await import("scenewright/kinematics");
const rig=actor();
const stand=rig.perform("still",()=>({}));
const during:[number,number]=[0,1];
const near=(a:number,b:number,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,a+" vs "+b);
function pass(motion:Performance,duration=1){
  const s=kinematics(motion,{during:[0,duration]}).scan();
  assert.ok(s.ok,s.detail);
  return s;
}

test("standing, crouching, walking and rolling heel to toe",()=>{
  assert.equal(pass(stand).balanceSamples,61);
  pass(rig.perform("bend",t=>({hips:[0,.93-.33*t,-.11*t],leftFoot:[.143,0,0],rightFoot:[-.143,0,0],chest:[22*t,0,0]})));
  for(const pace of [1,1.4,1.75]){
    const w=footwork(rig,{route:[{time:0,at:[0,0,0]},{time:2.664,at:[0,0,2.664*pace]}]});
    const s=kinematics(w.perform("stride"),{during:[0,2.664],hz:120}).scan();
    assert.ok(s.ok,s.detail);
    assert.deepEqual(s.airborne,[]);
  }
});

test("an exact sole anchor can still bury a shoe edge",()=>{
  for(const height of [1.55,1.89]){
    const k=height/1.74;
    const p=actor({height}).perform("tilt",()=>({leftFoot:{at:[.12*k,0,0],turn:[0,0,13]}}));
    near(p.pose(0).error,0);
    const s=kinematics(p,{during:[0,0]}).scan();
    assert.equal(s.issues[0].part,"leftFoot");
    near(s.maxima.ground!.value,.052*k*Math.sin(13*Math.PI/180));
    near(s.maxima.ground!.delta![1],s.maxima.ground!.value);
  }
});

test("step up clears a finite riser only if the shoe lifts early enough",()=>{
  const ease=(x:number)=>{const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u)};
  function check(lead:number){
    const foot=(x:number,t:number):V=>[x,.12*ease(t/lead)+.105*Math.sin(Math.PI*ease(t/.6))**2,.36*ease(t/.6)];
    const act=rig.perform("step",t=>{
      const h=ease(t/1.6);
      return {hips:[.065*Math.sin(2*Math.PI*t/1.6),.884+.12*h,.36*h],
        leftFoot:foot(.115,t-.1),rightFoot:foot(-.115,t-.85)};
    });
    return kinematics(act,{during:[0,1.6],props:{step:{size:[.8,.12,.34],center:[0,.06,.396]}}}).scan();
  }
  const before=check(.55),after=check(.24);
  assert.equal(before.maxima.prop?.part,"leftFoot");
  assert.ok(before.maxima.prop!.value>.025);
  assert.ok(after.ok,after.detail);
  assert.deepEqual(after.airborne,[]);
});

test("shoe material drift is measured in moving support coordinates",()=>{
  function check(offset:number){
    const act=rig.perform("rider",t=>({hips:[0,1.132,(1+offset)*t]}));
    return kinematics(act,{during,props:{p:t=>({size:[.58,.2,.65],center:[0,.1,t]})}}).scan();
  }
  const steady=check(0),slip=check(.03);
  assert.ok(steady.ok,steady.detail);
  near(slip.maxima.slide!.value,.03);
  assert.equal(slip.maxima.slide?.other,"p");
  near(slip.maxima.slide!.delta![2],-.03);
  const spin=rig.perform("spin",t=>({leftFoot:{at:[.12,0,0],turn:[0,12*t,0]}}));
  near(kinematics(spin,{during}).scan().maxima.slide!.value,2*.172*Math.sin(Math.PI/30));
});

test("trajectory matches a fast ballistic jump and rejects a floating hold",()=>{
  const jump=footwork(rig,{route:[{time:0,at:[0,0,0]},{time:1,at:[0,0,.54]},
    {time:1.37,at:[0,0,1.16],jump:true},{time:2.37,at:[0,0,1.7]}]});
  const s=pass(jump.perform("jump"),2.37);
  assert.equal(s.airborne.length,1);
  assert.ok(s.flightSamples>=18);
  near(s.maxima.flight?.value??0,0,1e-6);
  const hover=rig.perform("float",()=>({hips:[0,1.2,0]}));
  const bad=kinematics(hover,{during:[0,.4]}).scan();
  near(bad.maxima.flight!.value,9.81*.4**2/8);
  near(bad.maxima.flight!.time,.2);
  assert.equal(bad.ok,false);
});

test("a hanging actor can depend on an explicit support and still miss it",()=>{
  const act=rig.perform("hang",t=>({hips:[0,1.16,0],leftHand:[.25,2.22,.08+t*.01],rightHand:[-.25,2.22,.08]}));
  const motion=kinematics(act,{during,plants:[{marker:"leftWrist",during},{marker:"rightWrist",during}]});
  const report=motion.scan();
  assert.equal(report.flightSamples,0);
  near(report.maxima.plant!.value,.01);
  assert.equal(report.issues[0].kind,"plant");
  assert.equal(motion.scan(),report);
  const rule=motion.rules(["plant"])["hang plant"];
  assert.equal(rule.sample(.37,0),null);
  const halfway=rule.sample(.5,0);
  assert.ok(halfway&&typeof halfway==="object");
  near(halfway.error,.005);
  const target=kinematics(act,{during,plants:[{marker:"leftWrist",during,target:t=>[.25,2.22,.08+t*.01]}]}).scan();
  assert.ok(target.ok,target.detail);
  assert.deepEqual(target.airborne,[]);
});

test("held target precision does not imply prop clearance",()=>{
  const hold=rig.perform("hold",()=>({leftHand:{at:[.26,1.38,.41],turn:[0,0,0]}}));
  const j=hold.pose(0).joints;
  const finger=bodyGuards(hold,0).find(p=>p.a===j.leftIndex1)!;
  near(finger.radius,.0086);
  near(hold.pose(0).error,0);
  const bar={a:j.leftIndex1,b:j.leftIndex2,radius:.006};
  const peek=kinematics(hold,{during:[0,0],props:{bar}}).scan();
  assert.ok(peek.issues.some(v=>v.part==="leftHand"&&v.other==="bar"&&v.value>.014));
  const clear=kinematics(hold,{during:[0,0],props:{bar},ignore:(part,other)=>part==="leftHand"&&other==="bar"}).scan();
  assert.equal(clear.maxima.prop,undefined);
});

test("interior signed depth in a rotated box and custom fit radii",()=>{
  const arm=bodyGuards(stand,0).find(p=>p.name==="leftArm")!;
  const suit=bodyGuards(stand,0,{arms:1.12,ease:.005}).find(p=>p.name==="leftArm")!;
  near(suit.radius,arm.radius*1.12+.005);
  const center=arm.a.map((x,i)=>(x+arm.b[i])/2) as V;
  const report=kinematics(stand,{during:[0,0],props:{box:{center,size:[.02,.04,.08],turn:[37,-19,28]}}}).scan();
  near(report.maxima.prop!.value,.01+arm.radius);
  assert.ok(report.maxima.prop!.delta!.every(Number.isFinite));
  near(Math.hypot(...report.maxima.prop!.delta!),report.maxima.prop!.value);
});

test("crossed thighs and a hand inside the chest are distinguished from missed IK",()=>{
  const test=(pose:ActorPose)=>kinematics(rig.perform("probe",()=>pose),{during:[0,0]}).scan();
  const leg=test({leftFoot:[-.184,0,0],rightFoot:[.184,0,0]});
  assert.ok(leg.issues.some(x=>x.kind==="self"&&x.part==="rightThigh"&&x.other==="leftThigh"));
  const bust=test({leftHand:[-.01,1.27,0]});
  assert.ok(bust.issues.some(x=>x.part==="leftHand"&&x.other==="chest"&&x.value>.08));
  assert.equal(bust.maxima.reach,undefined);
  const far=test({leftHand:[.1,1,1.9],adjust:0});
  assert.equal(far.issues[0].kind,"reach");
});

test("frozen imbalance and a discontinuous handoff surface as advisories",()=>{
  const act=rig.perform("teeter",t=>({hips:[.14,.85,0],rightFoot:[-.13,0,0],leftFoot:[.21,.23,0],
    leftHand:[.37,1.13,t<.5 ? .14:.34]}));
  const scan=kinematics(act,{during,hz:48,at:[.5],limits:{self:false}}).scan();
  assert.ok(scan.advisory.some(i=>i.kind==="balance"&&i.value>.10));
  assert.ok(scan.advisory.some(i=>i.kind==="snap"&&i.value>5));
  assert.equal(scan.samples,49);
});

test("rotating box supports the same material points",()=>{
  const rider=rig.perform("wheel",t=>({hips:[0,1.132,0],turn:[0,80*t,0]}));
  const m=kinematics(rider,{during,props:{deck:t=>({center:[0,.1,0],size:[.55,.2,.52],turn:[0,80*t,0]})}});
  assert.ok(m.scan().ok,m.scan().detail);
  near(m.scan().maxima.slide?.value??0,0);
});

test("an undersampled flight stays inconclusive",()=>{
  const hop=rig.perform("hop",t=>({hips:[0,.932+(t===.5 ? .1:0),0]}));
  const m=kinematics(hop,{during,hz:4});
  assert.deepEqual(m.scan().shortFlights,[[.5,.5]]);
  assert.equal(m.scan().ok,false);
  assert.equal(m.rules()["hop flight"].sample(.5,.25),null);
});

test("malformed scans fail loudly",()=>{
  assert.throws(()=>kinematics(stand,{during:[1,0]}));
  assert.throws(()=>kinematics(stand,{during,hz:Infinity}));
  assert.throws(()=>kinematics(stand,{during,at:[1.05]}));
  assert.throws(()=>kinematics(stand,{during,plants:[{marker:"typo",during}]}).scan());
  assert.throws(()=>kinematics(stand,{during,props:{bad:{a:[0,1,0],radius:-1}}}).scan());
  assert.throws(()=>kinematics(stand,{during,props:{bad:{center:[0,1,0],size:[1,NaN,1]}}}).scan());
});

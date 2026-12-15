// Run with Node 22.6+ via node --experimental-strip-types --test tools/test-mechanism.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {
  auditMotion, bounce, cradle, drive, flight, funnel, gate, gearTrain, impact, lift,
  mechanism, projectile, rails, rolling, schedule, screw, seesaw, spiral,
} from "../lib/scenewright/mechanism.ts";

const near=(actual,expected,eps=1e-8)=>assert.ok(Math.abs(actual-expected)<eps,actual+" vs "+expected);
const ball=(name,x0,x1,y=0,z=0,radius=.1)=>({name,radius,keys:[[0,[x0,y,z]],[1,[x1,y,z]]]});
const ground={name:"ground",keys:[[0,[0,-.1,0]]],size:[4,.2,4]};

test("event graph supports out-of-order dependencies, phases and invalidation",()=>{
  const s=schedule({jump:{after:"rise",offset:.45},rise:{phase:.25},wait:0},4);
  near(s.times.jump,1.45);
  assert.deepEqual(s.events.map(e=>e.name),["wait","rise","jump"]);
  assert.throws(()=>schedule({a:{after:"b"},b:{after:"a"}}),/Cyclic/);
  assert.throws(()=>schedule({a:{after:"b"}}),/Unknown/);
  assert.throws(()=>schedule({a:{phase:2}},4),/phase/);
});
test("subframe sphere impact and tangency survive mismatched key boundaries",()=>{
  const a=ball("a",-1,1), b=ball("b",1,-1);
  b.keys.splice(1,0,[.33,[.34,0,0]]);
  const c=auditMotion([a,b]);
  assert.equal(c.ok,false); near(c.worst.at,.5); near(c.worst.gap,-.2); near(c.worst.firstContact,.45);
  const tangent=auditMotion([a,ball("t",0,0,.2)]);
  near(tangent.worst.gap,0); near(tangent.worst.firstContact,.5); assert.ok(tangent.ok);
  const late={name:"late",radius:.1,keys:[[.5,[0,0,0]],[1,[1,0,0]]]};
  near(auditMotion([a,late]).worst.firstContact,.4);
  assert.throws(()=>auditMotion([a,b],{strict:true}),/Motion constraint/);
});
test("swept box and rail handling includes corners, penetration depth and contact requirements",()=>{
  const a=ball("a",-1,1,.1);
  const hit=auditMotion([a],{obstacles:[ground],required:[{a:"a",b:"ground",at:.25}]});
  assert.ok(hit.ok); near(hit.worst.gap,0);
  const box={name:"box",size:[.2,.2,.2],keys:[[0,[0,0,0]]]};
  const c=auditMotion([ball("a",-1,1)],{obstacles:[box]});
  near(c.worst.at,.5); near(c.worst.gap,-.2); near(c.worst.firstContact,.4);
  const corner=auditMotion([ball("a",-1,1,.18,.18)],{obstacles:[box]});
  near(corner.worst.gap,Math.hypot(.08,.08)-.1); assert.ok(corner.ok);
  const edge={name:"wire",a:[0,-1,0],b:[0,1,0],radius:.02};
  near(auditMotion([a],{obstacles:[edge]}).worst.firstContact,.44);
  const track=rails({name:"track",path:[[-1,.1,0],[1,.1,0]],radius:.1});
  near(auditMotion([a],{obstacles:track.obstacles}).worst.gap,0);
  assert.equal(auditMotion([a],{obstacles:[edge],required:[{a:"a",b:"wire",at:.1}]}).missed.length,1);
});
test("gravity, inverse launch, restitution, drive force and event impulse limits",()=>{
  const m=mechanism({start:[0,.6,0],radius:.01,steps:[rolling("ramp",[.8,0,0])]});
  near(m.duration,Math.sqrt(2/(9.81*.6*5/7)));
  near(Math.hypot(...m.at(m.duration).velocity)**2,2*9.81*.6*5/7);
  const p=projectile({name:"fire",start:[0,.25,0],target:[1,.25,0],mass:.2,radius:.04,seconds:.5,release:.2});
  near(p.velocity[0],2); near(p.velocity[1],9.81*.25); near(p.arrival,.7); near(p.at(.5).position[1],.25);
  assert.ok(p.ops[0].physics.ccd);
  const collision=impact({mass:1,velocity:[2,1,0]},{mass:1,velocity:[0,0,0]},[-1,0,0]);
  assert.deepEqual(collision.velocityA,[0,1,0]);assert.deepEqual(collision.velocityB,[2,0,0]);
  const plan={start:[0,.1,0],radius:.01};
  assert.throws(()=>mechanism({...plan,steps:[rolling("stall",[.5,.5,0])]}),/stalls/);
  assert.throws(()=>mechanism({...plan,steps:[flight("fire",[1,.1,0],{seconds:.2,maxImpulse:1})]}),/N·s/);
  assert.throws(()=>mechanism({...plan,steps:[lift("lift",[0,1,0],{seconds:1,maxForce:5})]}),/drive force/);
  assert.throws(()=>mechanism({...plan,steps:[drive("open",[1,.1,0],{seconds:1})],loop:true}),/Open loop/);
});
test("looped screw, timed latch, powered return and active clearances",()=>{
  const c=mechanism({start:[-.24,.065,0],radius:.012,count:8,duration:4,loop:true,mass:.012,
    cues:{crest:{phase:.25},release:{after:"crest",offset:1.2}},steps:[
      screw("rise",[-.24,.365,0],{center:[-.29,0],until:"crest"}),
      drive("cross",[.19,.365,0],{seconds:1}),
      rolling("drop",[.27,.305,0],{until:"release"}),
      flight("jump",[.2,.145,.06],{seconds:.2}),
      drive("return",[-.24,.065,0],{until:4}),
    ]});
  assert.equal(c.report.pairs,28);assert.equal(c.events.length,40);
  const controls={name:"lock",center:[-.025,.376,0],size:[.01,.028,.044],period:4,rise:.12,hold:.12,
    times:c.events.filter(e=>e.name==="cross").map(e=>e.at+.5)};
  const latch=gate({...controls,offset:[0,.043,0]});
  const lever=seesaw({...controls,angle:12});
  for(const {keys} of [...c.runners,latch.obstacle,lever]) assert.deepEqual(keys[0][1],keys.at(-1)[1]);
  const report=auditMotion(c.runners,{obstacles:[...c.obstacles,latch.obstacle],strict:true});
  assert.ok(report.ok);
  assert.equal(c.at(2.1).step,"drop");
  assert.throws(()=>mechanism({start:[0,0,0],radius:.1,steps:[screw("bad",[0,.1,0],{center:[1,0],seconds:1})]}),/pitch/);
});
test("fifty runners, spiral timing, periodic carriers and incompatible target rejection",()=>{
  const c=mechanism({start:[1,.2,0],radius:.01,count:50,duration:20,loop:true,error:.0003,
    steps:[spiral("down",[1,.1,0],{center:[0,0],turns:1,seconds:19}),lift("up",[1,.2,0],{seconds:1})]});
  assert.equal(c.report.pairs,1225);assert.ok(c.report.ok);
  near(c.at(19.5).position[1],.15);
  const plates=c.obstacles.filter(x=>"size" in x);
  assert.equal(plates.length,5);for(const p of plates) near(p.keys.at(-1)[0],20);
  assert.throws(()=>mechanism({start:[1,1,0],radius:.01,steps:[
    spiral("bad",[0,0,1],{center:[0,0],turns:1,seconds:2})]}),/turn count/);
});
test("gear centers, tooth phase invariants, ratio closure and motor limits",()=>{
  const input={origin:[0,.1,0],module:.005,teeth:[24,12,18],bearings:[-23,32],duration:6,loop:true};
  const train=gearTrain({...input,masses:[.1,.04,.06],ease:true,load:.012});
  assert.equal(train.minimumTurns,3);assert.ok(train.peakTorque>.016);
  for(let i=1;i<3;i++) {
    const a=train.wheels[i-1], b=train.wheels[i], phi=input.bearings[i-1];
    near(Math.hypot(...a.center.map((p,j)=>p-b.center[j])),a.pitchRadius+b.pitchRadius);
    for(let j=0;j<=120;j++) {
      const s=train.at(j*.05), f=a.teeth*(phi-s.angles[i-1])+b.teeth*(phi+180-s.angles[i]);
      near(Math.cos(f*Math.PI/180),-1);
      near(a.teeth*s.radiansPerSecond[i-1]+b.teeth*s.radiansPerSecond[i],0);
    }
  }
  assert.throws(()=>gearTrain({...input,turns:1}),/integer number/);
  assert.throws(()=>gearTrain({...input,load:1,maxTorque:.2}),/Motor/);
});
test("large-amplitude cradle period, touching chain and elastic transfer",()=>{
  const c=cradle({center:[0,0,0],radius:.01,period:1,amplitude:52,mass:.06});
  near(c.period,1);near(c.speed**2,2*9.81*c.length*(1-Math.cos(52*Math.PI/180)));
  near(c.events[0].at,.25);near(c.events[0].impulse,.06*c.speed);
  assert.ok(c.report.ok); near(c.report.worst.gap,0);
  assert.throws(()=>cradle({center:[0,0,0],radius:.01,length:1,period:1}),/inconsistent/);
});
test("passive rebound solves bumper normal, matches the demanded landing and rejects energy gains",()=>{
  const m=mechanism({start:[0,.6,0],mass:.035,radius:.01,steps:[
    flight("drop",[0,.1,0]),bounce("pad",[.24,.1,0],{seconds:.3})]});
  const [drop,pad]=m.segments;
  const kick=impact({velocity:drop.final.velocity,mass:.035},{velocity:[0,0,0],mass:Infinity},
    pad.rebound.normal,pad.rebound.restitution);
  kick.velocityA.forEach((v,i)=>near(v,pad.initial.velocity[i]));
  assert.ok(auditMotion(m.runners,{obstacles:m.obstacles,required:[{a:"machine/runner0",b:"machine/pad",at:drop.end}]}).ok);
  assert.throws(()=>mechanism({start:[0,.6,0],radius:.01,steps:[
    flight("drop",[0,.1,0]),bounce("pad",[2,.1,0],{seconds:.2})]}),/passive bounce/);
});
test("level closed loops and tapered helices retain center, velocity and acceleration",()=>{
  const start=[.3,.2,0], radius=.01;
  const circle=mechanism({start,radius,count:9,loop:true,steps:[spiral("turn",start,{center:[0,0],turns:1,seconds:5})]});
  assert.ok(auditMotion(circle.runners,{obstacles:circle.obstacles}).ok);
  const f=mechanism({start,radius,steps:[funnel("bowl",[.05,.1,0],{center:[0,0],turns:2,seconds:1})]});
  assert.equal(f.ops[0].shape.kind,"lathe");
  const mid=f.at(.5);
  near(mid.position[0],.175);near(mid.velocity[0],-.25);near(mid.acceleration[2],-2*Math.PI);
});

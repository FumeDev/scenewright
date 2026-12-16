// node --experimental-strip-types --test tools/test-liquid.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {fillLevel,liquid,pourAngle,type Vessel} from "../lib/scenewright/liquid.ts";

const near=(a:number,b:number,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+" versus "+b);
const ease=(x:number)=>{const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u);};
const jug:Vessel={radius:.038,height:.095,ml:320,slosh:.35,
  pose:t=>({lip:[-.02,.236,0],tilt:12+62*(ease((t-.3)/2)-ease((t-2.5)/1.2))})};
const bowl:Vessel={radius:.074,height:.052,ml:160,pose:{bottom:[.048,.003,0]},wall:.003,
  float:{radius:.013,relativeDensity:.62,offset:[-.036,-.012]}};
const pour=(rate=180)=>liquid({duration:4,rate,vessels:{jug,bowl}});

test("circular segment integration matches numerical slicing over dry and wet floors",()=>{
  const r=.041,h=.114,n=30000;
  for(const tilt of [0,30,60,78,87,89.9,-74,90]){
    const a=Math.abs(tilt)*Math.PI/180;
    const v:Vessel={radius:r,height:h,pose:{bottom:[0,0,0],tilt,heading:31}};
    const state=fillLevel(v);
    let sum=0;
    for(let i=0;i<n;i++){
      const x=(2*(i+.5)/n-1)*r;
      sum+=Math.max(0,h-(r-x)*Math.tan(a))*2*Math.sqrt(r*r-x*x)*2*r/n;
    }
    near(state.capacity,sum*1e6,.0004);
    const s=fillLevel(v,0,[0,1,0],state.capacity*.63);
    near(s.ml,state.capacity*.63);
    assert.ok(s.level<=s.lip[1]+1e-10);
  }
});
test("metering by tilt retains the specified ml without lookahead",()=>{
  const tilt=pourAngle(jug,85);
  const flow=liquid({duration:2,vessels:{jug:{...jug,slosh:0,
    pose:t=>({lip:[0,.2,0],tilt:tilt*ease(t)})}}});
  near(flow.at(2).cups.jug.ml,85);
  near(flow.at(2).spilled,235);
  assert.ok(flow.audit().maxError<1e-9);
  near(flow.at(2).pools.jug.ml,235);
  assert.throws(()=>pourAngle(jug,1000),/empty-to-full/);
});
test("vessel capacity and float displacement agree with Archimedes and bottom contact",()=>{
  const radius=.02,relativeDensity=.5;
  const v:Vessel={radius:.05,height:.15,pose:{bottom:[0,0,0]},float:{radius,relativeDensity}};
  const full=fillLevel(v,0,[0,1,0],2000);
  near(full.displaced,2/3*Math.PI*radius**3*1e6);
  near(full.capacity+full.displaced,Math.PI*v.radius**2*v.height*1e6);
  near(full.floatCenter![1],v.height);
  const low=fillLevel(v,0,[0,1,0],10);
  near(low.floatCenter![1],radius);
  near(low.level*Math.PI*v.radius**2*1e6-low.displaced,10);
  assert.ok(low.displaced<full.displaced);
  near(fillLevel(v).displaced,0);
});
test("tilted guided sphere follows its axis and displaces the same mass while floating",()=>{
  const v:Vessel={...bowl,pose:{bottom:[0,0,0],tilt:10,heading:54},ml:520};
  const s=fillLevel(v),r=v.float!.radius;
  near(s.displaced,4/3*Math.PI*r**3*.62e6);
  const q=s.floatCenter!;
  near(Math.hypot(...[s.x,s.z].map(d=>q.reduce((a,p,k)=>a+p*d[k],0))),Math.hypot(-.036,-.012));
});
test("all 721 samples conserve volume and flight follows the ballistic equation",()=>{
  const flow=pour(),audit=flow.audit();
  near(audit.maxError,0);
  near(audit.spilled+audit.blocked+audit.remainingAirborne,0);
  near(audit.floorClearance,0);
  assert.ok(audit.peakAirborne>60);
  for(let i=0;i<=720;i++){
    const s=flow.at(i/180);
    near(s.cups.bowl.ml+s.cups.jug.ml+s.airborne,480);
    for(const p of s.flight){
      const initial=flow.at(p.id/180).flight.find(q=>q.id===p.id)!;
      const dt=(i-p.id)/180;
      for(let k=0;k<3;k++)near(p.position[k],initial.position[k]+dt*initial.velocity[k]-(k===1?4.905*dt*dt:0));
    }
  }
  assert.ok(flow.at(1.2).airborne>20);
  near(flow.at(1.2).cups.bowl.ml,160);
  const report=flow.transfer("jug","bowl");
  near(report.emitted,report.deposited);
  near(report.entered,flow.at(4).cups.bowl.ml-160);
  assert.ok(report.minimumMargin!>.01);
});
test("a free-flight envelope predicts a moving receiver's aperture and delay",()=>{
  const source=liquid({duration:4,vessels:{jug}});
  const target=source.catchment("jug",.055);
  assert.equal(target.unreachable,0);
  const moving:Vessel={...bowl,radius:target.radius+.01,
    pose:t=>({bottom:[target.center[0]+.005*Math.cos(t*4),.003,.003*Math.sin(t)]})};
  const flow=liquid({duration:4,vessels:{jug,bowl:moving}});
  const report=flow.transfer("jug","bowl");
  near(report.deposited,report.emitted);
  assert.ok(report.minimumMargin!>.002);
  const entries=flow.events.filter(e=>e.kind==="enter");
  near(entries[0].time,target.first,.0001);
  near(entries[entries.length-1].time,target.last,.0001);
  assert.throws(()=>source.catchment("jug",1),/lower the receiver/);
});
test("misses and finite-width rim strikes never count as a catch",()=>{
  const bad:Vessel={...bowl,pose:{bottom:[.14,.003,0]}};
  const flow=liquid({duration:4,vessels:{jug,bowl:bad}});
  const r=flow.transfer("jug","bowl");
  assert.ok(r.spilled>0&&r.blocked>0&&r.firstProblem);
  near(r.emitted,r.blocked+r.spilled+r.deposited);
  near(flow.audit().maxError,0);
  assert.ok(flow.events.filter(e=>e.kind==="wall").every(e=>e.margin!<0));
});
test("a full receiver emits secondary overflow, separately attributed",()=>{
  const small={...bowl,ml:fillLevel(bowl).capacity-42};
  const flow=liquid({duration:4,vessels:{jug,bowl:small}});
  const report=flow.transfer("jug","bowl");
  near(flow.at(4).cups.bowl.ml,fillLevel(bowl).capacity);
  near(flow.at(4).spilled,report.deposited-42);
  assert.ok(flow.events.some(e=>e.kind==="floor"&&e.from==="bowl"));
  near(flow.audit().maxError,0);
});
test("a translating tank sloshes, reverses and settles without volume drift",()=>{
  const tank:Vessel={radius:.055,height:.14,ml:600,
    pose:t=>({bottom:[.065*ease((t-.2)/.45),.005,0]})};
  const flow=liquid({duration:3,vessels:{tank}});
  const slopes=Array.from({length:360},(_,i)=>flow.at(i/180).cups.tank.up[0]);
  assert.ok(Math.max(...slopes)>.06&&Math.min(...slopes)<-.06);
  near(flow.at(3).cups.tank.up[0],0,.00001);
  near(flow.at(3).cups.tank.ml,600);
});
test("rate convergence and input diagnostics",()=>{
  const ml=[90,180,360].map(rate=>pour(rate).transfer("jug","bowl").deposited);
  assert.ok(Math.abs(ml[1]-ml[2])<Math.abs(ml[0]-ml[1]));
  near(ml[0],ml[2],.002);
  assert.throws(()=>liquid({duration:1,rate:4,vessels:{jug}}),/increase rate/);
  assert.throws(()=>fillLevel({...jug,pose:{}}),/bottom or lip/);
  assert.throws(()=>fillLevel({...jug,pose:{bottom:[0,0,0],tilt:91}}),/90/);
  assert.throws(()=>fillLevel({...jug,float:{radius:.06,relativeDensity:.5}}),/float/);
});

test("receiver tilting through a pour captures through its moving plane",()=>{
  const moving:Vessel={...bowl,pose:t=>({bottom:[.045,.017,0],tilt:6*Math.sin(3*t),heading:23})};
  const flow=liquid({duration:4,vessels:{jug,bowl:moving}});
  const r=flow.transfer("jug","bowl");
  near(r.deposited,r.emitted);
  assert.ok(flow.audit().floorClearance>0);
  for(const event of flow.events.filter(e=>e.kind==="enter")){
    const g=fillLevel(moving,event.time);
    const lateral=event.position.map((p,i)=>p-g.rim[i]);
    near(lateral.reduce((sum,x,i)=>sum+x*g.axis[i],0),0,.00001);
    assert.ok(Math.hypot(...lateral)<moving.radius);
  }
});
test("detached first droplet and later jet use separate surface copies",()=>{
  const flow=pour();
  const part=flow.part(()=>{throw Error("binding should be deferred")},{fps:30});
  assert.ok(part.patches.pour_jug_jet.copies!>=2);
  assert.match(part.world("jug",[0,.059,-.048]),/pourWorld/);
  assert.throws(()=>part.world("bad",[0,0,0]),/unknown vessel/);
});

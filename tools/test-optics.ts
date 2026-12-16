// node --experimental-strip-types --test tools/test-optics.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {optics,mirrorNormal,bendingPrism,beamFocus,refractiveIndex,snell,
  type Beam,type OpticalItem,type OpticalScene} from "../lib/scenewright/optics.ts";

type V=[number,number,number];
const near=(a:number,b:number,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+" vs "+b);
const same=(a:V,b:V,e=1e-9)=>a.forEach((x,i)=>near(x,b[i],e));
const unit=(v:V)=>v.map(x=>x/Math.hypot(...v)) as V;
const screen:OpticalItem={kind:"plate",normal:[0,0,1],center:[0,0,0],size:[2,2]};
const beam:Beam={from:[0,0,1],toward:[0,0,0]};
const prism=bendingPrism({from:[-.7,0,0],entry:[-.12,0,0],out:[1,0,.7],
  travel:.19,depth:.25,glass:{index:1.68,abbe:20}});
const demo:OpticalScene={items:{wedge:prism.item,
  target:{kind:"plate",center:[.75,0,.55],size:[1,1],normal:[-1,0,0]}},
  beams:{line:{from:[-.7,0,0],toward:[-.12,0,0],nm:[420,550,665]}}};

test("analytic Fresnel and Snell agree for incident angle, normal reversal and critical angle",()=>{
  const q=snell([0,0,-1],[0,0,1],1,1.5);
  near(q.reflectance,.04);
  same(q.transmitted!,[0,0,-1]);
  for(let i=1;i<=89;i++){
    const a=i*Math.PI/180,d:V=[Math.sin(a),0,-Math.cos(a)];
    const r=snell(d,[0,0,-1],1,1.5);
    near(r.transmitted![0]*1.5,Math.sin(a));
    same(r.reflected,[d[0],0,-d[2]]);
    same(snell(r.transmitted!,[0,0,-1],1.5,1).transmitted!,d);
    const reverse=snell(d,[0,0,1],1.5,1);
    assert.equal(!reverse.transmitted,1.5*Math.sin(a)>1);
  }
});
test("Cauchy fit reproduces index and specified Abbe number",()=>{
  const glass={index:1.618,abbe:37};
  const n=(nm:number)=>refractiveIndex(glass,nm);
  near(n(587.56),1.618);
  near((n(587.56)-1)/(n(486.13)-n(656.27)),37);
  assert.throws(()=>refractiveIndex(glass,370),/380/);
});
test("minimum-deviation prism hits both computed interface points and separates wavelengths",()=>{
  const b=optics(demo).at(0),green=b.segments.filter(s=>s.nm===550);
  assert.deepEqual(green.map(s=>s.action),["enter","exit","stop"]);
  same(green[0].to,[-.12,0,0]);
  same(green[1].to,prism.exit);
  same(green[2].direction,unit([1,0,.7]));
  const f=b.footprint("target","line");
  assert.equal(f.hits.length,3);
  assert.ok(f.hits[0].to[2]>f.hits[1].to[2]&&f.hits[1].to[2]>f.hits[2].to[2]);
  assert.ok(f.margin!>.4);
  const a=prism.apexDegrees*Math.PI/180;
  near(2*Math.asin(refractiveIndex({index:1.68,abbe:20},550)*Math.sin(a/2))-a,Math.atan(.7));
});
test("Newton steering through a refracting wedge hits specified plate coordinates",()=>{
  const b=optics(demo).at(0),seed:Beam={from:[-.7,0,0],toward:[-.12,0,0]};
  const result=b.aim("target",seed,[.025,.012]);
  assert.ok(result.iterations<=5);
  assert.equal(result.chain,"wedge:enter/wedge:exit");
  const trace=b.probe({...seed,toward:result.toward});
  same(trace.segments[2].to,b.point("target",[.025,.012]),1e-8);
  assert.throws(()=>b.aim("target",seed,[1,.012]),/outside/);
});
test("tracked moving mirror reaches a fixed target and accounts for loss",()=>{
  const goal:V=[.2,.2,0],at:V=[.3,-.2,.25];
  for(let i=0;i<50;i++){
    const from:V=[-.5,.1+i*.002,.6];
    const b=optics({items:{screen,servo:{kind:"plate",center:at,size:[.1,.1],normal:mirrorNormal(from,at,goal),
      material:"mirror",reflectance:.93}},beams:{ray:{from,toward:at}}}).at(i/50);
    same(b.footprint("screen").center!,goal);
    near(b.paths.ray.tally.absorbed,.07);
    near(b.paths.ray.tally.stopped,.93);
  }
});
test("thick lens follows lensmaker paraxial BFL, wider pupil increases aberration",()=>{
  const curvature=.12,radius=.04,index=1.5;
  const focus=(r:number)=>{
    const b=optics({items:{lens:{kind:"lens",center:[0,0,0],axis:[1,0,0],radius,curvature,material:{index}}},
      beams:{line:{from:[-.2,0,0],toward:[0,0,0],samples:48,radius:r}}}).at(0);
    return beamFocus(b.segments.filter(s=>s.action==="escape"));
  };
  const thickness=2*(curvature-Math.sqrt(curvature**2-radius**2));
  const power=(index-1)/curvature;
  const focal=(1-thickness*power/index)/(2*power-thickness*power*power/index);
  const a=focus(.0002),b=focus(.015);
  near(a.center[0]-thickness/2,focal,1e-6);
  assert.ok(b.rms>a.rms&&b.rms<.0001);
  assert.equal(b.beyond,0);
  assert.ok(b.forward>0);
});
test("partial illumination by finite moving aperture and first blocker",()=>{
  const lamp={at:[.17,.09,1] as V,intensity:2};
  const base=optics({items:{screen},lamp}).at(0);
  for(let i=0;i<=40;i++){
    const x=i*.01-.2;
    const aperture=base.aperture("screen",[x,.05],.08,.35);
    const b=optics({lamp,items:{screen,aperture}}).at(i/40);
    assert.equal(b.shadow("screen",[x+.079,.05]).blocker,undefined);
    const unlit=b.shadow("screen",[x+.081,.05]);
    assert.equal(unlit.blocker,"aperture");same(unlit.irradiance,[0,0,0]);
    const lit=b.shadow("screen",[x,.05]);
    near(lit.irradiance[0],2/Math.hypot(.17-x,.04,1)**3);
    same(b.project("screen",lamp.at,aperture.center).hit,[x,.05,0]);
  }
});
test("a sampled collimated bundle resolves area ratio and amplitude cutoff",()=>{
  const stop:OpticalItem={...screen,center:[0,0,.5],hole:.05};
  const b=optics({items:{stop,screen},beams:{line:{...beam,radius:.1,samples:256}}}).at(0);
  near(b.footprint("screen").power,.25);
  near(b.footprint("stop").power,.75);
  assert.equal(b.footprint("screen").hits.length,64);
});
test("plate normal incidence split, multiple internal reflections and absorption balance",()=>{
  const slab:OpticalItem={kind:"box",center:[0,0,.5],size:[.4,.4,.2],material:{index:1.5,absorption:2}};
  const scene={items:{slab,screen},beams:{line:beam}};
  const b=optics(scene,{depth:30,split:1e-12}).at(0);
  const t=b.paths.line.tally;
  near(t.stopped,.96**2*Math.exp(-.4)/(1-.04**2*Math.exp(-.8)));
  near(t.stopped+t.escaped+t.absorbed+t.cutoff+t.untracedReflection,1);
  const primary=optics(scene).at(0);
  near(primary.footprint("screen").power,.96**2*Math.exp(-.4));
  assert.ok(primary.paths.line.tally.untracedReflection>.04);
});
test("trapped ray inside a sphere terminates at the depth budget",()=>{
  const b=optics({items:{globe:{kind:"sphere",center:[0,0,0],radius:.2,material:{index:1.5}}},
    beams:{line:{from:[0,.18,0],toward:[1,.18,0]}}},{depth:9}).at(0);
  assert.equal(b.segments.length,9);
  assert.ok(b.segments.every(s=>s.action==="tir"));
  near(b.paths.line.tally.cutoff,1);
  b.segments.forEach(s=>near(Math.hypot(...s.to),.2));
});
test("degenerate geometry reports actionable errors",()=>{
  assert.throws(()=>optics({items:{bad:{...screen,material:{index:1.5}}}}).at(0),/thickness/);
  assert.throws(()=>optics({items:{bad:{...screen,hole:2}}}).at(0),/hole/);
  assert.throws(()=>mirrorNormal([0,0,-1],[0,0,0],[0,0,1]),/nonparallel/);
  assert.throws(()=>bendingPrism({from:[-1,0,0],entry:[0,0,0],out:[-.9,0,.1],depth:.2,travel:.2,glass:{index:1.2}}),/limit/);
});

test("finite disk makes a deterministic penumbra across an opaque knife edge",()=>{
  const mask:OpticalItem={kind:"plate",center:[-.5,0,.5],normal:[0,0,1],size:[1,1.5]};
  const scene=optics({lamp:{at:[0,0,1],intensity:1,disk:{radius:.1,normal:[0,0,-1],samples:128}},
    items:{screen,mask}}).at(0);
  near(scene.shadow("screen",[-.11,0]).visibility,0);
  near(scene.shadow("screen",[.11,0]).visibility,1);
  near(scene.shadow("screen",[0,0]).visibility,.5,.02);
  for(let i=-10;i<10;i++){
    assert.ok(scene.shadow("screen",[i*.01,0]).visibility<=scene.shadow("screen",[(i+1)*.01,0]).visibility);
  }
});

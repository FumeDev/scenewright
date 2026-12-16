// Node 22.15+   node --experimental-strip-types --test tools/test-pickup.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import type {ClothPickup} from "../lib/scenewright/pickup.ts";
import type {ClothOptions} from "../lib/scenewright/cloth.ts";
const hooks=registerHooks({resolve(id,ctx,next){
  if(id==="scenewright"||id.startsWith("scenewright/")){
    const file=id.split("/")[1]??"index";
    return {shortCircuit:true,url:new URL("../lib/scenewright/"+file+".ts",import.meta.url).href};
  }
  return next(id,ctx);
}});
const {pickup,liftCloth}=await import("../lib/scenewright/pickup.ts");
const {actor}=await import("../lib/scenewright/actor.ts");
const {wardrobe}=await import("../lib/scenewright/wardrobe.ts");
const {cloth}=await import("../lib/scenewright/cloth.ts");
hooks.deregister();

const rest=(u:number,v:number)=>[.15*u,.16*(1-v),.02*Math.sin(u*6)];
const fabric:ClothOptions={
  fps:20,duration:1,cells:[6,6],rest,pin:(u,v,t)=>v===0?[.15*u,.16,.02*Math.sin(u*6)+.012*t]:null,
  skin:.001,wind:(_,t)=>[0,0,.4*Math.sin(7*t)]
};
const reach:ClothPickup={uv:[0,1],from:[-.05,0,.1],start:0,close:.12,
  during:[.4,.8],open:.08,end:1,move:[-.018,.009,.005]};
const delta=(a:readonly number[],b:readonly number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));

test("follow a moving grip during closure, carry and release without anticipation",()=>{
  const free=(t:number)=>[.2*t*t,.12*t,1+t];
  const p=pickup(free,reach),lock=p.lock();
  assert.deepEqual(p.grip(.0).at,reach.from);
  assert.deepEqual(p.grip(.32).at,free(.32));
  assert.ok(p.grip(.32).closed>0&&p.grip(.32).closed<1);
  assert.equal(lock(.3999999),null);
  assert.deepEqual(lock(.4),free(.4));
  assert.ok(delta(lock(.8)!,[.2*.16-.018,.12*.4+.009,1.405])<1e-12);
  assert.equal(lock(.8000001),null);
  assert.deepEqual(p.grip(.82).at,p.released);
  assert.deepEqual(p.grip(1).at,reach.from);
  assert.deepEqual(p.grip(.32).at,free(.32));
  assert.throws(()=>lock(NaN),/time/);
  assert.throws(()=>p.grip(Infinity),/time/);
});

test("reject impossible timings, snapping and an unreachable hand",()=>{
  const free=(t:number)=>[0,t,0];
  for(const during of [[.09,.8],[.4,.4],[.5,.92]])assert.throws(()=>pickup(free,{...reach,during}),/in order/);
  assert.throws(()=>pickup(free,{...reach,move:u=>[.01,0,u]}),/zero/);
  const p=pickup(free,reach);
  assert.throws(()=>p.lock(t=>[0,t,.003]),/3.000 mm/);
  assert.throws(()=>liftCloth(fabric,{...reach,actual:()=>[5,0,0]}),/misses/);
  assert.throws(()=>liftCloth(fabric,{...reach,uv:[.13,.7]}),/vertex/);
  assert.throws(()=>liftCloth(fabric,{...reach,during:[.401,.8]}),/output frames/);
  assert.throws(()=>liftCloth(fabric,{...reach,uv:[1,0]}),/fixed vertex/);
  assert.throws(()=>liftCloth(fabric,{...reach,inward:[0,0]}),/direction/);
  assert.throws(()=>liftCloth(fabric,{...reach,rotate:()=>[0,15,0]}),/zero/);
});

test("a moving sheet keeps every vertex on its free path up to contact",()=>{
  const base=cloth(fabric);
  const item=liftCloth(fabric,{...reach,actual:(t,plan)=>plan.grip(t).at});
  assert.deepEqual(item.motion.bake.frames.slice(0,9),base.bake.frames.slice(0,9));
  for(let f=0;f<=8;f++)assert.ok(item.before(f/20)<1e-9);
  for(let f=8;f<=16;f++)assert.ok(item.contact(f/20)<1e-9);
  assert.ok(delta(item.position(.9),item.released)>.001);
  assert.throws(()=>item.turn(NaN),/time/);
  assert.throws(()=>item.free(NaN),/time/);
});

test("a finite grip follows connected material and preserves distances under rotation",()=>{
  const item=liftCloth(fabric,{...reach,radius:.035,rotate:u=>[12*u,-6*u,0]});
  assert.ok(item.heldVertices>1&&item.heldVertices<5);
  const side=(t:number)=>delta(item.position(t),item.motion.point(t,0,5/6));
  for(let f=8;f<=16;f++)assert.ok(Math.abs(side(f/20)-side(.4))<1e-9);
});

test("a skirt catches an unassisted material point across a wrapped seam",()=>{
  const actorPose=actor().perform("adult",()=>({}));
  const spec={kind:"skirt" as const,cells:[8,6] as [number,number],fps:20,duration:1};
  const free=wardrobe(actorPose,spec);
  const garment=wardrobe(actorPose,{...spec,pickup:{...reach,uv:[1,1]}});
  const p=garment.pickup!;
  assert.deepEqual(p.material,[0,1]);
  assert.deepEqual(p.meet,free.point(.4,0,1));
  assert.ok(garment.pinError(.65)<1e-9);
  assert.ok(p.contact(.8)<1e-9);
  assert.ok(garment.point(.8,0,1)[0]<free.point(.8,0,1)[0]-.01);
});

// node --experimental-strip-types --test tools/test-dressing.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import type {GarmentReach} from "../lib/scenewright/dressing.ts";
import type {WardrobeOptions} from "../lib/scenewright/wardrobe.ts";
const hooks=registerHooks({resolve(id,ctx,next){
  if(id==="scenewright"||id.startsWith("scenewright/")){
    return {shortCircuit:true,url:new URL("../lib/scenewright/"+(id.split("/")[1]??"index")+".ts",import.meta.url).href};
  }
  return next(id,ctx);
}});
const {actor}=await import("../lib/scenewright/actor.ts");
const {rig}=await import("../lib/scenewright/retarget.ts");
const {wearAndReach,importedPads}=await import("../lib/scenewright/dressing.ts");
const {transformPoint}=await import("../lib/scenewright/character.ts");
hooks.deregister();
const dist=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));
const hero=actor().perform("mina",t=>({turn:[0,10*Math.sin(1.6*t),0],
  rightHand:[-.37,.98,.09],leftHand:[.37,.98,.09]}));
const cape:WardrobeOptions={duration:2.5,fps:24,cells:[9,10],kind:"cape",length:.78,train:.1,flare:.19,iterations:9};
const catchEdge:GarmentReach={hand:"right",uv:[0,.6],start:.1,during:[1,1.75],end:2.45,
  move:[-.085,.082,.02],arc:[-.09,.035,0]};

test("both future trajectories preserve identical free fabric and all other actor controls",()=>{
  const a=wearAndReach(hero,cape,catchEdge),b=wearAndReach(hero,cape,{...catchEdge,move:[0,.036,-.014]});
  assert.deepEqual(a.garment.bake.frames.slice(0,25),b.garment.bake.frames.slice(0,25));
  for(const {time:t} of a.garment.bake.reports){
    const p=a.actor.pose(t),q=hero.pose(t),g=a.grip(t);
    if(t<=.1||t>=2.45)assert.deepEqual(p,q);
    for(const name of ["hips","sternum","leftSole","rightToe","leftIndexTip","rightShoulder"])
      assert.deepEqual(p.joints[name],q.joints[name]);
    assert.ok(a.garment.pinError(t)<1e-9&&g.miss<1e-9);
    if(t<=1)assert.ok(a.garment.pickup!.before(t)<1e-9);
    if(g.holding){
      assert.ok(dist(g.at,a.garment.point(t,0,.6))<1e-9);
      assert.ok(Math.abs(dist(g.at,p.joints.rightIndexTip)-.0083)<1e-8);
      assert.ok(Math.abs(dist(g.at,p.joints.rightThumbTip)-(.0076*1.18+.0007))<1e-8);
    }
  }
  assert.ok(dist(a.grip(2.2).at,a.garment.point(2.2,0,.6))>.04);
});
test("a different performer captures a moving closed skirt in hip coordinates",()=>{
  const base=actor({height:1.65}).perform("lia",t=>({hips:[.15*t,.868,.05*t],turn:[0,18*t,0],chest:[0,-9,-33],
    leftHand:{at:[.15*t+.38,.95,.143+.05*t],turn:[130,77,80],curl:.46,pole:[.15*t+.6,1,.28]},
    rightHand:[.15*t-.37,.97,.22]}));
  const m=wearAndReach(base,{kind:"skirt",duration:2,fps:24,cells:[12,6],length:.235,flare:.175,iterations:8},
    {hand:"left",uv:[.25,1],start:.05,during:[.75,1.5],end:1.95,move:u=>[.032*u,.036*u,.02*u],arc:[.12,.03,.04]});
  assert.ok(m.garment.limits().ok);
  const start=m.grip(.75).at;
  for(let f=18;f<=36;f++){
    const t=f/24,q=(f-18)/18;
    const expected=transformPoint(base.pose(t).frames.hips,[.032*q,.036*q,.02*q]);
    const v=start.map((x,i)=>x-base.pose(.75).joints.hips[i]);
    const r=transformPoint({position:expected,rotation:base.pose(t-.75).frames.hips.rotation},[v[0],v[1],v[2]]);
    assert.ok(dist(m.garment.point(t,.25,1),r)<1e-8);
    assert.ok(m.grip(t).miss<1e-9);
  }
});
test("bad reach never snaps the fabric, and impossible carries expose measured residuals",()=>{
  assert.throws(()=>wearAndReach(hero,{...cape,length:1.7},{...catchEdge,uv:[0,1]}),/misses free material/);
  assert.throws(()=>wearAndReach(hero,cape,{...catchEdge,uv:[0,0]}),/mount/);
  assert.throws(()=>wearAndReach(hero,cape,{...catchEdge,uv:[.17,.5]}),/vertex/);
  const m=wearAndReach(hero,cape,{...catchEdge,move:[-1.3,0,0]});
  assert.ok(m.grip(1.75).miss>.5);
  assert.ok(dist(m.grip(1.75).at,m.garment.point(1.75,0,.6))<1e-8);
});

test("fit distinct skin pads of a noncanonical left hand and preserve every bone length",()=>{
  type V=[number,number,number];
  const chain=(name:string,sign:number,parent:number)=>[
    {name:name+"1",parent:-1,children:[parent+1],translation:[0,sign*.015,-.043] as V},
    {name:name+"2",parent,children:[parent+2],translation:[0,sign*.019,.016] as V},
    {name:name+"3",parent:parent+1,children:[],translation:[0,-sign*.012,.016] as V}];
  const nodes=[...chain("FingerA",1,0),...chain("FingerB",-1,3),
    {name:"mesh",parent:-1,children:[],translation:[0,0,0] as V,mesh:0,skin:0}].map(n=>({
      ...n,scale:[1,1,1] as V,rotation:[0,0,0,1] as [number,number,number,number]}));
  const rest=(sign:number)=>[1,0,0,0,0,1,0,0,0,0,1,0,0,-sign*.022,.011,1];
  const positions=[1,-1].flatMap(sign=>[[0,sign*.003,-.011],[-.003,sign*.006,-.011],[.003,sign*.006,-.011]]);
  const asset={nodes,animations:[],skins:[{name:"glove",joints:[2,5],inverseBindMatrices:[rest(1),rest(-1)]}],
    meshes:[{primitives:[{positions,indices:[0,1,2,3,4,5],joints:positions.map((_,i)=>[i<3?0:1]),weights:positions.map(()=>[1])}]}],
    materials:[]};
  const r=rig(asset,{bones:{leftIndex1:0,leftIndex2:1,leftIndex3:2,leftThumb1:3,leftThumb2:4,leftThumb3:5}});
  const contact=importedPads(r,"left",{clearance:.0006});
  assert.deepEqual(positions.map((_,i)=>contact.pad("index")(i)),[true,true,true,false,false,false]);
  assert.deepEqual(positions.map((_,i)=>contact.pad("thumb")(i)),[false,false,false,true,true,true]);
  const goal:V=[.005,.002,-.009];
  const pose=contact.fit(r.rest,goal,[0,1,0]);
  for(const i of [0,1]){
    const m=pose.palette(0)[i],v=positions[i*3];
    const tip=[0,1,2].map(j=>m[j]*v[0]+m[j+4]*v[1]+m[j+8]*v[2]+m[j+12]);
    assert.ok(dist(tip,[goal[0],goal[1]+(i?-1:1)*.0006,goal[2]])<1e-8);
  }
  assert.deepEqual(pose.local.map(b=>b.translation),r.rest.local.map(b=>b.translation));
  assert.throws(()=>importedPads(r,"left",{material:"Empty"}),/both fingertips/);
  assert.throws(()=>importedPads(r,"left",{threshold:.4}),/threshold/);
  assert.throws(()=>importedPads(r,"right"),/Unknown/);
});

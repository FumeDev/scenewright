// Node 22.15+   node --experimental-strip-types --test tools/test-wardrobe.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import type {WardrobeOptions} from "../lib/scenewright/wardrobe.ts";
import {clothPart,clothPlayback} from "../lib/scenewright/cloth.ts";
import {finish} from "../lib/scenewright/finishes.ts";
const hooks=registerHooks({resolve(id,ctx,next){
  if(id==="scenewright"||id.startsWith("scenewright/")){
    const file=id.split("/")[1]??"index";
    return {shortCircuit:true,url:new URL("../lib/scenewright/"+file+".ts",import.meta.url).href};
  }
  return next(id,ctx);
}});
const {actor}=await import("../lib/scenewright/actor.ts");
const {wardrobe,wardrobeBodies}=await import("../lib/scenewright/wardrobe.ts");
hooks.deregister();

const norm=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));
const hero=actor().perform("hero",t=>({chest:[0,15*Math.sin(t*4),0],turn:[0,8*Math.sin(t*2),0]}));
const cut:WardrobeOptions={kind:"cape",fps:24,duration:.5,cells:[8,10]};

test("turning actor keeps shoulder mounts exact and full body proxies follow joints",()=>{
  const cape=wardrobe(hero,cut);
  assert.ok(cape.limits().ok);
  const names=wardrobeBodies(hero,0).map(b=>b.name);
  for(let f=0;f<=12;f++){
    const t=f/24,j=hero.pose(t).joints;
    const expected=j.sternum.map((x,k)=>x+.018*j.chestY[k]-.101*j.chestZ[k]);
    assert.ok(norm(cape.point(t,.5,0),expected)<1e-10);
    assert.ok(norm(cape.point(t,.618,0),cape.mount(t,.618))<1e-10);
    const proxies=wardrobeBodies(hero,t);
    assert.deepEqual(names,proxies.map(b=>b.name));
    assert.deepEqual(proxies.find(b=>b.name==="left shin")!.a,j.leftKnee);
    assert.equal(cape.pinError(t),0);
  }
  const e=cape.worst.strainAt!;
  assert.ok(Math.abs(Math.abs(e.length/e.rest-1)-cape.worst.strain)<1e-10);
  assert.match(cape.limits({strain:.00001}).detail,/UV .* at .* s/);
});

test("asymmetric skirt cut has a continuous waist and a longer rear train",()=>{
  const model=actor().perform("sol",t=>({turn:[0,23*Math.sin(3*t),0],leftHand:[.38,.95,.15],rightHand:[-.38,.95,.15]}));
  const skirt=wardrobe(model,{kind:"skirt",fps:24,duration:1,length:u=>.86-.08*Math.cos(6.283*u),train:.2,pleats:[4,.022]});
  const limits=skirt.limits({strain:.07});
  const cloth=skirt.part("skirt",()=>{throw Error("not bound")},{...finish.silk({uv:[1.2,.86]}),refine:true});
  const {motion}=cloth;
  assert.equal(motion.refinement!.divisions,3);
  assert.ok(motion.refinement!.stretch<=.12);
  assert.match(String(cloth.patches.skirt.fiber),/mix.*skirtWet/);
  assert.ok(limits.ok,limits.detail);
  assert.ok(skirt.point(0,.5,1)[2]<-.4);
  assert.ok(skirt.point(0,.5,1)[1]<skirt.point(0,0,1)[1]-.1);
  for(let f=0;f<=24;f++){
    const t=f/24;
    assert.deepEqual(skirt.point(t,1,.75),skirt.point(t,0,.75));
    assert.deepEqual(motion.point(t,1,.735),motion.point(t,0,.735));
    assert.ok(norm(motion.point(t,.43,0),skirt.mount(t,.43))<1e-10);
    for(let i=0;i<skirt.bake.frames[f].length;i++){
      const [u,v]=skirt.sheet.uvs[i];
      assert.ok(norm(motion.point(t,u,v),skirt.bake.frames[f][i])<1e-10);
    }
    assert.ok(norm(skirt.point(t,.43,0),skirt.mount(t,.43))<1e-10);
  }
});

test("index tip grips the named material vertex and releases it into motion",()=>{
  const solo=actor().perform("dancer",t=>({
    leftHand:{at:[.237+.03*t,.83+.048*t,.006],turn:[180,90,0],anchor:"indexTip",curl:0},
    rightHand:[-.38,.96,.12]}));
  const piece=wardrobe(solo,{kind:"skirt",fps:24,duration:.5,
    grips:[{uv:[.25,.3],at:"leftIndexTip",during:[0,.375]}]});
  assert.ok(piece.limits().ok,piece.limits().detail);
  for(let i=0;i<=9;i++){
    const t=i/24,pose=solo.pose(t);
    assert.ok(pose.error<1e-8);
    assert.ok(norm(piece.point(t,.25,.3),pose.joints.leftIndexTip)<1e-9);
  }
  assert.ok(norm(piece.point(.5,.25,.3),solo.pose(.5).joints.leftIndexTip)>.005);
});

test("custom mounts, external grips, release and body residuals",()=>{
  const pinned=wardrobe(hero,{...cut,kind:"cape",mount:(u,t,p)=>[(u-.5)*.42,p.joints.sternum[1],-.24-t*.01],
    grips:[{uv:[.5,1],at:t=>t<=.125?[0,.28,-.44]:null}]});
  assert.deepEqual(pinned.point(.125,.5,1),[0,.28,-.44]);
  assert.ok(Math.abs(pinned.point(.5,.5,0)[2]+.245)<1e-10);
  const bad=wardrobe(hero,{...cut,duration:.05,bodies:(t,guards,p)=>[
    ...guards,{name:"collar",a:p.joints.sternum,radius:.14}]});
  assert.ok(!bad.limits().ok&&bad.worst.body>.03);
  assert.match(bad.limits().detail,/collar/);
  assert.equal(wardrobe(hero,{...cut,self:false}).limits().self,null);
});

test("wet finish preserves shader setup, colour, anisotropy and custom channels through JSON",()=>{
  const piece=wardrobe(hero,{...cut,water:{level:.58}});
  assert.ok(piece.saturation(.5,.5,1)>.9&&piece.saturation(.5,.5,0)===0);
  const replay=clothPlayback(JSON.parse(JSON.stringify(piece.bake)));
  assert.deepEqual(replay.point(.25,.33,.9),piece.point(.25,.33,.9));
  const silk=finish.silk({uv:[.6,1.1]});
  const part=clothPart("mantle",replay,()=>{throw Error("not bound")},{...silk,
    sheen:"u",coat:"v",wet:{coat:.6,roughness:".23"}});
  const patch=part.patches.mantle;
  assert.equal(patch.paintSetup,silk.paintSetup);assert.equal(patch.paintCode,silk.paintCode);
  assert.equal(patch.anisotropy,silk.anisotropy);
  assert.match(String(patch.roughness),/swFinRough.*\.23.*mantleWet/);
  assert.match(String(patch.sheen),/\(u\).*mantleWet/);
  assert.match(String(patch.coat),/\(v\).*mantleWet/);
  assert.match(String(patch.color),/swFinRGB.*mantleWet/);
});
test("reject invalid grip points, unknown markers, ambiguous seams and undersampled pleats",()=>{
  assert.throws(()=>wardrobe(hero,{...cut,grips:[{uv:[.13,.3],at:"leftPalm"}]}),/material vertex/);
  assert.throws(()=>wardrobe(hero,{...cut,grips:[{uv:[.25,.3],at:"unknown"}]}),/Unknown actor marker/);
  assert.throws(()=>wardrobe(hero,{...cut,kind:"skirt",grips:[{uv:[0,.3],at:"leftPalm"},{uv:[1,.3],at:"leftPalm"}]}),/Duplicate/);
  assert.throws(()=>wardrobe(hero,{...cut,pleats:[4,.02]}),/columns/);
});

test("a short final step retains its own mount even below half a frame",()=>{
  const piece=wardrobe(hero,{...cut,duration:.51});
  assert.equal(piece.frame(.504),12);
  assert.equal(piece.frame(.506),13);
  assert.equal(piece.limits().pin,0);
  assert.ok(norm(piece.mount(.51,.3),piece.point(.51,.3,0))<1e-10);
});

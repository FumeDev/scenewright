// Node 22.15+   node --experimental-strip-types --test tools/test-ensemble.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {formation,fromMask} from "../lib/scenewright/formation.ts";
import type {EnsembleOptions} from "../lib/scenewright/ensemble.ts";
const hooks=registerHooks({resolve(id,ctx,next){
  if(id==="scenewright/formation")return {shortCircuit:true,url:new URL("../lib/scenewright/formation.ts",import.meta.url).href};
  return next(id,ctx);
}});
const {ensemble,ensembleSweep,ensemblePlayback,ensemblePart,ensembleData}=await import("../lib/scenewright/ensemble.ts");
hooks.deregister();
const near=(a:number,b:number,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+" vs "+b);
const distance=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));

test("a moving glove crosses a prop entirely between samples",()=>{
  const positions=(x:number,z:number)=>[
    {id:"lead",parts:[{name:"hand",a:[x,1,z],radius:.06}]},
    {id:"bar",parts:[{name:"rail",a:[0,0,0],b:[0,2,0],radius:.04}]}
  ];
  const a=positions(-.3,0),b=positions(1,0);
  assert.ok(ensembleSweep(a,a).safe&&ensembleSweep(b,b).safe);
  const hit=ensembleSweep(a,b,{from:2,to:3});
  assert.ok(!hit.safe&&hit.witness!.confirmed);
  assert.ok(hit.witness!.time>2.15&&hit.witness!.time<2.31);
  assert.match(hit.witness!.detail,/hand.*rail/);
  assert.ok(ensembleSweep(positions(-.3,.125),positions(1,.125),{gap:.02}).safe);
  assert.ok(!ensembleSweep(positions(-.3,.115),positions(1,.115),{gap:.02}).safe);
});

const pair=(space:number):EnsembleOptions=>({count:2,duration:1,fps:24,
  root:id=>({position:[id*space,0,0],height:1.7,yaw:0}),
  gesture:()=>({raise:90,bend:0})});
test("planted roots keep position, inside arms tuck, outside arms stay fully extended",()=>{
  const authored=ensemble({...pair(1.15),correct:false}),solved=ensemble(pair(1.15));
  assert.ok(!authored.report.safe&&solved.report.safe&&solved.report.adjusted===2);
  for(let f=0;f<=24;f++){
    const t=f/24,l=solved.arm(0,1,t);
    near(distance(l.elbow,l.shoulder),.171*1.7);near(distance(l.hand,l.elbow),.174*1.7);
    near(distance(authored.arm(0,1,t).shoulder,l.shoulder),0);
    for(const side of [-1,1] as const){
      const i=side===1?1:0;
      near(distance(solved.arm(i,side,t).hand,authored.arm(i,side,t).hand),0);
    }
    assert.ok(l.tuck>0);
    near(l.tuck,solved.arm(1,-1,1-t).tuck);
    if(f)assert.ok(ensembleSweep(solved.members(t-1/24),solved.members(t),{gap:.025}).safe);
  }
});

test("protected lead, impossible fixed poses and telemetry",()=>{
  const pose=ensemble({...pair(1.22),gesture:({id})=>({raise:90,bend:0,fixed:id===0})});
  assert.equal(pose.report.adjusted,1);near(pose.arm(0,1,.5).tuck,0);
  assert.throws(()=>ensemble({...pair(1.22),gesture:()=>({raise:90,fixed:true})}),/relax fixed/);
  assert.throws(()=>ensemble(pair(.28)),/Widen root spacing/);
});

test("early response eases out and replay preserves solved paths on arbitrary seeks",()=>{
  const clip=ensemble({...pair(1.1),duration:3,gesture:({t})=>({raise:90*Math.exp(-5*(t-1.5)**2)})});
  assert.ok(clip.report.initial>0&&clip.report.safe);
  assert.ok(clip.arm(0,1,1.5).tuck>.5);
  near(clip.arm(0,1,0).tuck,0);near(clip.arm(0,1,3).tuck,0);
  const replay=ensemblePlayback(JSON.parse(JSON.stringify(clip.bake)));
  for(const t of [2.81,.01,1.0345,1.622,3])assert.deepEqual(clip.members(t),replay.members(t));
  assert.ok(clip.report.peakHandSpeed>0&&clip.report.peakHandSpeed<8);
});

test("formation plan with per-person height, custom GPU buffers, named omissions",()=>{
  const grid=fromMask(["####","####"],1.16);
  const plan=formation({radius:.4,keys:[{points:grid,marks:{solo:1}},{points:grid.map(([x,z])=>[x,z+1]),time:1}]});
  const clip=ensemble({plan,fps:24,gesture:({side,t})=>({raise:80+15*side*Math.sin(4*t)})});
  assert.ok(clip.report.safe);
  const part=ensemblePart(plan,clip,()=>{throw Error("defer bindings")},{omit:["solo"],name:"wave"});
  assert.equal(part.copy(2),1);assert.equal(part.patches.waveHand.copies,14);
  assert.match(part.code,/fn waveArm/);
  const data=ensembleData(clip,(n,options)=>{
    assert.equal(n,25*2*8);assert.equal(options?.data?.length,n);
    throw Error("resolved");
  });
  assert.throws(()=>data.bindings!(),/resolved/);
});

test("1,024 external paths in metres and an animated crowd gesture",()=>{
  // 32 x 32 image points centred in a 512 px raster, 16 px between centres.
  // 0.0725 m/px gives 1.16 m spacing and 35.96 m centre-to-centre width.
  const clip=ensemble({count:1024,duration:.5,fps:24,
    root:(i,t)=>({position:[((i%32)*16-248)*.0725,0,(Math.floor(i/32)*16-248)*.0725+1.3*t],height:1.74,yaw:0}),
    gesture:({id,t,side})=>({raise:85+60*Math.sin(4*t+.59*(id%32)+side*.19),forward:17+15*Math.sin(id),bend:16})});
  assert.ok(clip.report.safe&&clip.report.initial>1000&&clip.report.adjusted>500);
  assert.equal(clip.report.unresolved,0);near(clip.report.lower,.025);
  near(clip.bake.frames[0][31].root[0]-clip.bake.frames[0][0].root[0],35.96);
  near(clip.bake.frames[12][0].root[2]-clip.bake.frames[0][0].root[2],.65);
});

test("rotating skew segments meet in their interiors at 128 subframe times",()=>{
  for(let i=0;i<128;i++){
    const hit=.07+.86*((i*.61803398875)%1);
    const pose=(t:number)=>{
      const d=t-hit;
      const center=[1.2*t,-.53*t,2*t];
      const segment=(id:number,v:number[],z:number)=>{
        const point=(s:number)=>v.map((x,k)=>center[k]+s*x+(k===2?z:0));
        return {id,parts:[{name:"baton",a:point(-.4),b:point(.7),radius:.008}]};
      };
      return [segment(0,[1,d,.15*d],d),segment(1,[-d,1,.2*d],-d)];
    };
    const a=pose(0),b=pose(1);
    assert.ok(ensembleSweep(a,a).safe&&ensembleSweep(b,b).safe);
    const sweep=ensembleSweep(a,b);
    assert.ok(!sweep.safe&&sweep.witness!.confirmed);
    near(sweep.witness!.time,hit,.01);
  }
});

test("short final interval preserves timing and checks contact at the very end",()=>{
  const clip=ensemble({...pair(1.17),duration:1.02,gesture:({t})=>({raise:4500*Math.max(0,t-1),bend:0}),correct:false});
  assert.ok(clip.interval(.99).safe&&!clip.interval(1.01).safe);
  const hand=(t:number)=>clip.arm(0,1,t).hand;
  near(hand(1.01)[0],(hand(1)[0]+hand(1.02)[0])/2);
  near(clip.report.peakHandSpeed,distance(hand(1),hand(1.02))/.02);
});

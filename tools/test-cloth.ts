// node --experimental-strip-types --test tools/test-cloth.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {cloth,clothPlayback,refineCloth,clothSweep,seamPoint,skirt,type ClothOptions} from "../lib/scenewright/cloth.ts";
import {sheetPiercing} from "../lib/scenewright/strand.ts";
const near=(a:number,b:number,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,a+" vs "+b);
const dist=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));
const rest=(u:number,v:number)=>[.45*u,1-.65*v,0];
const basic={rest,fps:24,duration:.5,cells:[6,8] as [number,number]};

test("exact UV grip, release, inertia and collision with floor",()=>{
  const sim=cloth({...basic,duration:1,floor:0,pin:(u,v,t)=>v===0&&t<=.25?[.45*u,1+t,0]:null});
  for(let i=0;i<=6;i++)near(dist(sim.point(.25,i/6,0),[.45*i/6,1.25,0]),0);
  assert.ok(sim.point(7/24,.5,0)[1]>1.25);
  assert.ok(sim.point(1,.5,0)[1]<1.25);
  assert.ok(sim.bake.frames.flat().every(p=>p[1]>=0));
});
test("small sphere contacts triangle interior while all vertices miss",()=>{
  const radius=.044;
  const sim=cloth({...basic,cells:[1,1],rest:(u,v)=>[u,v,0],gravity:[0,0,0],
    bodies:t=>[{a:[.29,.68,-.12+.3*t],radius}],iterations:10});
  for(let f=0;f<=12;f++){
    const t=f/24,p=sim.point(t,.29,.68);
    assert.ok(p[2]>=-.12+.3*t+radius);
  }
  assert.ok(sim.worst.body<.001);
});
test("fold contacts prevent two pressed layers reversing their order",()=>{
  const sim=cloth({...basic,cells:[8,12],skin:.005,gravity:[0,0,0],
    rest:(u,v)=>[.8*u,.8*Math.abs(v-.5),v<.5?-.015:v===.5?0:.015],
    guide:{at:(u,v)=>[.8*u,.8*Math.abs(v-.5),(v<.5?1:v>.5?-1:0)*.011],hz:3}});
  for(let f=0;f<=12;f++){
    assert.equal(sheetPiercing(sim.bake.frames[f],sim.sheet.triangles).error,0);
    assert.ok(sim.point(f/24,.5,1)[2]-sim.point(f/24,.5,0)[2]>.0099);
  }
  assert.ok(sim.worst.self<1e-6);
  near(sim.point(.5,.5,1)[2],.005,.0001);
});
test("wrapped skirt follows actual moving waist marks and avoids stepping leg capsules",()=>{
  const n=24,ring=Array.from({length:n},(_,i)=>[.18*Math.sin(i*2*Math.PI/n),1.25,.18*Math.cos(i*2*Math.PI/n)]);
  const waist=(u:number,t:number)=>{
    const i=Math.round(n*u),q=seamPoint(ring,[i,(i+1)%n,(i+2)%n],[1,0,0]);
    q[0]+=.25*t;return q;
  };
  const sim=skirt({cells:[n,18],fps:24,duration:1.5,waist,length:1.18,flare:.15,pleats:[7,.03],follow:1.3,
    bodies:t=>[-1,1].map(s=>({a:[.25*t+s*.07,1.1,0],b:[.25*t+s*.1,.12,.23*s*Math.sin(5*t)],radius:.075})),
    water:{level:.17}});
  for(let f=0;f<=36;f++){
    const t=f/24;
    for(let i=0;i<n;i++)near(dist(sim.point(t,i/n,0),waist(i/n,t)),0);
    near(dist(sim.point(t,0,.65),sim.point(t,1,.65)),0);
    assert.equal(sheetPiercing(sim.bake.frames[f],sim.sheet.triangles).error,0);
  }
  assert.ok(sim.worst.body<.0001,sim.worst.detail);
  assert.ok(sim.worst.strain<.02);
  assert.ok(sim.saturation(1,.5,1)>.9);
  near(sim.saturation(1,.5,0),0);
});
test("soak and evaporation are time-based and persist after emergence",()=>{
  const sim=cloth({...basic,duration:1,pin:rest,water:{level:(_,__,t)=>t<=.5?2:0,soak:.25,dry:2}});
  near(sim.saturation(.5,.31,.6),1-Math.exp(-2));
  near(sim.saturation(1,.31,.6),(1-Math.exp(-2))*Math.exp(-.25));
  near(sim.report(1).immersed,0);
});
test("underwater drag advects material, and soaked weight overcomes buoyancy",()=>{
  const swim=(weight:number)=>cloth({...basic,water:{level:2,current:[.8,0,0],buoyancy:1,soak:.01,weight}});
  const light=swim(0),heavy=swim(1);
  assert.ok(light.point(.5,.5,.5)[0]>.45);
  near(light.point(.5,.5,.5)[1],rest(.5,.5)[1]);
  assert.ok(heavy.point(.5,.5,.5)[1]<light.point(.5,.5,.5)[1]-.1);
});
test("subcell interpolation across the rendered diagonal and bake replay",()=>{
  const sim=cloth({...basic,wind:[0,0,1.4],pin:(u,v)=>v===0?rest(u,v):null});
  const replay=clothPlayback(JSON.parse(JSON.stringify(sim.bake)));
  for(const t of [.5,.125,0,.375]){
    const p=sim.bake.frames[Math.round(t*24)];
    near(dist(replay.point(t,.75/6,.2/8),seamPoint(p,[0,1,8],[.25,.55,.2])),0);
    near(dist(replay.point(t,.2/6,.75/8),seamPoint(p,[0,7,8],[.25,.55,.2])),0);
  }
});
test("incompatible grips and geometry provide actionable witnesses",()=>{
  const sim=cloth({...basic,pin:rest,bodies:()=>[{a:[.3,.5,0],radius:.1,name:"trapped"}]});
  assert.ok(sim.worst.body>.1);
  assert.match(sim.worst.detail,/trapped/);
  assert.throws(()=>cloth({...basic,skin:.2}),/skin/);
  assert.throws(()=>seamPoint([[0,0,0]],[0,0,0],[.3,.2,.3]),/weights/);
  assert.throws(()=>cloth({...basic,water:{level:NaN}}),/water level/);
});
test("a sphere crossing the initial plane in one output frame cannot jump through a free panel",()=>{
  const sim=cloth({...basic,cells:[1,1],rest:(u,v)=>[u,v,0],gravity:[0,0,0],fps:10,duration:.1,substeps:1,
    bodies:t=>[{a:[.29,.68,-.11+2.2*t],radius:.04}]});
  assert.ok(sim.point(.1,.29,.68)[2]>.14);
  assert.throws(()=>cloth({...basic,bodies:t=>[{a:[0,t===0?2:4,0],radius:.04}]}),/jumps/);
});

test("adaptive contact prevents piercing during a rapid asymmetric panel wrap and release",()=>{
  const cut=(u:number,v:number,t=0)=>{
    const shift=.43*Math.sin(6*t-.4)+.23*Math.sin(13*t),drop=1.16+.49*u-.12*Math.sin(5*u);
    return [(.79+.2*v)*(u-.5),1.86+.24*Math.sin(5*t)-v*drop,shift+.018*v*Math.sin(10*u)];
  };
  const bar=(t:number)=>[1.13+.1*Math.sin(7*t),.16+.12*Math.sin(8*t)];
  const options:ClothOptions={
    fps:24,duration:1.5,cells:[9,16],skin:.004,substeps:2,iterations:5,
    rest:(u,v)=>cut(u,v),pin:(u,v,t)=>v===0?cut(u,0,t):null,
    wind:(_,t)=>[.3,1,3.9+6*Math.sin(12*t)],
    bodies:t=>[{name:"spar",a:[-.66,...bar(t)],b:[.66,...bar(t)],radius:.079}]
  };
  const before=cloth(options),after=cloth({...options,contact:true});
  const count=(sim:typeof after)=>sim.bake.frames.reduce((sum,p)=>sum+sheetPiercing(p,sim.sheet.triangles).count,0);
  assert.ok(count(before)>100&&before.worst.strain>1);
  assert.equal(count(after),0);
  assert.ok(after.worst.body<=.001&&after.worst.self<=.001&&after.worst.strain<=.08);
  const stats=after.diagnostics!;
  assert.ok(stats.ok&&stats.retries>0&&stats.corrections>0&&stats.sweeps>=stats.accepted-1&&stats.compression<=.08);
  for(let f=0;f<=36;f++)for(let i=0;i<=9;i++)near(dist(after.point(f/24,i/9,0),cut(i/9,0,f/24)),0);
  // At half a second the long outside column runs around the spar.
  const [y,z]=bar(.5);
  let prior=0,total=0;
  for(let i=0;i<=16;i++){
    const p=after.point(.5,1,i/16),a=Math.atan2(p[1]-y,p[2]-z);
    if(i)total+=Math.atan2(Math.sin(a-prior),Math.cos(a-prior));
    prior=a;
  }
  assert.ok(Math.abs(total)>1.5*Math.PI);
});
test("swept cloth finds missed face and spar crossings, including subcell events",()=>{
  const fixed=[[0,0,0],[1,0,0],[0,1,0]];
  const two=(z:number)=>[...fixed,[.2,.2,z],[.3,.2,z],[.2,.3,z]];
  const faces=[[0,1,2],[3,4,5]];
  assert.ok(clothSweep(two(-.23),two(-.23),faces).safe);
  assert.ok(clothSweep(two(.77),two(.77),faces).safe);
  const crossing=clothSweep(two(-.23),two(.77),faces);
  assert.ok(!crossing.safe&&Math.abs(crossing.at!-.23)<.001);
  const body=(z:number)=>[{name:"spar",a:[.3,.4,z],b:[.3,.7,z],radius:.02}];
  const hit=clothSweep(fixed,fixed,[[0,1,2]],{bodies:[body(-.23),body(.77)]});
  assert.ok(!hit.safe&&hit.confirmed);assert.match(hit.detail,/spar/);
  assert.ok(clothSweep(fixed,fixed,[[0,1,2]],{bodies:[body(.2),body(.031)],gap:.01}).safe);
  assert.ok(!clothSweep(fixed,fixed,[[0,1,2]],{bodies:[body(.2),body(.029)],gap:.01}).safe);
  const ahead=two(.04),back=ahead.map(([x,y,z])=>[x-.79,y-.32,z-.79]);
  assert.ok(clothSweep(ahead,back,faces,{gap:.039}).safe);
});
test("failed fast rotation restores wetness and pinned positions before subdivisions",()=>{
  const spin=(u:number,v:number,t:number)=>{
    const q=22*t;
    return [(u-.5)*Math.cos(q)-(v-.5)*Math.sin(q),(u-.5)*Math.sin(q)+(v-.5)*Math.cos(q),0];
  };
  const sim=cloth({fps:10,duration:.1,substeps:1,cells:[1,1],rest:(u,v)=>spin(u,v,0),
    pin:(u,v,t)=>t===0?null:spin(u,v,t),water:{level:2,soak:.15},contact:true});
  assert.ok(sim.diagnostics!.retries>0&&sim.diagnostics!.compression<=.08);
  near(sim.saturation(.1,.2,.6),1-Math.exp(-.1/.15));
  near(dist(sim.point(.1,1,1),spin(1,1,.1)),0);
  const replay=clothPlayback(JSON.parse(JSON.stringify(sim.bake)));
  assert.deepEqual(sim.diagnostics,replay.diagnostics);
});
test("unsafe contact returns a clear first witness, and strict mode stops",()=>{
  const impossible:ClothOptions={...basic,duration:.05,pin:(u,v)=>[u*1.2,1-.65*v,0]};
  assert.throws(()=>cloth({...impossible,contact:true}),/Pinned neighbours/);
  const result=cloth({...impossible,contact:{strict:false,splits:0}});
  assert.ok(!result.diagnostics!.ok&&result.diagnostics!.failed>0);
  assert.match(result.diagnostics!.detail,/UV/);
  assert.throws(()=>cloth({...basic,contact:{tolerance:.01}}),/tolerance/);
});

test("render detail follows compression, preserves grips and wet paint and obeys the cut metric",()=>{
  const sim=cloth({...basic,water:{level:.64},pin:(u,v,t)=>[.45*u*(1-.16*t),1-.65*v,0]});
  const options={divisions:4,smooth:0,wrinkles:4,stretch:.03,maxOffset:.004,locks:[[.418,.632]] as [number,number][]};
  const high=refineCloth(sim,options),{frames,cut}=high.bake;
  assert.deepEqual(high.bake,refineCloth(clothPlayback(JSON.parse(JSON.stringify(sim.bake))),options).bake);
  assert.ok(high.refinement!.limited>0&&high.refinement!.offset>.001);
  assert.ok(frames[0].every(p=>p[2]===0));
  assert.ok(refineCloth(sim,{...options,wrinkles:0}).bake.frames.every(row=>row.every(p=>p[2]===0)));
  for(const [f,row] of frames.entries()){
    for(const [i,[u,v]] of high.sheet.uvs.entries()){
      const d=dist(row[i],sim.point(f/24,u,v));
      assert.ok(d<=.00400001);
      if(!v||Number.isInteger(6*u)&&Number.isInteger(8*v))near(d,0);
    }
    near(dist(high.point(f/24,.418,.632),sim.point(f/24,.418,.632)),0);
    near(high.saturation(f/24,.364,.568),sim.saturation(f/24,.364,.568));
    // Independently check the positive semidefinite difference of the two
    // quadratic forms. This also catches expansion along the bias.
    for(const [a,b,c] of high.sheet.triangles){
      const form=(p:number[][],i:number,j:number)=>p[a].reduce((v,x,k)=>v+(p[i][k]-x)*(p[j][k]-x),0);
      const diff=(i:number,j:number)=>1.030001**2*form(cut!,i,j)-form(row,i,j);
      const x=diff(b,b),y=diff(c,c),z=diff(b,c);
      assert.ok(x>=0&&y>=0&&x*y>=z*z);
    }
  }
});
test("refinement rejects already overextended bias, missing cut, duplicate refinement and invalid limits",()=>{
  const sim=cloth({...basic,pin:(u,v,t)=>[.45*u+.2*v*t,1-.65*v,0]});
  assert.ok(sim.worst.strain<.02);
  assert.throws(()=>refineCloth(sim,{stretch:.05}),/triangle.* s expands/);
  assert.throws(()=>refineCloth(clothPlayback({...sim.bake,cut:undefined})),/Rebake/);
  assert.throws(()=>refineCloth(refineCloth(sim,2)),/only once/);
  assert.throws(()=>refineCloth(sim,{maxOffset:-1}),/limits/);
  assert.throws(()=>refineCloth(sim,{locks:[[1.1,.7]]}),/material coordinates/);
});

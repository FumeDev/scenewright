// node --experimental-strip-types --test tools/test-casting.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {casting,castingAudit,cameraReceiver,receiverPlane,outline,projectMesh,shadowPart,silhouetteScore,
  type CastingMesh,type CastingSpec,type Silhouette} from "../lib/scenewright/casting.ts";

const near=(a:number,b:number,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+" vs "+b);
const circle=(x:number,y:number)=>x*x+y*y<.64;
const face:Silhouette={name:"face",source:[0,0,3],center:[0,0,-1.3],size:[2,2],target:circle};
const side:Silhouette={...face,name:"side",source:[3,0,0],center:[-1.3,0,0]};
const base:CastingSpec={center:[0,0,0],size:[1.5,1.5,1.5],views:[face,side],cells:24,resolution:128};
const plate:CastingMesh={positions:[[-.5,-.5,0],[.5,-.5,0],[.5,.5,0],[-.5,.5,0]],triangles:[[0,1,2],[2,3,0]]};

test("finite eye magnification, open slab clipping, arbitrary plane and camera roll",()=>{
  const wall:Silhouette={...face,center:[0,0,-3],size:[4,4],target:(x,y)=>Math.abs(x)<.5&&Math.abs(y)<.5};
  near(silhouetteScore(plate,wall,[80,80]).iou,1);
  const shifted=(z:number):CastingMesh=>({...plate,positions:plate.positions.map(([x,y])=>[x,y,z])});
  assert.equal(projectMesh(shifted(-4),wall).some(Boolean),false);
  assert.equal(projectMesh(shifted(4),wall).some(Boolean),false);
  const mixed=shifted(0);
  mixed.positions[0][2]=-4;
  const count=projectMesh(mixed,wall,[80,80]).reduce((x,y)=>x+y,0);
  assert.ok(count>0&&count<1600);
  const oblique=receiverPlane({...face,normal:[.32,.12,1],source:[1,.5,3]});
  const [a,b,d]=oblique.project(oblique.point(.3,.61));
  near(a,.3);near(b,.61);near(d,1);
  const view=cameraReceiver({eye:[0,0,1],aim:[0,0,0],fov:90,roll:90},2,4);
  const [x,y,z]=receiverPlane(view).project([1,0,0]);
  near(x,0);near(y,-1);near(z,.25);
});

test("two finite circular cones produce one positive closed hull with high overlap",()=>{
  const s=casting(base),r=s.report([120,120]);
  assert.ok(r.audit.closed&&r.audit.volume>0);
  assert.equal(r.audit.shells,1);
  assert.ok(r.worst>.965);
  assert.equal(s.cores(.035).length,1);
  assert.equal(r.components,1);
  for(const view of base.views) {
    const a=receiverPlane(view);
    for(const p of s.mesh.positions) {
      const [x,y,z]=a.project(p);
      assert.ok(z>0&&z<1);
      assert.ok(Math.hypot(x,y)<.825);
    }
  }
});

test("arbitrary polygon hole survives in projected topology",()=>{
  const target=outline([[-.7,-.7],[.7,-.7],[.7,.7],[-.7,.7]],[[-.27,-.27],[.27,-.27],[.27,.27],[-.27,.27]]);
  const s=casting({...base,views:[{...face,target}],size:[1.4,1.4,.35],cells:32});
  const r=s.report([101,101]);
  assert.ok(r.audit.closed);
  assert.equal(r.views[0].mask[50*101+50],0);
  assert.ok(r.views[0].iou>.95);
});

test("disconnects, optional bridges, and the projection cost of a strut",()=>{
  const target=(x:number,y:number)=>(Math.abs(x)-.44)**2+y*y<.066;
  const opts:CastingSpec={...base,views:[{...face,target}],size:[1.4,1.4,.4],cells:30};
  const raw=casting({...opts,connect:"all"}).report();
  const bridge=casting({...opts,connect:"bridge"}).report();
  const kept=casting(opts).report();
  assert.equal(raw.audit.shells,2);
  assert.equal(kept.audit.shells,1);
  assert.equal(bridge.bridges.length,1);
  assert.ok(bridge.audit.closed&&bridge.components===1&&bridge.audit.shells===1);
  assert.ok(bridge.views[0].spill>raw.views[0].spill);
  assert.ok(bridge.views[0].recall>kept.views[0].recall);
});

test("conflicting silhouettes explain unreached pixels and tolerate no overlap",()=>{
  const l={...face,target:(x:number,y:number)=>x<-.25&&circle(x,y)};
  const r={...face,name:"right",target:(x:number,y:number)=>x>.25&&circle(x,y)};
  const s=casting({...base,views:[l,r]});
  assert.equal(s.mesh.triangles.length,0);
  assert.equal(s.report().worst,0);
  const witness=s.explain("face",-.55,0);
  assert.ok(witness.target&&witness.margin<0);
  assert.equal(witness.blocker,"right");
  assert.ok(!s.report().audit.closed);
  assert.ok(s.report().views[0].conflicts.right>0);
});

test("audit detects winding and open boundaries",()=>{
  const s=casting(base);
  assert.ok(castingAudit(s.mesh).closed);
  s.mesh.triangles[0].reverse();
  assert.equal(castingAudit(s.mesh).reversed,3);
  s.mesh.triangles.shift();
  assert.equal(castingAudit(s.mesh).boundary,3);
});

test("packed hierarchy stores real mesh triangles and no target data",()=>{
  let raw=Buffer.alloc(0);
  const s=casting({...base,cells:16});
  const part=shadowPart((count,o={})=>{
    raw=Buffer.from(o.bytes!,"base64");return {kind:"buffer",count,id:o.id!};
  },s.mesh,{walls:[{...face,position:"vec3f(0,0,2+t)",occluders:[{a:[0,0,1],b:[1,1,1],radius:.1}]}]});
  part.bindings!();
  assert.equal(raw.length%16,0);
  const row=(i:number,j:number)=>raw.readFloatLE(16*i+4*j);
  assert.equal(row(0,3),raw.length/16);
  let count=0;
  for(let i=0;i<raw.length/16;) {
    const end=row(i,3),n=row(i+1,3);
    assert.ok(end>i&&end<=raw.length/16);
    if(n)assert.equal(end,i+2+n*3);
    count+=n;i+=2+n*3;
  }
  assert.equal(count,s.mesh.triangles.length);
  assert.ok(part.code?.includes("castCapsule"));
});

test("moving emitter leaves fixed receiver in place and accounts for finite blockers",()=>{
  const moved=projectMesh(plate,face,[64,64],{source:[.62,.18,3]});
  assert.deepEqual(moved,projectMesh(plate,{...face,normal:[0,0,1],source:[.62,.18,3]},[64,64]));
  const empty:CastingMesh={positions:[],triangles:[]};
  const outside=projectMesh(empty,face,[41,41],{occluders:[{a:[0,0,4],b:[0,0,4],radius:.15}]});
  assert.equal(outside.some(Boolean),false);
  for(const y of [0,.5]) {
    const stripe=projectMesh(empty,face,[41,41],{occluders:[{a:[0,-y,.5],b:[0,y,.5],radius:.05}]});
    assert.equal(stripe[20*41+20],1);
    assert.equal(stripe[20*41+27],0);
    assert.equal(stripe[14*41+20],y===0?0:1);
  }
});

test("custom positive-inside field crops the solid and explains losses",()=>{
  const job=casting({...base,stock:x=>-x});
  assert.ok(job.mesh.positions.every(([x])=>x<1e-8));
  const reason=job.explain("face",.5,0);
  assert.equal(reason.blocker,"stock");
  assert.ok(reason.margin<0);
});

// node --experimental-strip-types --test tools/test-paper.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {paper,type PaperFold} from "../lib/scenewright/paper.ts";

const half:PaperFold={crease:[[.5,0],[.5,1]],degrees:180,pick:[1,.5],during:[0,1]};
const corner:PaperFold={axis:[[0,0,0],[-.5,0,-.5]],degrees:-180,pick:[.48,0],during:[1,2]};
const make=(...folds:PaperFold[])=>paper({size:[1,1],folds});
const close=(a:number,b:number,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+" vs "+b);
const same=(a:number[],b:number[])=>a.forEach((v,i)=>close(v,b[i]));

test("single crease has exact pivot, arc, normals, tangent and reverse travel",()=>{
  const sheet=make(half,{...half,flap:true,degrees:-180,during:[1,2]});
  for(let i=0;i<=120;i++){
    const t=i/60,u=Math.min(t,2-t),angle=Math.PI*u*u*(3-2*u);
    const g=sheet.grip(t,[1,.2]);
    same(g.point,[.5*Math.cos(angle),.5*Math.sin(angle),-.3]);
    same(g.tangent,[Math.cos(angle),Math.sin(angle),0]);
    same(g.normal,[-Math.sin(angle),Math.cos(angle),0]);
    same(sheet.grip(t,[.5,0]).point,[0,0,-.5]);
    same(sheet.grip(t,[.1,.2]).point,[-.4,0,-.3]);
  }
});
test("diagonal through two layers closes to four, UV and XYZ axes agree",()=>{
  const a=make(half,corner);
  const b=make(half,{crease:[[.5,.5],[0,0]],degrees:-180,pick:[.48,0],during:[1,2]});
  assert.equal(a.faces.length,4);
  assert.equal(a.audit(1).stacks.length,2);
  assert.equal(a.audit(2).stacks.length,6);
  same(a.grip(2,[.5,0]).point,[-.5,0,0]);
  same(a.grip(1.5,[.5,0]).point,[-.25,Math.sqrt(.125),-.25]);
  for(let i=0;i<=120;i++){
    const t=i/60,report=a.audit(t);
    close(report.strain,0);
    assert.ok(report.minY>=-1e-10);
    assert.deepEqual(report.piercings,[]);
    const other=b.at(t);
    a.at(t).forEach((p,j)=>same(p,other[j]));
  }
});
test("a connected flap peels away, leaving the layer beneath untouched",()=>{
  const a=make(half,{crease:[[.75,0],[.75,1]],degrees:-90,pick:[1,.5],during:[1,2],flap:true});
  same(a.grip(2,[1,.5]).point,[-.25,.25,0]);
  same(a.grip(2,[0,.5]).point,[-.5,0,0]);
  assert.equal(a.audit(2).stacks.length,1);
});
test("nested simultaneous folds preserve one manifold indexed sheet",()=>{
  const a=pleat(),mesh=a.bake({fps:60,duration:1});
  const edges=new Map<string,number>();
  for(const f of mesh.triangles)for(let i=0;i<3;i++){
    const k=[f[i],f[(i+1)%3]].sort().join();
    edges.set(k,(edges.get(k)??0)+1);
  }
  assert.ok([...edges.values()].every(n=>n===1||n===2));
  assert.equal(a.uvs.length-edges.size+a.triangles.length,1);
  mesh.deform.frames.forEach((pose,i)=>{
    const report=a.audit(i/60,pose);
    close(report.strain,0);
    assert.deepEqual(report.piercings,[]);
    close(report.minY,0);
  });
  mesh.deform.frames[0][0][0]+=.01;
  assert.ok(a.audit(0,mesh.deform.frames[0]).strain>.01);
  close(a.audit(0).strain,0);
});
function pleat(){
  return paper({size:[.48,.19],folds:[78,-156,156].map((degrees,i):PaperFold=>({
    crease:[[(i+1)/4,0],[(i+1)/4,1]],pick:[1,.5],during:[0,1],degrees
  }))});
}
test("closing wedge limits a tangent pad by distance times tan(half opening)",()=>{
  const a=pleat();
  for(const u of [.78,.97]){
    const uv:[number,number]=[u,.5];
    const r=a.fitPad({uv,maximum:.025,during:[0,1],fps:120});
    close(r.radius,(u-.75)*.48*Math.tan(12*Math.PI/180),2e-9);
    assert.equal(r.limit?.time,1);
    const big=r.radius*1.05;
    assert.ok(a.clearance(1,a.grip(1,uv).pads(big)[0],big).gap<0);
    for(let i=0;i<=120;i++){
      const t=i/120,small=.98*r.radius;
      close(a.clearance(t,a.grip(t,uv).pads(small)[0],small).gap,0);
    }
  }
  close(a.clearance(0,[.243,.004,0],.001).gap,.004);
});
test("a folded tip can pierce the fixed floor panel without stretching",()=>{
  const a=make({...half,crease:[[.3,0],[.3,1]],degrees:150},
    {crease:[[.5,0],[.5,1]],degrees:90,flap:true,pick:[1,.5],during:[1,2]});
  assert.deepEqual(a.audit(1).piercings,[]);
  assert.equal(a.audit(2).piercings.length,1);
  close(a.audit(2).strain,0);
});
test("bad axes, nonrigid or premature stack folds fail with diagnostics",()=>{
  assert.throws(()=>make({...half,pick:[.5,1]}),/on the crease/);
  assert.throws(()=>make({...half,crease:[[0,0],[0,1]]}),/misses/);
  assert.throws(()=>make({...half,degrees:90},corner),/tear/);
  assert.throws(()=>make(half,{...corner,during:[.5,2]}).at(.75),/overlapping folds/);
  assert.throws(()=>make(half).bake({fps:1e7,duration:1}),/budget/);
});

test("a reverse pocket closes with the expected reflected tip angle",()=>{
  for(const side of [1,-1] as const)for(const spread of [20,45,68]){
    const a=paper({size:[1,.7],base:{kind:"reverse",pivot:[.5,.5],spread,side,during:[0,1]}});
    assert.equal(a.faces.length,4);
    const r=a.scan({during:[0,1],fps:120,floor:0});
    assert.ok(r.ok);
    assert.ok(r.maxStrain<1e-10);
    const angle=spread*Math.PI/90;
    same(a.grip(1,[side>0?1:0,.5]).point,[side*.5*Math.cos(angle),0,-.5*Math.sin(angle)]);
  }
});

test("Miura closure and reopening preserve every panel and the rectangle boundary",()=>{
  const nx=6,nz=5;
  const a=paper({size:[.5,.35],base:{kind:"miura",cells:[nx,nz],skew:.28,
    during:[0,2],close:u=>Math.sin(u*Math.PI)}});
  assert.equal(a.faces.length,nx*(nz+1));
  const area=a.triangles.reduce((sum,[i,j,k])=>{
    const [p,q,r]=[i,j,k].map(v=>a.uvs[v]);
    const twice=(q[1]-p[1])*(r[0]-p[0])-(q[0]-p[0])*(r[1]-p[1]);
    assert.ok(twice>0);
    return sum+twice/2;
  },0);
  close(area,1);
  const result=a.scan({during:[0,2],fps:30,floor:0});
  assert.ok(result.ok);
  assert.ok(result.maxStacks>0);
  assert.ok(result.maxStrain<1e-10);
  const flat=a.at(0);
  a.at(1).forEach(p=>close(p[0],0));
  a.at(2).forEach((p,i)=>same(p,flat[i]));
});

test("six creases collapse, then two isolated tips turn over and reverse",()=>{
  const folds=[1,-1].flatMap((side):PaperFold[]=>{
    const x=side>0?1:0,u=side>0?.875:.125;
    return [
      {axis:[[side*.25,0,-.5],[side*.25,0,0]],pick:[x,0],flap:true,degrees:side*140,during:[1,2]},
      {crease:[[u,0],[u,.125]],pick:[x,0],flap:true,degrees:-side*100,during:[2,3]}
    ];
  });
  const a=paper({size:[1,1],base:{kind:"waterbomb",during:[0,1]},folds});
  assert.equal(a.faces.length,14);
  const r=a.scan({during:[0,3],fps:60,floor:0});
  assert.ok(r.ok);
  assert.ok(r.maxStrain<1e-10);
  assert.equal(r.samples,181);
  for(const x of [0,1]){
    const tip=a.grip(3,[x,0]).point;
    same(tip,[(x-.5)*.5,.25*Math.sin(40*Math.PI/180),-.5]);
    same(a.grip(3,[x,1]).point,[x-.5,0,-.5]);
  }
});

test("scan identifies the offending angle and reproduces a usable earlier stop",()=>{
  const first:PaperFold={...half,crease:[[.3,0],[.3,1]],degrees:150};
  const second:PaperFold={crease:[[.5,0],[.5,1]],degrees:90,flap:true,pick:[1,.5],during:[1,2]};
  const options={during:[0,2] as [number,number],fps:60};
  const r=make(first,second).scan(options);
  assert.ok(!r.ok&&r.panels);
  assert.equal(r.active[0].fold,2);
  const degrees=r.active[0].previousDegrees!;
  // The intersection first enters the .3 m fixed panel through its free edge.
  const critical=30+180/Math.PI*Math.atan(.1/(.3-.2*Math.cos(Math.PI/6)));
  assert.ok(degrees<=critical&&r.active[0].degrees>critical);
  assert.ok(make(first,{...second,degrees}).scan(options).ok);
  const floor=make({...half,degrees:-35}).scan({...options,floor:0});
  assert.ok(!floor.ok&&floor.uv);
  close(floor.uv[0],1);
});

test("four corners fold onto a material target without calculating crease axes",()=>{
  const corners:[number,number][]=[[0,0],[0,1],[1,1],[1,0]];
  const a=make(...corners.map((pick,i):PaperFold=>({
    pick,onto:[.5,.5],degrees:180,during:[i,i+1]
  })));
  const result=a.scan({during:[0,4],fps:60,floor:0});
  assert.ok(result.ok);
  assert.equal(result.maxStacks,4);
  for(const p of corners)same(a.grip(4,p).point,[0,0,0]);
  assert.throws(()=>make({...half,degrees:90},
    {pick:[0,0],onto:[1,1],degrees:180,during:[1,2]}),/outside the pick plane/);
});

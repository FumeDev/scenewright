// node --experimental-strip-types --test tools/test-relations.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import type {Mesh} from "../lib/scenewright/stage.ts";
import type {Site} from "../lib/scenewright/relations.ts";
const hooks=registerHooks({resolve(id,ctx,next){
  if(id==="scenewright"||id.startsWith("scenewright/")){
    return {shortCircuit:true,url:new URL("../lib/scenewright/"+(id.split("/")[1]??"index")+".ts",import.meta.url).href};
  }
  return next(id,ctx);
}});
const {form,region,near,along,sweep,sculpt}=await import("../lib/scenewright/sculpt.ts");
const {assembly,rail,cylinder,plane,sphere,repair,seat}=await import("../lib/scenewright/relations.ts");
const {boxMesh}=await import("../lib/scenewright/stage.ts");
hooks.deregister();
type V=[number,number,number];
const close=(x:number,y:number,eps=1e-7)=>assert.ok(Math.abs(x-y)<=eps,x+" != "+y);
const xyz=(m:Mesh,i:number)=>m.vertices.slice(i*8,i*8+3) as V;
const normal=(m:Mesh,i:number)=>m.vertices.slice(i*8+4,i*8+7) as V;
const line=rail([0,0,0],[0,2,0]);
const floor=plane([0,0,0]);
const cases=[
  ["organic fingertip",sculpt({sections:[[0,0,0],[.01,.009,.008],[.04,.007,.006],[.05,0,0]],sides:16})],
  ["turned handle",sculpt({sections:[[0,.027,.027],[.01,.032,.032],[.055,.022,.022]],sides:24})],
  ["stem",sweep([[0,0,0],[.006,.023,0],[.022,.052,.009]],v=>.005-.003*v,18)]
] as const;
for(const [name,base] of cases){
  test(name+" rest selection, topology, relief, mirror and landmark",()=>{
    const before=structuredClone(base);
    const p=xyz(base,12);
    const e=form(base).mark("socket",p).pull(near(p,.006),[.0005,0,0]);
    close(e.at("socket").point[0],p[0]+.0005);
    const f=e.broaden(region("lower"),1.04).taper("y",.95)
      .inflate(near(p,.01),.0001).crease(along([p,xyz(base,20)],.01),.0001)
      .smooth({preserveEdges:true}).relief((_,u,v)=>.00001*Math.cos(u*4*Math.PI)*v);
    assert.deepEqual(base,before);
    assert.deepEqual(f.mesh.indices,base.indices);
    assert.ok(Number.isFinite(f.inspect().error));
    assert.ok(f.at("socket").normal.every(Number.isFinite));
    const m=f.mirror("x",.01);
    close(xyz(m,11)[0],.02-xyz(f.mesh,11)[0]);
    close(normal(m,11)[0],-normal(f.mesh,11)[0]);
    assert.throws(()=>e.at("absent"),/Unknown/);
  });
  test(name+" seating, inspection and bounded repair",()=>{
    const m=seat(base,[0,0,0],[0,1,0],{clearance:.002});
    close(m.mesh.bounds[0][1],.002);
    assert.ok(m.passed);
    const locked=seat(base,[0,1,0],[0,1,0],{maxMove:.01});
    assert.equal(locked.passed,false);
    const bad=seat(base,[0,0,0],[0,1,0],{pads:{wrong:i=>xyz(base,i)[1]>.03}});
    assert.equal(bad.passed,false);
    const field=plane([0,base.bounds[0][1]+.0001,0]);
    const r=repair(base,[field],{maxMove:.001});
    assert.ok(r.passed&&r.moved>0);
    close(r.before,.0001);close(r.error,0);
    assert.deepEqual(r.mesh.indices,base.indices);
    assert.equal(repair(base,[field],{movable:()=>false}).passed,false);
    assert.equal(repair(base,[field],{maxMove:.00004}).passed,false);
  });
}
test("hard box edges preserved and winding of swept mesh points out",()=>{
  const cube=boxMesh([1,1,1]);
  assert.deepEqual(form(cube).smooth().mesh.vertices,cube.vertices);
  const branch=sweep([[0,0,0],[0,1,0],[0,2,0]],.1,12);
  const p=xyz(branch,12),n=normal(branch,12);
  close(p[0]*n[0]+p[2]*n[2],.1);
  const edges=new Map<string,number>();
  branch.indices.forEach((a,i)=>{
    const b=branch.indices[i-i%3+(i+1)%3];
    const key=[a,b].sort().join(",");
    edges.set(key,(edges.get(key)??0)+1);
  });
  assert.ok([...edges.values()].every(c=>c===2));
});
test("articulated wrist reaches a plane, tracks moving anchor, reports actual failure",()=>{
  const rig=assembly({shoulder:{at:[0,1,0],fixed:true},elbow:{at:[.6,.7,0],parent:"shoulder"},
    wrist:{at:[.44,.18,0],parent:"elbow",radius:.06}}).contact("wrist",floor);
  const a=rig.solve({tolerance:1e-7});
  assert.ok(a.passed,a.detail);close(a.joints.wrist[1],.06);
  const b=rig.solve({pose:{shoulder:[.05,.92,0]}});
  assert.ok(b.passed,b.detail);
  assert.deepEqual(a,rig.solve({tolerance:1e-7}));
  const measured=rig.verify(()=>rig.rest,[0,1]);
  close((measured.sample(0,0) as {error:number}).error,.12);
  assert.throws(()=>rig.verify(()=>({}),[0,1]).sample(0,0),/Missing/);
});
test("axle projects perpendicular initial markers and piston hits stop",()=>{
  const a=assembly({left:{at:[-.2,1,.3]},right:{at:[.2,1,.3]},piston:{at:[1,2,3]}})
    .coaxial("left","right",line).slide("piston",line,[0,1.6]).solve();
  assert.ok(a.passed);close(a.joints.right[1]-a.joints.left[1],.4);
  assert.deepEqual(a.joints.piston,[0,1.6,0]);
});
test("tendril winds around post with finite radius and controlled pitch",()=>{
  const sites:Record<string,Site>={};
  for(let i=0;i<49;i++)sites["tip"+i]={at:[0,i/48,0],radius:.02};
  const ids=Object.keys(sites),vine=assembly(sites).wrap(ids,line,.13,{turns:2,rise:1});
  for(const name of ids)vine.contact(name,cylinder(line,.13));
  const a=vine.solve();
  assert.ok(a.passed,a.detail);close(a.joints.tip48[1],1);
  const m=sweep(ids.map(id=>a.joints[id]),.02);
  assert.ok(m.vertices.every(Number.isFinite));
});
test("draped chain holds root and settles above a support",()=>{
  const chain=assembly({start:{at:[0,.11,0],fixed:true},bend:{parent:"start",at:[.15,.11,0]},end:{parent:"bend",at:[.3,.11,0],radius:.02}})
    .drape(["bend","end"],floor,[0,-.4,0]).contact("end",floor);
  const r=chain.solve({iterations:320});
  assert.ok(r.passed,r.detail);close(r.joints.end[1],.02,.0002);
  assert.deepEqual(r.joints.start,[0,.11,0]);
});
test("point direction, collisions, inconsistent and locked constraints",()=>{
  const aim=assembly({eye:{at:[0,0,0],fixed:true},axis:{at:[0,0,1],parent:"eye"}}).lookAt("eye","axis",[1,0,0]).solve();
  assert.deepEqual(aim.joints.axis,[1,0,0]);
  const hit=assembly({x:{at:[0,0,0],radius:.1},y:{at:[0,0,0],radius:.1}}).separate(["x","y"]).solve();
  close(hit.joints.y[0]-hit.joints.x[0],.2);
  const stuck=assembly({pin:{at:[0,0,0],fixed:true}}).support("pin",sphere([0,0,0],.2)).solve();
  assert.equal(stuck.passed,false);close(stuck.error,.2);
  const conflict=assembly({p:{at:[0,0,0]}}).reach("p",[1,0,0]).contact("p",plane([0,0,0],[1,0,0])).solve();
  assert.equal(conflict.passed,false);assert.match(conflict.detail,/reach p/);
});
test("reject invalid inputs",()=>{
  assert.throws(()=>assembly({p:{at:[0,0,0],parent:"p"}}),/cycle/);
  assert.throws(()=>assembly({p:{at:[0,0,0]}}).reach("z",[0,0,0]),/Unknown/);
  assert.throws(()=>rail([0,0,0],[0,0,0]),/nonzero/);
  assert.throws(()=>sweep([[0,0,0],[0,0,0]],.1),/Stationary/);
  assert.throws(()=>along([],1),/Empty/);
  assert.throws(()=>form(cases[0][1]).inflate(()=>NaN,1),/Nonfinite/);
});


test("two-link analytic seed bends a straight chain and exposes unreachable goals",()=>{
  const chain=()=>assembly({a:{at:[0,0,0],fixed:true},b:{at:[1,0,0],parent:"a"},c:{at:[2,0,0],parent:"b"}});
  const a=chain().reach("c",[1,0,0],[0,1,0]).solve();
  assert.ok(a.passed);close(a.joints.b[1],Math.sqrt(.75));
  const b=chain().reach("c",[3,0,0]).solve();
  assert.ok(!b.passed&&b.error>.49);
  assert.equal(b.joints.a[0],0);
});
test("directional clearance catches a buried chin, checks piston stroke and preserves layer order",()=>{
  const collar=assembly({collar:{at:[.02,.5,0],fixed:true},chin:{at:[.09,.492,0]}})
    .spacing("collar","chin",[0,1,0],[.024,.05]);
  close(collar.inspect().error,.032);close(collar.solve().joints.chin[1],.524);
  const piston=assembly({base:{at:[0,0,0]},head:{at:[1,0,0],weight:3}})
    .spacing("base","head",[2,0,0],[.2,.6]).solve();
  close(piston.joints.head[0],.7);close(piston.joints.base[0],.1);
  const lining=assembly({shell:{at:[0,0,0],fixed:true},lining:{at:[0,.01,.005]}})
    .spacing("shell","lining",[0,0,1],[-.003,-.001]).solve();
  close(lining.joints.lining[2],-.001);
});
test("a rig with a planted pair of pads measures actual posed contacts",()=>{
  const pads={a:(i:number)=>i===0,b:(i:number)=>i===1};
  const part=sweep([[0,0,0],[0,.1,0]],.01);
  const aligned=seat(part,[0,0,0],[0,1,0],{pads});
  assert.ok(aligned.passed);
  const tilted=seat(part,[0,0,0],[1,1,0],{pads});
  assert.ok(!tilted.passed&&tilted.contacts.some(c=>c.gap>.001));
});
test("programmed coil, garment trim and curved metal strap keep their intended radii",()=>{
  for(const [axis,radius,turns,rise] of [[rail([0,0,0],[0,0,1]),.01,4,.11],
    [rail([.2,.1,0],[0,1,0]),.18,.83,.015],[rail([.3,0,0],[1,1,1]),.035,.5,0]] as const){
    const names=Array.from({length:97},(_,j)=>"mark"+j);
    const rest:Record<string,Site>={};
    for(const name of names)rest[name]={at:[0,0,0],radius:.001};
    const solution=assembly(rest).wrap(names,axis,radius,{turns,rise,start:73}).solve();
    const field=cylinder(axis,radius);
    for(const id of names)close(field.measure(solution.joints[id]).gap,.001);
    const m=sweep(names.map(id=>solution.joints[id]),.001,12);
    assert.ok(m.vertices.every(Number.isFinite));
  }
});
test("repair reports infeasible slots, collapsed faces and capped travel",()=>{
  const block=boxMesh([.1,.1,.1]);
  const slot=repair(block,[plane([0,.01,0]),plane([0,0,0],[0,-1,0])],{maxMove:.2});
  assert.equal(slot.passed,false);assert.ok(slot.collapsed>0);
  assert.ok(slot.error>=.01);assert.ok(slot.peak<=.2);
});


test("aim a camera, steer a front wheel marker and track a flower toward moving sun",()=>{
  for(const [root,rest,target] of [
    [[1,2,3],[1,2,3.02],[0,0,-4]],
    [[.4,.05,.3],[.4,.05,.6],[1,.05,1]],
    [[0,.2,0],[0,.23,0],[-.2,.5,.2]]
  ] as V[][]){
    const a=assembly({pivot:{at:root,fixed:true},sight:{at:rest,parent:"pivot"},goal:{at:target,fixed:true}})
      .lookAt("pivot","sight","goal");
    const q=a.solve(),fraction=Math.hypot(...rest.map((x,i)=>x-root[i]))/Math.hypot(...target.map((x,i)=>x-root[i]));
    assert.ok(q.passed);
    q.joints.sight.forEach((x,i)=>close(x,root[i]+fraction*(target[i]-root[i])));
  }
});
test("linear guides preserve spacing on a lens barrel, a lift and a drawer",()=>{
  for(const [direction,stroke,span] of [[[0,0,1],.03,.012],[[0,1,0],3.6,2],[[1,0,0],.47,.4]] as [V,number,number][]){
    const guide=rail([0,0,0],direction);
    const a=assembly({front:{at:direction.map(x=>x*stroke*1.5) as V},
      back:{at:direction.map(x=>x*(stroke*1.5+span)) as V}})
      .slide("front",guide,[0,stroke]).coaxial("front","back",guide).solve({tolerance:1e-8});
    assert.ok(a.passed,a.detail);
    a.joints.front.forEach((v,i)=>close(v,stroke*direction[i]));
    a.joints.back.forEach((v,i)=>close(v,(stroke+span)*direction[i]));
  }
});
test("a suspended cable, a hem over a rail and a shoot over a stone respect their supports",()=>{
  const supports=[plane([0,0,0]),cylinder(rail([.05,-.12,0],[0,0,1]),.12),sphere([0,-.2,0],.2)];
  for(const field of supports){
    const points:Record<string,Site>={};
    for(let i=0;i<7;i++)points["n"+i]={at:[i*.04-.12,.104+.02*Math.cos(i),0],radius:.005,
      fixed:!i,parent:i?"n"+(i-1):undefined};
    const control=assembly(points).drape(Object.keys(points),field,[0,-.29,0]);
    const fit=control.solve({iterations:1000,tolerance:.00001});
    assert.ok(fit.passed,fit.detail);
    assert.ok(fit.joints.n6[1]<.04);
    for(const p of Object.values(fit.joints))assert.ok(field.measure(p).gap>=.005-.00001);
  }
});

// node --experimental-strip-types --test tools/test-layers.ts
import {registerHooks} from "node:module";
declare module "node:module" {
  function registerHooks(hooks:{resolve:(id:string,context:unknown,next:(id:string,context:unknown)=>unknown)=>unknown}):unknown;
}
import {test} from "node:test";
import assert from "node:assert/strict";
import type {LayerOptions} from "scenewright/layers";
import type {PaperFold} from "scenewright/paper";
registerHooks({resolve(id,context,next){
  if(id==="scenewright"||id.startsWith("scenewright/"))
    return {url:new URL("../lib/scenewright/"+(id.split("/")[1]??"index")+".ts",import.meta.url).href,shortCircuit:true};
  return next(id,context);
}});
const {layeredPaper}=await import("scenewright/layers");
const {paper}=await import("scenewright/paper");
const half:PaperFold={crease:[[.5,0],[.5,1]],degrees:180,pick:[1,.5],during:[0,1]};
const corner:PaperFold={axis:[[0,0,0],[-.5,0,-.5]],degrees:-180,pick:[.48,0],during:[1,2]};
const width=.002,gap=.0001,pitch=width+gap;
const make=(options:Partial<LayerOptions>)=>layeredPaper({size:[1,1],thickness:width,gap,...options});
const close=(a:number,b:number,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+" versus "+b);
const same=(a:number[],b:number[],tol=1e-9)=>a.forEach((x,i)=>close(x,b[i],tol));

function closed(s:ReturnType<typeof layeredPaper>){
  const edges=new Map<string,number[]>();
  for(const tri of s.triangles)tri.forEach((a,i)=>{
    const b=tri[(i+1)%3];
    assert.notEqual(a,b);
    const key=[Math.min(a,b),Math.max(a,b)].join(",");
    edges.set(key,[...edges.get(key)??[],Math.sign(a-b)]);
  });
  for(const d of edges.values()){assert.equal(d.length,2);assert.equal(d[0],-d[1]);}
  assert.equal(s.uvs.length-edges.size+s.triangles.length,2);
}
test("stock has closed oriented front, back and cut edges, even after subdivision",()=>{
  for(const folds of [[],[half],[half,corner],[half,{crease:[[.75,0],[.75,1]],pick:[1,.5],degrees:-90,during:[1,2],flap:true} as PaperFold]]){
    const s=make({folds});
    closed(s);
    const p=s.part();
    for(const key of ["Front","Back","Edge"] as const)assert.equal(p.patches["stock"+key].mesh?.triangles.length,s.groups[key].length);
    for(const t of [0,.43,1,1.67,2]){
      const pose=s.at(t);
      assert.equal(pose.points.length,s.uvs.length);
      assert.ok(pose.points.every(p=>p.every(Number.isFinite)));
      for(const map of s.corners)for(const [a,b] of map.values())
        close(Math.hypot(...pose.points[a].map((x,k)=>x-pose.points[b][k])),width);
    }
  }
});
test("one displaced hinge sweeps a circular crease on both coatings",()=>{
  const s=make({folds:[half],segments:12});
  const k=s.seams.findIndex(l=>l.folds.includes(1));
  for(const t of [.1,.43,.65,1]){
    const row=s.at(t),a=Math.PI*t*t*(3-2*t),h=pitch/2;
    const pin=row.anchor({uv:[1,.5]}),seam=row.seam(k);
    same(pin.mid,[.5*Math.cos(a)+h*Math.sin(a),.5*Math.sin(a)+h*(1-Math.cos(a)),0]);
    close(seam.degrees,a*180/Math.PI);
    const crease=row.points.filter((_,i)=>Math.abs(s.uvs[i][0]-.5)<1e-9);
    assert.equal(crease.length,52);
    for(const [x,y] of crease)close(Math.abs(Math.hypot(x,y-h)-h),width/2);
  }
});
test("stack order, printed sides and inverse material selection survive a two-layer diagonal",()=>{
  const s=make({folds:[half,corner]});
  assert.ok(s.scan({during:[0,2],fps:120}).ok);
  const row=s.at(2),hits=row.pick([-.35,1,-.19],[0,-1,0]);
  assert.equal(hits.length,4);
  hits.forEach((hit,i)=>{
    close(hit.point[1],pitch*(3-i)+width/2);
    same(row.anchor(hit).point,hit.point);
    same(row.anchor(hit).normal,[0,1,0]);
  });
  assert.equal(new Set(hits.map(h=>h.panel)).size,4);
});
test("a taller remote landing lifts the final packet, which peels back on the same axis",()=>{
  const s=make({folds:[
    {pick:[0,0],onto:[.5,.5],degrees:180,during:[0,1]},
    {pick:[1,1],onto:[.5,.5],degrees:180,during:[0,1]},
    {pick:[1,0],onto:[.39,.61],degrees:180,during:[1,2]},
    {pick:[0,1],onto:[.63,.37],degrees:180,during:[2,3]},
    {pick:[0,1],hinge:4,degrees:-180,during:[3,4]}
  ]});
  close(s.axes[3].axis[1],2*pitch);
  same(s.axes[4].shift,s.axes[3].shift);
  assert.ok(s.scan({during:[0,4],fps:60}).ok);
  s.at(2).points.forEach((p,i)=>same(p,s.at(4).points[i]));
  const top=s.at(3).pick([.01,.2,.01],[0,-1,0])[0];
  close(top.point[1],pitch*4+width/2);
  closed(s);
});
test("explicit seeds collect the intended layers of a closed book",()=>{
  const flap:PaperFold={crease:[[.25,0],[.25,1]],pick:[.93,.5],flap:true,degrees:-90,during:[1,2]};
  const one=make({folds:[half,flap]});
  const two=make({folds:[half,{...flap,also:[[.07,.5]]}]});
  assert.equal(one.axes[1].moving.filter(Boolean).length,1);
  assert.equal(two.axes[1].moving.filter(Boolean).length,2);
  assert.ok(two.scan({during:[0,2],fps:60}).ok);
  const uv:[number,number]=[.07,.5];
  close(one.at(2).anchor({uv}).mid[1],0);
  assert.ok(two.at(2).anchor({uv}).mid[1]>.18);
});
test("partial reopening retraces the same finite axis",()=>{
  for(const degrees of [70,90,140,-130,-180]){
    const s=make({folds:[{...half,degrees},{hinge:1,pick:half.pick,degrees:-degrees,during:[1,2]}]});
    for(let j=0;j<=18;j++){
      const p=s.at(j/18).points,q=s.at(2-j/18).points;
      p.forEach((x,i)=>same(x,q[i]));
    }
  }
});
test("carrier rotation moves the chosen coating, mount and seam through a turnover",()=>{
  const s=make({folds:[half],turns:[{axis:[[0,0,0],[1,0,0]],degrees:180,translate:[0,.2,0],during:[1,2]}]});
  const pin={uv:[.22,.3] as [number,number]},jaw=s.mount("jaw",pin,.014);
  same(jaw.at(2).point,[-.28,.199,.2]);
  same(jaw.at(2).pad,[-.28,.185,.2]);
  same(jaw.at(2).normal,[0,-1,0]);
  const e=s.at(2).seam(s.seams.findIndex(q=>q.folds.length>0));
  close(e.degrees,180);close(Math.abs(e.tangent[2]),1);
  const ideal=paper({size:[1,1],turns:[{translate:[0,.41,0],during:[0,1]}]});
  same(ideal.grip(1,[.5,.5]).point,[0,.41,0]);
});
test("a pad between layers is limited by half the coating gap",()=>{
  const s=make({folds:[half]});
  const pin={uv:[.2,.42] as [number,number],during:[0,1] as [number,number],fps:30,maximum:.02};
  close(s.fitPad(pin).radius,gap/2,2e-9);
  close(s.fitPad({...pin,side:-1}).radius,.02);
  const r=s.at(1);
  assert.ok(r.clearance(r.anchor(pin).mid).gap<0);
  assert.ok(r.clearance(r.anchor(pin).pad(.005),.005).gap<0);
});
test("folding through a stationary layer reports the first offending plates",()=>{
  const s=make({folds:[half,{hinge:1,pick:[1,.5],degrees:90,during:[1,2]}]});
  const r=s.scan({during:[0,2],fps:120});
  assert.ok(!r.ok&&r.hit&&r.time>1&&r.previous!==undefined&&r.hit.penetration>0);
});
test("analytic pockets, squash and square sink preserve panel lengths and separate their stacks",()=>{
  for(const side of [1,-1] as const)for(const kind of ["waterbomb","reverse","squash","sink"] as const){
    const s=make({base:{kind,side,pivot:[.44,.51],spread:52,during:[0,1]}});
    const r=s.scan({during:[0,1],fps:72});
    assert.ok(r.ok&&r.maxStrain<1e-10,JSON.stringify(r));
    assert.ok(s.audit(1).neutral.stacks.length>0);
    closed(s);
    if(kind==="sink"){
      const p=s.sheet.grip(1,[.5,.5]).point,q=s.sheet.grip(1,[.7,.5]).point;
      close(q[1]-p[1],.2);
    }
  }
});
test("the standing boundary petal opens its two wings and reverses through a measured tip angle",()=>{
  for(const spread of [48,60,74])for(const side of [1,-1] as const){
    const s=make({size:[.2,.48],base:{kind:"petal",side,spread,during:[0,1],close:u=>u}});
    const a=s.sheet.grip(.4,[side===1?1:0,.5]),b=s.sheet.grip(1,[side===1?1:0,.5]);
    close(a.point[1],0);
    close(b.point[1],.2*Math.sin((180-2*spread)*Math.PI/180));
    const wing=(v:number)=>s.sheet.grip(.7,[.5,v]).point;
    assert.ok(wing(.8)[2]>0&&wing(.2)[2]<0);
    assert.ok(s.scan({during:[0,1],fps:60}).ok);
    closed(s);
  }
});
test("a child crease leaves the coordinated collapse unchanged until it starts",()=>{
  const base={kind:"waterbomb" as const,during:[0,1] as [number,number]};
  const a=make({base});
  const b=make({base,folds:[{axis:[[.25,0,-.5],[.25,0,0]],pick:[1,0],flap:true,degrees:140,during:[1,2]}]});
  for(const t of [0,.22,.56,.9,1])for(const uv of b.centroid)
    same(a.at(t).anchor({uv}).point,b.at(t).anchor({uv}).point);
  assert.ok(b.scan({during:[0,2],fps:60}).ok);
});
test("transfer to a narrow accordion follows all five printed leaves in the folded order",()=>{
  const folds=[180,-180,180,-180].map((degrees,i):PaperFold=>{
    const u=(i+1)/5;
    return {crease:[[u,0],[u,1]],pick:[1,.5],degrees,during:[0,1],flap:true};
  });
  const s=make({size:[.52,.145],folds});
  assert.ok(s.scan({during:[0,1],fps:120,floor:-width/2}).ok);
  const hits=s.at(1).pick([-.208,1,0],[0,-1,0]);
  assert.equal(hits.length,5);
  hits.forEach((p,i)=>{
    same(p.uv,[.9-i*.2,.5]);
    close(p.point[1],width/2+(4-i)*pitch);
    assert.equal(p.side,i%2?-1:1);
  });
  closed(s);
});
test("a non-square Miura map collapses and reopens with a rigid centreline and separate plates",()=>{
  const s=make({size:[.42,.26],thickness:.001,base:{kind:"miura",cells:[4,3],close:u=>4*u*(1-u),during:[0,1]}});
  const result=s.scan({during:[0,1],fps:80});
  assert.ok(result.ok&&result.maxStrain<1e-10,JSON.stringify(result));
  assert.ok(s.audit(.5).neutral.stacks.length>0);
  const a=s.at(0),b=s.at(1);
  a.points.forEach((p,i)=>same(p,b.points[i]));
  closed(s);
});
test("rejects unusable stock, degenerate bases and invalid plans",()=>{
  assert.throws(()=>make({thickness:0}),/thickness/);
  assert.throws(()=>make({segments:1}),/segments/);
  assert.throws(()=>make({turns:[{degrees:90,during:[0,1]}]}),/axis/);
  assert.throws(()=>make({folds:[{hinge:1,pick:[1,0],degrees:90,during:[0,1]}]}),/previous fold/);
  assert.throws(()=>make({folds:[{...half,also:[[0,1]]}]}),/seed/);
  assert.throws(()=>make({base:{kind:"petal",spread:42,during:[0,1]}}),/spread/);
  assert.throws(()=>make({size:[.4,.2],base:{kind:"sink",during:[0,1]}}),/square/);
  assert.throws(()=>make({base:{kind:"miura",cells:[3,0],during:[0,1]}}),/Miura/);
});

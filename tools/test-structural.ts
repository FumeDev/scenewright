// node --experimental-strip-types --test tools/test-structural.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {fracture,tiles,sectors,type BrittlePanel,type FractureSpec} from "../lib/scenewright/fracture.ts";
type V=[number,number,number];
const block=(name:string,center:V,size:V):BrittlePanel=>({name,center,size,cells:[1,1],transfer:0,strength:.3});
const near=(a:number,b:number,e=1e-7)=>assert.ok(Math.abs(a-b)<e,a+" vs "+b);
const beam=block("beam",[0,1.4,0],[.32,.32,.32]);
const ledge={...block("ledge",[0,.56,0],[1,.16,.64]),strength:10};
const spec:FractureSpec={masonry:{},fps:30,duration:4,panels:[beam,ledge],
  drivers:[{name:"ram",radius:.08,path:[[0,[0,2,0]],[.2,[0,1.64,0]]]}]};

test("exact endpoint impact stays on the surviving sill instead of passing through",()=>{
  const f=fracture(spec);
  near(f.pieces[0].release,.2);
  assert.equal(f.pieces[1].release,Infinity);
  const hit=f.impacts[0];
  assert.deepEqual([hit.a,hit.b],[0,1]);
  near(hit.point[1],.64,1e-6);
  near(hit.time,.2+Math.sqrt(2*.6/9.81),.001);
  near(f.pose(0,4).position[1],.8);
  assert.deepEqual(f.pose(0,4),f.pose(0,2));
  for(let i=0;i<=240;i++)near(f.penetration(i/60).error,0);
  near(f.audit(4).error,0,1e-6);
});

test("a later independent strike drops a sleeping load after its support fails",()=>{
  const f=fracture({...spec,drivers:[...spec.drivers,
    {name:"pin",radius:.04,path:[[0,[.45,1.2,0]],[2,[.45,1.2,0]],[2.04,[.45,.68,0]]]}]});
  near(f.pose(0,2).position[1],.8);
  near(f.pieces[1].release,2.04);
  near(f.pose(1,4).position[1],.08,1e-6);
  near(f.pose(0,4).position[1],.32,1e-6);
  assert.ok(f.events.filter(e=>e.kind==="rest"&&e.piece===0).length>=2);
});

test("edge-on-edge continuous hit with no vertex inside the other prism",()=>{
  // Each horizontal bar crosses the other at right angles. They move
  // more than their combined thickness during one integration step.
  const f=fracture({...spec,fps:12,substeps:1,restitution:0,panels:[
    {...block("bar",[0,1.4,0],[.08,.08,.66]),transfer:1},
    {...block("strip",[0,.5,0],[.52,.01,.04]),strength:300}],
    drivers:[{name:"tap",radius:.02,path:[[0,[0,2.46,0]],[.005,[0,1.46,0]]]}]});
  const hit=f.impacts[0];
  assert.ok(hit.speed>199&&hit.time<.01);
  near(hit.point[1],.505,1e-6);
  near(f.pose(0,4).position[1],.545);
  near(f.penetration(hit.time).error,0);
  near(f.audit(4).error,0,1e-6);
});

test("only a measured secondary impact triggers a linked deck and suspended tie",()=>{
  const bridge:BrittlePanel={...ledge,strength:1};
  const s=fracture({...spec,panels:[beam,bridge,{...block("tie",[1,.7,.2],[.17,.12,.17]),support:[]}],
    links:[{from:["ledge",.8,.5],to:["tie",.5,.5]}]});
  const hit=s.impacts.find(e=>e.b===1)!;
  assert.ok(!!hit&&hit.a===0);
  assert.equal(s.status(hit.time-1e-5,"ledge").released,0);
  near(s.pieces[1].release,hit.time);
  near(s.pieces[2].release,hit.time);
  assert.equal(s.events.find(e=>e.piece===2)?.kind,"unsupported");
  near(s.audit(4).error,0,1e-6);
  for(let i=0;i<=120;i++)near(s.penetration(i/30).error,0,1e-6);
});

test("radial rings have a real opening, correct area and wraparound adjacency",()=>{
  const n=14;
  const panels:BrittlePanel[]=[{...block("wheel",[0,1.4,0],[2,2,.1]),...sectors(n,{inner:.38,rings:3})}];
  const s=fracture({...spec,panels,drivers:[{name:"through",radius:.2,path:[[0,[0,1.4,1]],[.5,[0,1.4,-1]]]}]});
  assert.equal(s.events.length,0);
  assert.throws(()=>s.at("wheel",.5,.5),/empty/);
  assert.equal(s.pieces.length,n*3);
  assert.deepEqual([...s.pieces[n].neighbors].sort((a,b)=>a-b),[0,n+1,2*n-1,2*n]);
  const area=s.pieces.reduce((sum,p)=>{
    const v=p.vertices.slice(0,p.vertices.length/2);
    return sum+v.reduce((a,[x,y],i)=>a+x*v[(i+1)%v.length][1]-y*v[(i+1)%v.length][0],0)/2;
  },0);
  near(area,n*Math.sin(Math.PI*2/n)*.5*(1-.38**2));
  assert.throws(()=>sectors(2),/invalid sectors/);
  assert.throws(()=>sectors(8,{inner:1}),/invalid sectors/);
});

test("partial brick edges carry support over a recessed joint",()=>{
  const panels:BrittlePanel[]=[{...beam,...tiles([
    [[0,0],[1,0],[1,.5],[0,.5]],[[0,.5],[.5,.5],[.5,1],[0,1]],[[.5,.5],[1,.5],[1,1],[.5,1]],
  ]),support:["bottom"],joint:.08}];
  const s=fracture({...spec,panels,drivers:[]});
  assert.equal(s.status(0).anchors,1);
  assert.deepEqual(s.pieces[0].neighbors,[1,2]);
  assert.throws(()=>s.at("beam",.5,.5),/empty/);
  assert.throws(()=>fracture({...spec,panels:[beam,{...beam,name:"clone"}]}),/initial overlap/);
  assert.throws(()=>fracture({...spec,panels:[{...beam,...tiles([[[0,0],[0,1],[1,1],[1,0]]])}]}),/counterclockwise/);
});

test("nine loose blocks form a stationary, load-bearing pile",()=>{
  const f=fracture({...spec,panels:[
    {...block("stack",[0,1.2,0],[.2,1.35,.2]),cells:[1,9],support:[],jitter:0,joint:.03},
    block("pin",[1.1,1,0],[.1,.1,.1])],
    links:[{from:["pin",.5,.5],to:["stack",.5,.5]}],
    drivers:[{name:"tool",radius:.05,path:[[0,[1.1,1,.3]],[.1,[1.1,1,.1]]]}]});
  assert.equal(f.status(1,"stack").released,9);
  for(let i=0;i<9;i++){
    near(f.pose(i,4).position[1],(i+.5)*.1455,.00001);
    assert.deepEqual(f.pose(i,3),f.pose(i,4));
  }
  for(let i=0;i<=240;i++)near(f.penetration(i/60).error,0,.00001);
  assert.ok(f.impacts.some(e=>e.b==="floor"));
  assert.ok(f.impacts.some(e=>typeof e.b==="number"&&e.a<9&&e.b<9));
});

test("packed nonuniform transforms include exact release, impact and final hold",()=>{
  const f=fracture(spec);
  let bytes=Buffer.alloc(0);
  f.surface((count,o={})=>{bytes=Buffer.from(o.bytes!,"base64");return {kind:"buffer",count,id:o.id!};}).bindings!();
  const get=(row:number,col=0)=>bytes.readFloatLE((row*4+col)*4);
  const start=get(0,1),n=get(0,2)+1;
  assert.ok(n>1&&n<120);
  const seconds=Array.from({length:n},(_,i)=>get(start+4*i+3));
  near(seconds[0],.2);assert.ok(seconds.some(t=>Math.abs(t-f.impacts[0].time)<1e-6));
  seconds.forEach((t,i)=>{
    if(i)assert.ok(t>seconds[i-1]);
    near(get(start+4*i+1,3),f.pose(0,t).position[1],1e-6);
  });
  near(get(start+4*(n-1)+1,3),.8);
});

test("different densities exchange momentum in a horizontal collision",()=>{
  const run=(density:number)=>fracture({...spec,duration:1,restitution:0,panels:[
    {...block("driverBlock",[0,2,.65],[.2,.2,.2]),transfer:1},
    {...block("target",[0,2,0],[.2,.2,.2]),density}],
    drivers:[{name:"drive",radius:.05,path:[[0,[0,2,1.3]],[.1,[0,2,.8]]]}]});
  for(const density of [1,3]){
    const f=run(density),impact=f.impacts[0];
    near(impact.time,.19,1e-5);
    // The target has no initial momentum and the pair remain together.
    for(const id of [0,1]){
      const z=(t:number)=>f.pose(id,t).position[2];
      near((z(.24)-z(.21))/.03,-5/(1+density),.0001);
    }
    near(f.penetration(.24).error,0,1e-6);
  }
});

test("settling measures intermediate motion as well as the final endpoint",()=>{
  const f=fracture(spec);
  const hit=f.impacts[0].time;
  const p=f.settling(3,3-hit);
  assert.ok(p.error>.01&&p.detail.includes("beam"));
  near(f.settling(3,.4).error,0);
  assert.throws(()=>f.settling(3,0),/interval/);
  assert.throws(()=>fracture({...spec,masonry:undefined}).penetration(3),/masonry/);
});

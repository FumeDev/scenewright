// node --experimental-strip-types --test tools/test-hardware.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {hardware,boltCircle,type HardwareSpec,type HardwarePart} from "../lib/scenewright/hardware.ts";
import {driveKit} from "../lib/scenewright/drivekit.ts";
import {finish} from "../lib/scenewright/finishes.ts";

type V=[number,number,number];
const clock={fps:30,duration:3};
const distance=(a:V,b:V)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const midpoint=(a:V,b:V):V=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
const near=(x:number,y:number,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+" vs "+y);
const point=(x:V,y:V,e=1e-8)=>near(distance(x,y),0,e);

test("offset pivots and arbitrary parent axes rotate descendants in local frames",()=>{
  const model=hardware({...clock,parts:{
    gantry:{at:t=>[t,2,3],hinge:[0,2,0],angle:Math.PI/2,children:{
      joint:{at:[1,0,0],pivot:[0,1,0],angle:t=>t*Math.PI/2,box:[.1,2,.1],
        sockets:{end:[0,-1,0]},children:{tool:{at:[0,-1,0],shaft:[.03,.5]}}},
    }},
  }});
  const p=model.pose(1);
  point(p.point("joint.pivot"),[1,2,2]);
  point(p.point("joint.end"),[1,2,0]);
  point(p.point("tool"),p.point(["joint",0,-1,0]));
  point(p.point(["tool",0,0,.25]),[1.25,2,0]);
  for(let i=0;i<=81;i++){
    const t=i/30,a=model.pose(t);
    near(distance(a.point("joint.pivot"),a.point("tool")),2);
    near(distance(model.vertex(t,"tool",0),model.vertex(t,"tool",1+49)),distance(model.vertex(0,"tool",0),model.vertex(0,"tool",50)));
  }
});

test("fixed pitch slider linkage preserves both pin centers and travelling joints",()=>{
  const x=(t:number)=>Math.cos(t)+Math.sqrt(16-Math.sin(t)**2);
  const m=hardware({...clock,parts:{
    rotor:{angle:t=>t,shaft:[1.3,.1],sockets:{pin:[1,0,.2]}},
    shoe:{at:t=>[x(t),0,.2],box:[.43,.41,.24]},
  },links:{strap:{kind:"bar",from:"rotor.pin",to:"shoe",length:4,radius:.15,bore:.1}},
    mates:{bounds:{a:[0,0,.2],b:"shoe",range:[3,5]}}});
  for(let i=0;i<70;i++){
    const t=i/24,p=m.pose(t);
    near(m.audit(t).error,0);
    for(let k=0;k<=1;k++){
      const c=(row:number)=>midpoint(m.vertex(t,"strap",row*33,1+k),m.vertex(t,"strap",row*33+16,1+k));
      point(midpoint(c(3),c(4)),p.point(k?"shoe":"rotor.pin"));
    }
  }
});

test("constant-length inclined cable matches every discrete cross-section",()=>{
  const s=hardware({...clock,units:"mm",parts:{},links:{flex:{
    kind:"cable",from:[1,1,1],to:t=>[.5+45*t,72,-36],radius:1.4,length:139,segments:12,
  }}});
  for(const t of [0,.25,.75,1,1.3,2]){
    const p=Array.from({length:33},(_,i)=>midpoint(s.vertex(t,"flex",13*i),s.vertex(t,"flex",13*i+6)));
    point(p[0],[1,1,1]);point(p[32],[.5+45*t,72,-36]);
    near(p.slice(1).reduce((r,x,i)=>r+distance(p[i],x),0),139,1e-7);
    near(s.audit(t).error,0);
  }
  near(s.audit(3).error,(Math.hypot(134.5,71,-37)-139)/1000);
  assert.match(s.audit(3).detail,/taut/);
});

test("coil radius and wire width survive compression, bind is diagnosed",()=>{
  const h=hardware({...clock,units:"mm",parts:{},links:{
    spring:{kind:"spring",radius:1,coil:6,turns:5,segments:12,from:[2,4,3],to:t=>[2,4,33-10*t]},
  }});
  for(const t of [.01,1,2,2.5]){
    for(const j of [0,4,12,31,68,80]){
      const a=h.vertex(t,"spring",13*j),b=h.vertex(t,"spring",13*j+6);
      const [x,y,z]=midpoint(a,b);
      near(Math.hypot(x-2,y-4),6);near(z,3+(30-10*t)*j/80);
      near(distance(a,b),2);
    }
  }
  near(h.audit(2.5).error,.005);
});

test("piston overlap, motion limits and mismatched mates give SI errors",()=>{
  const m=hardware({...clock,units:"mm",parts:{},links:{
    ram:{kind:"piston",from:[0,0,0],to:t=>[100+50*Math.sin(Math.PI*t),0,0],radius:6,barrel:60},
  }});
  near(m.audit(0).error,0);near(m.audit(.5).error,.02);near(m.audit(1.5).error,.02);
  const body=hardware({...clock,units:"mm",parts:{head:{ball:4,at:[8,0,0]}},
    mates:{seat:{a:"head",b:[10,0,0]}}});
  near(body.audit(0).error,.002);
  const g=body.pose(0).guard("head",[20,0,0],2);
  point(g.a,[.008,0,0]);point(g.b!,[.02,0,0]);near(g.radius,.002);
});

test("drivekit lever trajectory and output can drive separate children directly",()=>{
  const drive=driveKit({levers:[{name:"button",point:[0,.16,0],size:[.1,.03,.12],travel:.04,response:"latch"}],
    fingers:[{name:"button",root:[0,.44,.07],pole:[-.25,0,.1],lengths:[.21,.18],pad:.012}],
    presses:[{lever:"button",at:.4}]});
  const rig=hardware({...clock,parts:{
    bezel:{at:t=>drive.lever("button",t).point,box:[.11,.01,.13]},
    needle:{angle:t=>drive.lever("button",t).output*Math.PI/2,sockets:{tip:[.2,0,0]},box:[.4,.012,.012]},
  }});
  point(rig.pose(0).point("needle.tip"),[.2,0,0]);
  point(rig.pose(.5).point("bezel"),[0,.12,0]);
  point(rig.pose(1).point("bezel"),[0,.16,0]);
  point(rig.pose(1).point("needle.tip"),[0,.2,0]);
});

test("manufacturing features produce geometry, through-bores and recessed drives",()=>{
  const m=hardware({...clock,units:"mm",parts:{
    ring:{shaft:[20,7],bore:12,knurl:36,groove:{z:1,width:1,depth:1}},
    gear:{shaft:[45,5],teeth:24,bore:12},
    fastener:{bolt:[8,5]},
    flange:{turned:[[14,-2],[14,0],[10,1],[10,6]],bore:5},
    plate:{plate:{outline:[[0,0],[10,0],[8,5],[1,5]],depth:1},corner:.7,bevel:.2},
  }});
  const raw=m.surface(()=>{throw Error("unexpected binding")});
  const read=(name:string)=>raw.patches[m.locations(name)[0].patch].rest!.map(([x,y,z])=>[1000*x,1000*y,1000*z]);
  const radii=(name:string)=>read(name).map(([x,y])=>Math.hypot(x,y));
  for(const p of Object.values(raw.patches))assert.ok(p.rest!.flat().every(Number.isFinite));
  near(Math.min(...radii("ring")),12);near(Math.max(...radii("ring")),20);
  near(Math.min(...radii("flange")),5);
  near(Math.max(...radii("gear")),45+90/24);
  const pit=read("fastener").filter(([x,y])=>Math.hypot(x,y)<1);
  assert.ok(Math.max(...pit.map(p=>p[2]))<0);
  near(Math.max(...read("plate").map(([,y])=>y)),5);
});

test("static geometry reuses transforms and batches repeated radial details",()=>{
  const config:HardwareSpec={...clock,units:"mm",palette:{bronze:finish.turned({plane:"xy"})},parts:{
    spokes:{box:[16,4,3],repeat:boltCircle(12,14),radial:true,paint:"bronze"},
    plate:{box:[16,4,3],at:[30,0,0],paint:"bronze"},
  }};
  const a=hardware(config),b=hardware({...config,duration:30});
  assert.equal(a.bytes,b.bytes);
  assert.equal(a.locations("spokes").length,12);
  const part=a.surface(()=>{throw Error("unexpected binding")});
  assert.equal(Object.keys(part.patches).length,1);
  const shape=Object.values(part.patches)[0];
  assert.equal(shape.copies,13);assert.ok(!!shape.paintSetup);
  const side=a.vertex(0,"spokes",3,0);
  point(a.vertex(0,"spokes",3,3),[-side[1],side[0],side[2]]);
  const combined=a.surfaceOf({surface:(_,i)=>({buffer:"r",field:"p",grids:[{start:i,cells:[1,1]}]})},"spokes");
  assert.equal(combined.grids?.length,12);
});

test("GPU probes detect corrupted joint samples, missing data and unsupported shapes",()=>{
  const m=hardware({...clock,parts:{},links:{rod:{from:[0,0,0],to:[2,0,0],radius:.1,socket:false}}});
  const q=m.surface(()=>{throw Error("unexpected binding")});
  const [x,y]=Object.values(q.patches)[0].cells;
  const scene={id:"machine",row:(_:string,u:number,v:number)=>Math.round(v*y)*(x+1)+Math.round(u*x)};
  const rows=(_:string,field:string,indices:number[])=>indices.map(i=>m.vertex(.5,"rod",i));
  near(m.gpuAudit(.5,scene,{rows}).error,0);
  near(m.gpuAudit(.5,scene,{rows:(...a)=>{const v=rows(...a);v[0][0]+=.01;return v;}}).error,.01);
  assert.throws(()=>m.gpuAudit(.5,scene,{rows:()=>[]}),/incomplete/);
});

test("malformed assemblies fail with named, actionable errors",()=>{
  const bad=(part:HardwarePart)=>hardware({...clock,parts:{bearing:part}});
  assert.throws(()=>bad({box:[1,1,1],shaft:[2,1]}),/one shape/);
  assert.throws(()=>bad({axis:[0,0,0],ball:1}),/bearing/);
  assert.throws(()=>bad({children:{bearing:{ball:1}}}),/duplicate/);
  assert.throws(()=>bad({box:[1,1,.1],bevel:.2}),/bevel/);
  assert.throws(()=>bad({shaft:[3,1],bore:3}),/bore/);
  assert.throws(()=>bad({shaft:[3,1],teeth:28,knurl:38}),/teeth/);
  assert.throws(()=>bad({ball:1,paint:"unknown"}),/palette/);
  assert.throws(()=>hardware({...clock,parts:{},links:{a:{radius:.01,from:"missing",to:[1,0,0]}}}),/unknown/);
});

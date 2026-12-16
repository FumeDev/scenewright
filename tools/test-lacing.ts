// Node 22.15+   node --experimental-strip-types --test tools/test-lacing.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import type {LaceOptions,LaceCord} from "../lib/scenewright/lacing.ts";
const hooks=registerHooks({resolve(id,ctx,next){
  if(id.startsWith("scenewright/"))return {shortCircuit:true,url:new URL("../lib/scenewright/"+id.split("/")[1]+".ts",import.meta.url).href};
  return next(id,ctx);
}});
const {lacing,lacingPlayback}=await import("../lib/scenewright/lacing.ts");
hooks.deregister();
const near=(a:number,b:number,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+" vs "+b);
const d=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));
const span=(t:number)=>.46+.08*Math.sin(Math.PI*t);
const sag:LaceOptions={fps:24,duration:1,cords:{
  braid:{radius:.012,length:1.17,take:[.01,.65],
    route:(t,q)=>({via:[[-span(t),0,0],[0,-q,0],[span(t),0,0]]})}
}};
test("automatic slack take-up fits both moving grip positions and projected material lengths",()=>{
  const clip=lacing(sag);
  assert.ok(clip.measure("braid",.5).take<clip.measure("braid",0).take-.1);
  for(let i=0;i<=96;i++){
    const t=i/96;
    if(i%2===0){
      near(d(clip.point("braid",t,0),[-span(t),0,0]),0);
      near(d(clip.point("braid",t,1.17),[span(t),0,0]),0);
      near(clip.measure("braid",t).error,0);
    }
    assert.ok(clip.measure("braid",t).error<=clip.report.lengthError+1e-9);
  }
  assert.throws(()=>lacing({...sag,cords:{braid:{...sag.cords.braid,take:[.01,.04]}}}),/bracket/);
});
const loop:LaceCord={length:1.25,radius:.015,route:t=>({
  eyes:{base:{center:[.04*Math.sin(4*t),.45+t*.05,0],axis:[0,1,0],across:[1,0,0],inner:.15,wire:0}},
  via:[{bight:"gate",eye:"base",depth:.29+.04*Math.sin(t*4),half:.083-.03*Math.sin(t*Math.PI),back:.19}]
})};
const shuttle:LaceCord={length:.55,radius:.011,route:t=>({
  via:[{through:"blue:gate",run:.3}],feed:[0,.55+.09*Math.cos(2*Math.PI*t)]
})};
const coupled:LaceOptions={fps:24,duration:1,cords:{tip:shuttle,blue:loop},
 marks:{a:{cord:"tip",metres:.534,u:.17},b:{cord:"tip",metres:.534,u:.67}},
 holds:[{hand:"left",mark:"a",during:[0,.55]},{hand:"right",mark:"b",during:[.45,.85]}]};
test("material tip passes twice through a shrinking moving bight, transfers and slips free",()=>{
  const clip=lacing(coupled),hits=clip.events.filter(e=>e.tip==="end"&&e.cord==="tip");
  assert.equal(hits.length,2);near(hits[0].time,.25);near(hits[1].time,.75);
  assert.deepEqual(hits.map(h=>h.direction),[1,-1]);
  assert.equal(clip.passages("tip","blue:gate",.1).length,0);
  const mid=clip.passages("tip","blue:gate",.5);
  assert.equal(mid.length,1);near(mid[0].material,.46);
  assert.equal(clip.passages("tip","blue:gate",.9).length,0);
  const free=[.27,.27,.27];
  for(const t of [.45,.5,.55]){
    const g=clip.grip("a",t);
    near(d(clip.hand("left",t,free),g.a),0);
    near(d(clip.hand("right",t,free),g.b),0);
    near(d(g.center,clip.point("tip",t,.534)),0);
    assert.ok(g.width>.02&&g.width<=.02200001);
  }
  assert.deepEqual(clip.hand("left",.96,free),free);
  const replay=lacingPlayback(JSON.parse(JSON.stringify(clip.bake)));
  for(const t of [.0724,1,.412,.099])assert.deepEqual(replay.grip("a",t),clip.grip("a",t));
});
test("a transfer needs time and a reachable contact",()=>{
  const a={mark:"a",hand:"aide",during:[0,.35] as const};
  assert.throws(()=>lacing({...coupled,holds:[a,{...a,mark:"b",during:[.2,1]}]}),/cannot hold both/);
  assert.throws(()=>lacing({...coupled,holds:[{...a,root:()=>[0,2,0],reach:.28}]}),/cannot reach/);
  assert.throws(()=>lacing({...coupled,cords:{tip:shuttle}}),/Missing or circular/);
  assert.throws(()=>lacing({...coupled,cords:{tip:shuttle,blue:{...loop,length:.06}}}),/needs .* more/);
});
test("detect cross-cord tunnelling with clear frame endpoints and a moving cuff collision",()=>{
  const horizontal:LaceCord={radius:.02,length:.6,route:()=>({via:[[-.3,0,0],[.3,0,0]]})};
  const vertical:LaceCord={...horizontal,route:t=>({via:[[0,-.3,t-.37],[0,.3,t-.37]]})};
  const fast:LaceOptions={duration:1,fps:1,substeps:1,cords:{horizontal,vertical}};
  const clip=lacing({...fast,strict:false});
  assert.ok(!clip.report.safe);assert.match(clip.report.detail,/horizontal.*vertical|vertical.*horizontal/);
  assert.throws(()=>lacing({...fast,cords:{horizontal},guards:t=>({rim:{a:[0,t-.34,0],radius:.025}})}),/rim/);
});
test("a single spinning interval shortens at the midpoint, despite exact endpoint lengths",()=>{
  const spin:LaceOptions={duration:1,fps:1,substeps:1,cords:{spin:{length:.7,radius:.015,
    route:t=>({via:[[0,0,0],[.7*Math.cos(t),0,.7*Math.sin(t)]]})}}};
  assert.throws(()=>lacing(spin),/strain/);
  const clip=lacing({...spin,strict:false});
  near(clip.measure("spin",.5).drawn,.7*Math.cos(.5));
  near(clip.report.lengthError,.7*(1-Math.cos(.5)));
  assert.ok(lacing({...spin,substeps:8}).report.safe);
});

test("shuttle transfers between two independently tilting loops then withdraws through both",()=>{
  function gate(sign:number):LaceCord{
    return {length:1.28,radius:.012,route:(t:number)=>{
      const a=.27*sign*Math.sin(Math.PI*t),c=Math.cos(a),s=Math.sin(a);
      return {eyes:{base:{center:[sign*(.19+.025*s),.1+.03*s,.028*c],axis:[0,c,s],across:[.18*sign,0,-1],inner:.16,wire:0}},
        via:[{bight:"loop",eye:"base",half:.078+.01*s,depth:.29,back:.19}]};
    }};
  }
  const clip=lacing({duration:3,fps:24,substeps:4,
    marks:{nose:{cord:"needle",metres:.99,u:.25},opposite:{cord:"needle",metres:.99,u:.75}},
    holds:[{mark:"nose",hand:"first",during:[0,1.4]},{mark:"opposite",hand:"second",during:[1.35,2.15]}],
    cords:{
      lilac:gate(-1),mint:gate(1),
      needle:{length:1,radius:.009,bend:.034,route:t=>({
        via:[{through:"lilac:loop",run:.085},{through:"mint:loop",run:.085}],
        feed:[0,1.1-.325*(1-Math.cos(2*Math.PI*t/3))]
      })}
    }});
  assert.deepEqual(clip.events.map(hit=>[hit.through,hit.direction]),[
    ["lilac:loop",1],["mint:loop",1],["mint:loop",-1],["lilac:loop",-1]]);
  for(const event of clip.events){
    assert.ok(event.cord==="needle"&&event.tip==="end"&&event.clearance>.05);
    const e=clip.window(event.through,event.time),q=clip.point("needle",event.time,1);
    near(e.axis.reduce((s,x,k)=>s+x*(q[k]-e.center[k]),0),0);
  }
  for(const loop of ["mint:loop","lilac:loop"]){
    assert.equal(clip.passages("needle",loop,.01).length,0);
    assert.equal(clip.passages("needle",loop,1.38).length,1);
    assert.equal(clip.passages("needle",loop,2.99).length,0);
  }
  for(const t of [1.35,1.371,1.4]){
    const a=clip.hand("first",t,[0,0,0]),b=clip.hand("second",t,[0,0,0]);
    near(d(a,b),clip.grip("nose",t).width);
  }
  assert.ok(clip.report.strain<.006&&clip.report.radial<.006&&clip.report.lengthError<.0001);
});

test("a tangent touch at a sampled pose is not reported as a transfer",()=>{
  for(const depth of [(t:number)=>.2*(t-.5)**2,(t:number)=>.12*(1-t)]){
    const clip=lacing({duration:1,fps:24,cords:{
      blue:loop,
      tip:{length:.7,radius:.014,route:t=>({via:[{through:"blue:gate",run:.23}],feed:[0,.7+depth(t)]})}
    }});
    assert.ok(!clip.events.some(e=>e.cord==="tip"));
    assert.equal(clip.report.intervals,48);
    assert.ok(clip.report.boundsOnly<=48);
  }
});

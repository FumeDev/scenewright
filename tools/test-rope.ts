// node --experimental-strip-types --test tools/test-rope.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {ropePath,ropeTube,takeUp,throughEye,eyeDistance,ropeDistance,ropeClearance} from "../lib/scenewright/rope.ts";
import {lengthError} from "../lib/scenewright/strand.ts";
const near=(a:number,b:number,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,a+" vs "+b);
const dist=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));
const zero=[0,0,0],z=[0,0,1];
test("closed-form tangent lengths and directions, both wraps",()=>{
  for(const turn of ["cw","ccw"] as const){
    const route=ropePath({radius:.01,through:[[-1,0,0],{at:zero,turn,radius:.19},[1,0,0]]});
    near(route.length,2*Math.sqrt(.96)+.4*Math.asin(.2));
    const pose=route.grip(3,1.2,1);
    near(dist(pose.at(1.2),[0,turn==="cw"?.2:-.2,0]),0);
    near(dist(pose.tangent(1.2),[1,0,0]),0);
    for(const m of pose.contacts[1]){
      near(Math.hypot(...pose.at(m)),.2);
      near(dist(pose.tangent(m-.000001),pose.tangent(m+.000001)),0,.000006);
    }
  }
});
test("opposite pulleys with moving centres preserve unit speed and chord budget",()=>{
  for(let i=0;i<=60;i++){
    const h=.08*Math.sin(i/10);
    const wheels=[{at:[-.2,h,0],radius:.07,turn:"cw" as const},{at:[.2,-h,0],radius:.05,turn:"ccw" as const}];
    const route=ropePath({radius:.01,gap:.0003,through:[[-.6,-.14,0],...wheels,[.6,.14,0]]});
    const pose=route.fit(1.8,.08),points=pose.points(256);
    assert.ok(lengthError(points,1.8).error<.0004);
    const clearance=ropeClearance(pose,256,wheels.map(({at,radius})=>({a:at,radius})));
    assert.ok(clearance.clearance>=.0003-pose.chordBound(256),clearance.detail);
    for(let j=0;j<256;j++){
      const m=1.8*(j+.5)/256;
      near(dist(pose.at(m-.000001),pose.at(m+.000001)),.000002,1e-12);
      const mid=points[j].map((x,k)=>(x+points[j+1][k])/2);
      assert.ok(dist(mid,pose.at(m))<=pose.chordBound(256)+1e-12);
    }
  }
});
test("3D threading, moving eye, orthogonal entry/exit bends, material passes once",()=>{
  const tipZ=[];
  for(let frame=0;frame<=48;frame++){
    const t=frame/48,c=[.14*t,.02*t,0],x=c[0],y=c[1];
    const route=ropePath({radius:.008,bend:.06,through:[
      [x-.4,y,-.2],...throughEye(c,z,.2,.019,.025),[x,y+.3,.2]]});
    const middle=.4-.06+.06*Math.PI/2+.14;
    near(route.marks[2][0],middle);
    const pose=route.clip(.65,.65-route.marks[2][0]-.3*(t-.5));
    tipZ.push(pose.at(.65)[2]);
    const check=ropeDistance(pose,eyeDistance(c,z,.019,.014),.00002);
    assert.ok(check.lower>pose.chordBound(96),check.detail);
    if(frame>=24){
      near(check.lower,.011,.000021);
      near(check.upper,.011,.000021);
      near(dist(pose.at(.65-.3*(t-.5)),c),0);
    }
    near(lengthError(pose.points(240),.65).error,0,.00004);
  }
  assert.ok(tipZ[0]<0&&tipZ[48]>0);near(tipZ[24],0);
  assert.ok(tipZ.every((z,i)=>!i||z>tipZ[i-1]));
});
test("obstacle between samples and crossing self versus spatial overpass",()=>{
  const pose=ropePath({radius:.01,through:[[-1,0,0],[1,0,0]]}).fit(2);
  const check=ropeDistance(pose,eyeDistance([.111,0,0],z,.05,.01),1e-5);
  near(check.lower,-.02,1e-5);near(check.upper,-.02,1e-5);
  assert.ok(check.upper-check.lower<=1e-5);
  near(ropeClearance(pose,4,[{a:[.4,-1,0],b:[.4,1,0],radius:.01}]).error,.02);
  for(const height of [0,.1]){
    const route=ropePath({radius:.02,through:[[-.4,-.4,0],[.4,.4,0],[-.4,.4,height],[.4,-.4,height]]});
    near(ropeClearance(route.fit(route.length),140).error,height?0:.04);
  }
});
test("take up slack between two grips on either bracket orientation",()=>{
  for(const sign of [-1,1]){
    const route=(h:number)=>ropePath({radius:.012,through:[zero,[.5,h,0],[1,0,0]]});
    const q=route(takeUp(1.12,sign===1?[0,.7]:[-.7,0],route)).fit(1.12);
    near(dist(q.at(1.12),[1,0,0]),0);
    assert.throws(()=>takeUp(.9,[0,.4],route),/bracketed/);
  }
});
test("seam transport through vertical and re-evaluation in reverse order",()=>{
  const pose=(t:number)=>ropePath({radius:.01,through:[zero,[Math.cos(t),Math.sin(t),0]]}).fit(1);
  const options={fps:24,duration:3,segments:20,pose};
  const {data}=ropeTube(options);
  for(let i=71;i>=0;i--)for(let j=0;j<=20;j++){
    const row=data[i*21+j];
    near(dist(row.p,pose(i/24).at(j/20)),0);
    near(dist(row.x,[0,0,.01]),0);
    near(Math.hypot(...row.y),.01);
  }
  assert.throws(()=>ropeTube({...options,maxStep:.01}),/frame 1.*moved/);
  assert.throws(()=>ropeTube({...options,pose:t=>({...pose(t),length:1+t})}),/frame 1.*length/);
});
test("unreachable and ambiguous paths identify the failing guide",()=>{
  const path=(...through:any[])=>ropePath({radius:.01,through});
  assert.throws(()=>path(zero,z).fit(.5),/Need 1 m/);
  assert.throws(()=>path(zero,z,zero),/reverses/);
  assert.throws(()=>path(zero,z,[.001,0,1]),/overlap/);
  assert.throws(()=>path(zero,{at:[.1,0,0],turn:"cw",radius:.2},z),/no tangent/);
  assert.throws(()=>path(zero,{at:[.8,0,0],turn:"cw",radius:.2},z),/share a pulley plane/);
  assert.throws(()=>path(...throughEye(zero,z,.1,.009)),/too narrow/);
  assert.throws(()=>path([1,0,-.1],...throughEye(zero,z,.1,.03,.09)),/enters the eye/);
});

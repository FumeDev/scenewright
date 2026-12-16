// node --experimental-strip-types --test tools/test-retarget.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {rig,actorPose,actorDimensions,retarget,type RigNode,type RigAsset,type RigAnimation,type SolvedActor} from "../lib/scenewright/retarget.ts";

type V=RigNode["translation"];
type Q=RigNode["rotation"];
const q=Math.SQRT1_2,identity:Q=[0,0,0,1];
function node(name:string,parent=-1,translation:V=[0,0,0],rotation:Q=identity,scale:V=[1,1,1]):RigNode{
  return {name,parent,translation,rotation,scale,children:[]};
}
function asset(nodes:RigNode[],animations:RigAnimation[]=[]):RigAsset{
  nodes.forEach((n,i)=>{if(n.parent>=0)nodes[n.parent].children.push(i);});
  return {nodes,skins:[],animations};
}
function near(a:number[],b:number[],eps=1e-8){
  assert.ok(a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<=eps),a+" != "+b);
}
const translation=(x=0,y=0,z=0)=>[1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1];

test("hierarchy in arbitrary order, unskinned ancestor, mesh-local versus global palette",()=>{
  const a=asset([node("Tip",3,[1,0,0]),node("Scene",-1,[5,6,7],[0,0,q,q],[2,3,4]),node("Mesh",1,[2,0,0]),node("Bone",1,[3,0,0])]);
  a.skins=[{name:"s",joints:[3,0],inverseBindMatrices:[translation(-1),translation(-2)]}];
  const r=rig(a);
  near(r.rest.position(0),[5,14,7]);
  for(const m of r.rest.palette(0))near(m,r.rest.world[2]);
  for(const m of r.rest.palette(0,"Mesh"))near(m,translation());
  const p=r.pose(0,{controls:{Bone:[0,0,90]}});
  near(p.position("Tip"),[2,12,7]);
  near(p.palette(0,2)[1],[0,1,0,0,-1,0,0,0,0,0,1,0,1,-1,0,1]);
  near(r.rest.position(0),[5,14,7]);
  assert.throws(()=>p.palette(9),/Unknown skin/);
});
test("clip sampling respects independent channels, delayed keys, exact STEP, negative wrap, shortest SLERP and blend",()=>{
  const a=asset([node("a"),node("b",0,[1,0,0])],[{name:"slow",duration:3,channels:[
    {node:0,path:"rotation",times:[1,3],interpolation:"LINEAR",values:[identity,[0,0,-q,-q]]},
    {node:0,path:"translation",times:[.25,2,3],interpolation:"STEP",values:[[0,1,0],[0,2,0],[0,3,0]]},
    {node:0,path:"scale",times:[1,2],interpolation:"LINEAR",values:[[1,1,1],[2,2,2]]}
  ]}]);
  const r=rig(a);
  near(r.pose(0,{clip:null}).position("b"),[1,0,0]);
  near(r.pose(-10).position(1),[1,1,0]);
  near(r.pose(1.999).position(0),[0,1,0]);
  near(r.pose(2,{clip:"slow"}).position(1),[2*q,2+2*q,0]);
  near(r.pose(-1,{loop:true}).position(1),[2*q,2+2*q,0]);
  near(r.pose(4).position(1),[0,5,0]);
  near(r.blend(r.pose(0),r.pose(3),.5).position(1),[1.5*q,2+1.5*q,0]);
  assert.throws(()=>r.pose(0,{clip:"missing"}),/Unknown clip/);
});
test("Hermite uses dt-scaled outgoing/incoming tangents and normalizes quaternion result",()=>{
  const o=[0,0,0,0],a=asset([node("a")],[{name:"curve",duration:2,channels:[
    {node:0,path:"rotation",times:[0,2],interpolation:"CUBICSPLINE",values:[o,identity,o,o,[0,0,1,0],o]},
    {node:0,path:"translation",times:[0,2],interpolation:"CUBICSPLINE",values:[[0,0,0],[2,0,0],[2,0,0],[-4,0,0],[6,0,0],[0,0,0]]}
  ]}]);
  const r=rig(a);
  near(r.pose(1).position(0),[5.5,0,0]);
  near(r.pose(1).rotation[0],[0,0,q,q]);
  near(r.pose(99).position(0),[6,0,0]);
});
test("rest-relative motion crosses differing axes, rest bone rolls, helper joints, centimetre ancestry",()=>{
  const src=rig(asset([node("Armature"),node("mixamorig:Hips",0,[0,1,0]),node("mixamorig:Head",1,[0,1,0]),
    node("mixamorig:LeftArm",1,[.2,.5,0]),node("mixamorig:RightArm",1,[-.2,.5,0]),node("mixamorig:LeftForeArm",3,[.3,0,0]),node("mixamorig:LeftHand",5,[.3,0,0])]));
  const dst=rig(asset([node("container",-1,[3,0,0],[0,1,0,0],[.01,.01,.01]),node("pelvis",0,[0,200,0]),
    node("head",1,[0,200,0]),node("upperarm_l",1,[40,100,0],[q,0,0,q]),node("upperarm_r",1,[-40,100,0]),
    node("helper",3,[20,0,0]),node("lowerarm_l",5,[40,0,0]),node("hand_l",6,[60,0,0])]));
  const move=retarget(src,dst);
  assert.equal(move.matches.size,6);near([move.scale],[2]);
  const rest=move(src.rest);
  rest.world.forEach((m,i)=>near(m,dst.rest.world[i]));
  const p=src.change(src.rest,{Armature:{translation:[1,2,3]},leftUpperArm:[0,0,90],leftLowerArm:[0,0,-90]});
  const out=move(p);
  near(out.position("hips"),[1,6,-6]);
  near(out.position("leftLowerArm"),[.6,7.6,-6]);
  near(out.position("leftHand"),[0,7.6,-6]);
  near(retarget(src,dst,{root:false})(p).position("hips"),[3,2,0]);
  near(move(p,{leftUpperArm:[0,0,180]}).position("leftLowerArm"),[.6,6.4,-6]);
});
test("manual mapping, A-pose vs T-pose, remapped aliases and finger override",()=>{
  const human=(y:number)=>rig(asset([node("base"),node("J_Bip_L_UpperArm",0,[1,0,0]),node("forearm.L",1,[1,y,0]),node("hand.L",2,[1,y,0]),
    node("mixamorig:LeftHandIndex1",3),node("index_02_l",4,[1,0,0])]),{bones:{hips:"base"}});
  const src=human(0),dst=human(-1);
  const move=retarget(src,dst,{map:{"hand.L":"hand.L"},matchDirections:true});
  near(move(src.rest).position("leftHand"),[1+2*Math.SQRT2,0,0]);
  near(dst.pose(0,{controls:{leftIndex1:[0,0,90]}}).position("leftIndex2"),[3,-1,0]);
  const a=rig(asset([node("first")])),b=rig(asset([node("second")]));
  assert.throws(()=>retarget(a,b),/No matching/);
  near(retarget(a,b,{map:{second:"first"}})(a.change(a.rest,{first:{translation:[4,5,6]}})).position(0),[4,5,6]);
});
test("solved actor world pelvis, limb aims, hand frame, curled distal links, post controls",()=>{
  const r=rig(asset([node("carrier",-1,[12,0,0],identity,[.01,.01,.01]),node("hips",0,[0,100,0]),
    node("LeftArm",1,[20,50,0]),node("RightArm",1,[-20,50,0]),node("LeftForeArm",2,[30,0,0]),node("LeftHand",4,[30,0,0]),
    node("LeftHandIndex1",5,[10,0,2]),node("LeftHandMiddle1",5,[10,0,0]),node("LeftHandPinky1",5,[10,0,-2]),
    node("LeftHandIndex2",6,[4,0,0]),node("LeftHandIndex3",9,[3,0,0]),node("tip",10,[2,0,0])]));
  const a:SolvedActor={joints:{hips:[1,2,3],leftShoulder:[.2,1.5,0],leftElbow:[.2,1.2,0],leftWrist:[.2,1.2,.3],
    leftIndex0:[.22,1.2,.4],leftMiddle0:[.2,1.2,.4],leftLittle0:[.18,1.2,.4],leftIndex1:[.22,1.2,.44],
    leftIndex2:[.22,1.17,.44],leftIndexTip:[.22,1.17,.42]}};
  const p=actorPose(r,a,{offset:[1,0,-1]});
  near(p.position("hips"),[2,2,2]);
  near(p.position("leftHand"),[2.2,2.2,2.3]);
  near(p.position("leftIndex1"),[2.22,2.2,2.4]);
  near(p.position("tip"),[2.22,2.17,2.42]);
  near(actorPose(r,a,{lockHips:true}).position("hips"),[12,1,0]);
  near(actorPose(r,a,{controls:{leftUpperArm:{translation:[1,0,0]}}}).position("leftHand"),[1.21,2.2,3.3]);
});
test("reject cyclic rigs, duplicate name lookups, and unsorted times",()=>{
  assert.throws(()=>rig(asset([node("x",1),node("y",0)])),/cycle/);
  const r=rig(asset([node("hand"),node("hand")]));
  assert.throws(()=>r.index("hand"),/ambiguous/);
  assert.throws(()=>rig(asset([node("x")],[{name:"bad",duration:1,channels:[
    {node:0,path:"scale",times:[1,1],values:[[1,1,1],[1,1,1]],interpolation:"LINEAR"}
  ]}])),/Invalid channel/);
});
test("measured actor dimensions and optional two-link IK on offset sockets, including unreachable goals",()=>{
  const nodes=[node("pelvis",-1,[0,1,0])];
  for(const s of ["Left","Right"]){
    const k=s==="Left"?1:-1;
    nodes.push(node(s+"Arm",0,[.2*k,.458,0]),node(s+"ForeArm",nodes.length,[.3*k,0,0]),node(s+"Hand",nodes.length+1,[.2*k,0,0]));
    nodes.push(node(s+"UpLeg",0,[.1*k,-.05,0]),node(s+"Leg",nodes.length,[0,-.4,0]),node(s+"Foot",nodes.length+1,[0,-.4,0]));
  }
  const r=rig(asset(nodes)),d=actorDimensions(r);
  near(d.arm,[.3,.2]);near(d.leg,[.4,.4]);near([d.height,d.hips,d.shoulders],[1.74,.2,.4]);
  const j:SolvedActor["joints"]={hips:[0,1,0],leftShoulder:[.3,1.5,0],leftElbow:[.4,1.3,0],leftWrist:[.2,1.2,.2],
    leftHip:[.1,1,0],leftKnee:[.1,.6,.2],leftAnkle:[.1,.3,0]};
  const p=actorPose(r,{joints:j},{anchor:"legs",reach:true});
  near(p.position("hips"),[0,1.05,0]);
  near(p.position("leftHand"),j.leftWrist);near(p.position("leftFoot"),j.leftAnkle);
  const length=(a:V,b:V)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  near([length(p.position("leftLowerArm"),p.position("leftHand"))],[.2]);
  j.leftWrist=[2,1.508,0];
  near(actorPose(r,{joints:j},{anchor:"legs",reach:true}).position("leftHand"),[.7,1.508,0]);
});
test("explicit semantic overrides win over raw names and looping preserves exact fractional step keys",()=>{
  const a=asset([node("hips"),node("pelvis",-1,[0,1,0])],[{name:"fraction",duration:1,channels:[
    {node:0,path:"translation",times:[0,.2,1],values:[[0,0,0],[1,0,0],[2,0,0]],interpolation:"STEP"}
  ]}]);
  const r=rig(a,{bones:{hips:1}});
  near(r.rest.position("hips"),[0,1,0]);
  near(r.pose(.2,{loop:true}).position(0),[1,0,0]);
});

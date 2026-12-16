/** Couple a real hand to a garment carried by the same actor. */
import type {Performance} from "scenewright/actor";
import {puppet} from "scenewright/puppet";
import {reach} from "scenewright/contact";
import {pinch} from "scenewright/grasp";
import {quaternion,slerp,transformPoint,type Quaternion,type Rotation,type Vec3 as V} from "scenewright/character";
import {wardrobe,type WardrobeOptions} from "scenewright/wardrobe";
import type {ClothPickup} from "scenewright/pickup";
import {gpuAt,type MotionRule} from "scenewright/rehearse";
import {model,type AssetOptions} from "scenewright/assets";
import {actorPose,type RigPose,type Rig,type RigAsset,type BoneControls} from "scenewright/retarget";
import type {surfaces} from "scenewright/surfaces";

type Pose=ReturnType<Performance["pose"]>;
type Plan=Parameters<NonNullable<ClothPickup["actual"]>>[1];
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,k:number):V=>[a[0]*k,a[1]*k,a[2]*k];
const mix=(a:V,b:V,u:number)=>add(a,mul(sub(b,a),u));
const norm=(a:V)=>Math.hypot(...a);
const rotate=(q:Quaternion,a:V)=>transformPoint({rotation:q,position:[0,0,0]},a);
const inverse=([x,y,z,w]:Quaternion):Quaternion=>[-x,-y,-z,w];
const product=([a,b,c,d]:Quaternion,[x,y,z,w]:Quaternion):Quaternion=>
  [d*x+a*w+b*z-c*y,d*y+b*w+c*x-a*z,d*z+c*w+a*y-b*x,d*w-a*x-b*y-c*z];
const ease=(x:number)=>{const v=Math.max(0,Math.min(1,x));return v**3*(10+v*(6*v-15));};

// Match the thumb/index axis to the fan of triangles at the capture.
// A mean face normal overweights skinny sectors. Minimize the largest
// absolute projection onto rays in each sector instead. Work in hand
// coordinates so tilt has no roll and follows a turning performer.
function settleGrip(center:number,faces:number[][],points:V[],orientation:Quaternion){
  const rays:V[]=[],q=inverse(orientation);
  for(const face of faces){
    const [a,b]=face.filter(i=>i!==center).map(i=>rotate(q,sub(points[i],points[center])));
    for(let i=0;i<=10;i++){
      const d=mix(a,b,i/10),r=norm(d);
      if(r>1e-9)rays.push(mul(d,1/r));
    }
  }
  function score(x:number,z:number){
    const dist=x*x+z*z;
    if(dist>.75)return Infinity;
    let max=0;
    for(const d of rays)max=Math.max(max,Math.abs(x*d[0]+d[1]+z*d[2]));
    return max/Math.sqrt(1+dist)+.12*dist;
  }
  let x=0,z=0,best=score(0,0);
  for(let h=.32;h>.001;h*=.5){
    const u=x,v=z;
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const s=u+i*h,t=v+j*h,cost=score(s,t);
      if(cost<best){best=cost;x=s;z=t;}
    }
  }
  return quaternion([z,0,-x,1+Math.sqrt(1+x*x+z*z)]);
}

export interface GarmentReach extends Pick<ClothPickup,"uv"|"start"|"during"|"end"|"move"|"rotate"|"close"|"open"|"radius"|"inward"|"tolerance"> {
  hand:"left"|"right";
  /** Express move, rotate and approach bows relative to the moving body.
   * Default hips on a skirt and chest on a cape. Metres, +Z forward. */
  frame?:"hips"|"chest"|"world";
  /** Approach and departure offsets at mid travel. */
  arc?:V;
  exitArc?:V;
  /** Lead the open fingers in along the material edge. Metres. */
  lead?:number;
  /** Adapt the hand tilt to the loaded fold. Default true. */
  align?:boolean;
  /** Which side faces the palm. Flip to approach from the opposite face. */
  flip?:boolean;
  /** Optional elbow pole in world metres. */
  pole?:(t:number,base:Pose)=>V;
  /** Match the hands drawn by figure(). Default segmented suit fingers. */
  tips?:"suit"|"skin";
  /** Separation of the closed pads, metres. Default 1.4 mm at standard height. */
  gap?:number;
}

/** Return a replacement performance plus the solved garment. Only one
 * arm changes. The trunk, shoulder, feet, face and other arm are copied
 * from base, including the effects of any earlier pelvis adjustment. */
export function wearAndReach(base:Performance,options:Omit<WardrobeOptions,"pickup">,action:GarmentReach){
  const {hand,uv,start,during,end,frame=options.kind==="cape"?"chest":"hips",tips="suit",
    flip=false,arc=[0,0,0],exitArc=arc,pole}=action;
  const lead=action.lead??(uv[1]===1?.034*base.dims.k:0);
  if(!(Number.isFinite(lead)&&lead>=0))throw Error("Expected a finite nonnegative edge lead");
  const [take,release]=during,close=action.close??(take-start)*.25,open=action.open??(end-release)*.25;
  if(!["left","right"].includes(hand)||!["suit","skin"].includes(tips)||!["hips","chest","world"].includes(frame))
    throw Error("Choose a left or right hand, suit or skin tips and hips, chest or world frame");
  if(end>options.duration||!(uv[1]>0))throw Error("Finish within the shot and grip a free vertex below the mount");
  const {k,arm:[a,b]}=base.dims,rig=base.hands[hand],effector=`${hand}Hand` as const;
  const grip=pinch(hand,{scale:k,tips,gap:action.gap??.0014*k});
  const radius=(degrees:number)=>Math.sqrt(a*a+b*b+2*a*b*Math.cos(degrees*Math.PI/180));
  const inner=radius(154),outer=radius(1);
  const origin=(pose:Pose)=>frame==="world"?{position:[0,0,0] as V,rotation:quaternion()}:pose.frames[frame];
  if(!(take>=0&&take<release&&release<=options.duration))throw Error("Place pickup and release inside the shot");
  const reference=origin(base.pose(take)),inv=inverse(reference.rotation);
  const from=(t:number)=>transformPoint(base.pose(t).frames[effector],grip.anchor);
  const turn=(progress:number)=>{
    const q=origin(base.pose(take+progress*(release-take))).rotation;
    return product(product(q,quaternion(action.rotate?.(progress))),inv);
  };
  let plan:Plan|undefined,savedTime=NaN,saved:Pose;
  const tilts:Quaternion[]=[];
  function goal(t:number,source:Pose,p:Plan) {
    const step=p.grip(t),carrier=origin(source);
    const before=t<=take,after=t>release;
    const u=before?(t-start)/(take-close-start):after?(end-t)/(end-release-open):1;
    const weight=ease(u),blend=ease(u*1.4);
    const turnTime=Math.max(take,Math.min(t,release));
    let orientation=quaternion(p.turn(turnTime));
    if(flip)orientation=product(orientation,[0,0,1,0]);
    if(before||after){
      const past=before?reference:origin(base.pose(release));
      orientation=product(product(carrier.rotation,inverse(past.rotation)),orientation);
    }
    const q=slerp(source.frames[effector].rotation,orientation,blend);
    const rest=transformPoint(source.frames[effector],grip.anchor);
    let target=step.at;
    if(!before){
      // The plan describes a displacement from the unassisted grasp.
      // Carry its origin and displacement in the selected moving frame.
      const carried=after?p.released:step.at;
      const local=add(rotate(inv,sub(p.meet,reference.position)),sub(carried,p.meet));
      target=mix(rest,transformPoint(carrier,local),weight);
    }
    target=add(target,mul(rotate(carrier.rotation,after?exitArc:arc),4*weight*(1-weight)));
    const goalPole=pole?.(t,source)??transformPoint(source.frames.chest,[(hand==="left"?1:-1)*.49*k,-.4*k,(options.kind==="cape"?.075:-.39)*k]);
    const lift=lead*ease(u/.62)*(1-ease((u-.62)/.38));
    if(lift)target=sub(target,rotate(orientation,[0,0,lift]));
    // Preserve the achieved contact under all corrections. If reach
    // would change, back off toward the original loaded orientation.
    let adjusted=q;
    if(tilts.length&&t>=take-close&&t<=release+open){
      const f=Math.min(tilts.length-1,Math.max(0,(t-take)*options.fps)),i=Math.floor(f);
      const tilt=slerp(tilts[i],tilts[Math.min(i+1,tilts.length-1)],f-i);
      const angular=ease(Math.min(1+(t-take)/close,1+(release-t)/open));
      const turn=product(q,tilt),delta=sub(target,source.joints[hand+"Shoulder"]);
      const reachable=(r:Quaternion)=>{const d=norm(sub(delta,rotate(r,grip.anchor)));return d>=inner&&d<=outer;};
      if(reachable(q))for(let w=angular;w>1e-4;w*=.75){
        const trial=slerp(q,turn,w);
        if(reachable(trial)){adjusted=trial;break;}
      }
    }
    return {target,q:adjusted,step,blend,pole:mix(source.joints[hand+"Elbow"],goalPole,blend)};
  }
  function pose(t:number):Pose{
    if(!plan||t<=start||t>=end)return base.pose(t);
    if(t===savedTime)return saved;
    const original=base.pose(t),{target,q,step,blend,pole}=goal(t,original,plan);
    const shoulder=original.joints[hand+"Shoulder"],offset=rotate(q,grip.anchor);
    const aim=sub(sub(target,offset),shoulder),d=norm(aim);
    const length=Math.min(outer,Math.max(inner,d));
    const wrist=add(shoulder,d>1e-10?mul(aim,length/d):[0,-length,0]);
    const {elbow,end:achieved}=reach({root:shoulder,target:wrist,pole,lengths:[a,b]});
    const frame={position:achieved,rotation:q},actual=add(achieved,offset);
    const error=norm(sub(actual,target)),angle=Math.acos(Math.max(-1,Math.min(1,(length*length-a*a-b*b)/(2*a*b))))*180/Math.PI;
    const gesture=grip.gesture(step.closed);
    if(blend<1){
      const start=rig.solve(original.hands[hand]).pose,finish=rig.solve(gesture).pose;
      gesture.rotate={};
      for(const digit of Object.keys(finish))if(digit!=="wrist")
        gesture.rotate[digit]=slerp(start[digit].rotation!,finish[digit].rotation!,blend);
    }
    const fingers={...gesture,turn:q,wrist:achieved},solved=rig.solve(fingers);
    const joints={...original.joints},delta=sub(add(elbow,achieved),add(joints[hand+"Elbow"],joints[hand+"Wrist"]));
    joints.mass=add(joints.mass,mul(delta,.0145));
    joints[hand+"Elbow"]=elbow;joints[hand+"Wrist"]=achieved;
    joints[hand+"Palm"]=transformPoint(frame,[0,.073*k,.014*k]);
    joints[effector+"X"]=rotate(q,[1,0,0]);joints[effector+"Y"]=rotate(q,[0,1,0]);joints[effector+"Z"]=rotate(q,[0,0,1]);
    for(const name of Object.keys(rig.marks))if(name!=="wrist")
      joints[hand+name[0].toUpperCase()+name.slice(1)]=solved.point(name);
    const contacts={...original.contacts,[effector]:{id:effector,actual,desired:target,error,angle,locked:true}};
    const locked=Object.values(contacts).filter(x=>x.locked);
    saved={...original,joints,contacts,frames:{...original.frames,[effector]:frame},hands:{...original.hands,[hand]:fingers},
      error:Math.max(...locked.map(x=>x.error)),detail:locked.map(x=>x.id+" "+(x.error*1000).toFixed(2)+" mm").join(", ")};
    savedTime=t;
    return saved;
  }
  const actor:Performance={...base,pose,rig:puppet(base.name,t=>pose(t).joints),
    check:t=>{if(t<=start||t>=end)return base.check(t);const p=pose(t);return {error:p.error,detail:p.detail};}};
  const actual=(t:number,p:Plan)=>{
    plan=p;
    return pose(t).contacts[effector].actual;
  };
  // Exclude this arm from both solves. Even a distant moving proxy
  // would alter the adaptive step schedule. Check actual arm triangles
  // explicitly against the garment, including before and after contact.
  const omitted=new Set(["sleeve","cuff","wrist","hand","palm"].map(s=>hand+" "+s));
  const garment=wardrobe(base,{...options,bodies:(t,guards,source)=>{
    const passive=guards.filter(g=>!omitted.has(g.name??""));
    return options.bodies?.(t,passive,source)??passive;
  },pickup:{uv,start,during,end,close,open,from,actual,move:action.move,rotate:turn,
    radius:action.radius,inward:action.inward,tolerance:action.tolerance}});
  const pickup=garment.pickup!;
  for(const {time} of garment.bake.reports)if(time<=take&&pickup.before(time)>1e-6)
    throw Error("Arm changes free garment at "+time+" s before capture. Move the resting arm clear or bow the approach outward");
  if(action.align!==false){
    const {cells:[x,y],wrap,frames,fps}=garment.bake,w=x+(wrap?0:1);
    const id=Math.round(uv[1]*y)*w+Math.round(uv[0]*x)%w;
    const faces=garment.sheet.triangles.filter(f=>f.includes(id));
    for(let f=Math.round(take*fps);f<=Math.round(release*fps);f++){
      const q=quaternion(pickup.turn(f/fps));
      tilts.push(settleGrip(id,faces,frames[f],flip?product(q,[0,0,1,0]):q));
    }
    savedTime=NaN;
  }
  const gripAt=(t:number)=>{
    const step=pickup.grip(t),c=pose(t).contacts[effector];
    if(step.phase==="rest")return {...step,at:from(t),target:from(t),miss:0};
    return {...step,at:c.actual,target:c.desired,miss:c.error};
  };
  const checks:Record<string,MotionRule>={...pickup.checks,
    reach:{during:[start,end],unit:"m",tolerance:action.tolerance??.001,sample:t=>gripAt(t).miss,
      hint:"Move the shoulder closer, pick a nearer vertex or shorten the lift."}};
  const prefix=base.name+(hand==="left"?"Left":"Right");
  /** Optional close-up meshes to use alongside figure(actor,{hide:["hands"]}).
   * Pass the returned pad to verify() for independent thumb/index checks. */
  function skinHands({cell=.0023*k,color="#bd7d5c",nails}:{cell?:number;color?:string;nails?:string}={}){
    if(tips!=="skin")throw Error('Choose tips:"skin" to plan for skinned fingers');
    const parts=[],spec={duration:options.duration,rate:options.fps,cell};
    const mesh=rig.skin(t=>pose(t).hands[hand],spec);
    const other=hand==="left"?"right":"left";
    parts.push(mesh.part(prefix+"Hand",{color,nails}));
    parts.push(actor.hands[other].skin(t=>pose(t).hands[other],spec)
      .part(base.name+(other==="left"?"LeftHand":"RightHand"),{color,nails}));
    return {parts,pad:mesh.pad};
  }
  /** Use a fitted suit by default, or pass fit:false for separate sleeves.
   * The optional pad selector is returned by handRig().skin(). */
  function verify(scene:ReturnType<typeof surfaces>,cloth:string,
    {fit=true,pad,tolerance=.0015}:{fit?:boolean;pad?:(digit:"thumb"|"index")=>(vertex:number)=>boolean;tolerance?:number}={}){
    if((tips==="skin")!==!!pad)throw Error("Match suit or skin tips to the rendered fingers, providing skin.pad for skin tips");
    const parts=pad?[prefix+"Hand"]:[prefix+"Wrist",prefix+"Palm",
      ...["Thumb","Index","Middle","Ring","Little"].flatMap(id=>[0,1,2].map(j=>prefix+id+j))];
    const handMeshes=parts.map(name=>scene.surface(name));
    const touch={buffer:scene.id,field:"p",grids:handMeshes.flatMap(m=>m.grids??[]),
      faces:handMeshes.flatMap(m=>m.faces??[])};
    const sheet=scene.surface(cloth);
    const rules:Record<string,MotionRule>={...checks,
      pads:scene.grip({cloth:[cloth,...uv],during,tolerance,pads:pad?
        [[prefix+"Hand",0,pad("thumb")],[prefix+"Hand",0,pad("index")]]:
        [[prefix+"Thumb2"],[prefix+"Index2"]]}),
      sleeve:{unit:"count",tolerance:0,sample:t=>scene.intersections(t,cloth,fit?base.name+"Suit":prefix+"Arm")},
      fingers:{unit:"count",tolerance:0,sample:t=>{
        const scan=gpuAt(t).intersections(sheet,touch);
        if(!scan.count)return scan;
        for(const name of parts){
          const hit=scene.intersections(t,cloth,name);
          if(hit.count)return {error:hit.count,detail:name+" "+hit.detail};
        }
        return scan;
      }}};
    return rules;
  }
  /** Draw a native-scale humanoid in source metres. Retarget the body,
   * fit its skin pads, and check the actual imported triangles. */
  function imported(dir:string,name:string,settings:ImportedGrip&Pick<AssetOptions,"maps"|"materials">={}){
    let pads:ReturnType<typeof importedPads>;
    const asset=model(dir,name,{maps:settings.maps,materials:settings.materials,origin:"source",pose:(t,r)=>{
      const driven=pose(t),p=actorPose(r,driven,{anchor:"legs",reach:true});
      const grip=gripAt(t);
      const amount=ease(Math.min((t-start)/(take-close-start),(end-t)/(end-release-open))*1.5);
      return pads.fit(p,grip.at,driven.joints[effector+"Y"],amount,grip.closed);
    }});
    pads=importedPads(asset.rig,hand,settings);
    const id=pads.patch(asset);
    function verify(scene:ReturnType<typeof surfaces>,cloth:string,tolerance=.0015){
      const rules:Record<string,MotionRule>={...checks,
        pads:scene.grip({during,cloth:[cloth,...uv],tolerance,pads:[[id,0,pads.pad("index")],[id,0,pads.pad("thumb")]]})};
      for(const key of Object.keys(asset.patches))rules["garment vs "+key]={unit:"count",tolerance:0,
        sample:t=>scene.intersections(t,cloth,key)};
      return rules;
    }
    return {...asset,verify,pad:pads.pad,handPatch:id};
  }
  return {actor,garment,grip:gripAt,checks,verify,skinHands,imported};
}

/** Parameters for locating and fitting a pinch on an imported humanoid.
 * Use a native-metre rig, in source coordinates. */
export interface ImportedGrip {
  /** Material containing both hands. Auto-detected by distal skin weights. */
  material?:string;
  /** Required influence of each terminal phalanx, default .51. */
  threshold?:number;
  /** Half the space between the pads in metres. Default .00085. */
  clearance?:number;
}
type Primitive={positions:V[];indices:number[];weights?:number[][];joints?:number[][];material?:number};
type Document=RigAsset&{meshes?:{primitives:Primitive[]}[];materials?:{name:string}[]};
function axisTurn(a:V,b:V){
  const unit=(v:V)=>mul(v,1/Math.max(1e-12,norm(v)));
  const [x,y,z]=unit(a),[u,v,w]=unit(b),r=1+x*u+y*v+z*w;
  return quaternion(r<1e-8?Math.abs(x)<.8?[0,z,-y,0]:[-z,0,x,0]:
    [y*w-z*v,z*u-x*w,x*v-y*u,r]);
}
function skinVertex(p:Primitive,i:number,palette:number[][]):V{
  const [x,y,z]=p.positions[i],out:V=[0,0,0],ws=p.weights![i],js=p.joints![i];
  const ids=ws.map((_,j)=>j).sort((a,b)=>ws[b]-ws[a]).slice(0,4);
  let total=0;
  for(const j of ids)if(ws[j]>0){
    total+=ws[j];const m=palette[js[j]];
    for(let k=0;k<3;k++)out[k]+=ws[j]*(m[k]*x+m[k+4]*y+m[k+8]*z+m[k+12]);
  }
  if(!total)throw Error("Missing weights on an imported hand vertex");
  return mul(out,1/total);
}

/** Locate distinct distal index/thumb triangles on a skinned asset by
 * actual weights. Use .patch(model) and .pad(digit) in surfaces().grip. */
export function importedPads(r:Rig,side:"left"|"right",{material,threshold=.51,clearance=.00085}:ImportedGrip={}){
  const doc=r.asset as Document;
  if(!(threshold>.5&&threshold<=1&&Number.isFinite(clearance)&&clearance>=0))
    throw Error("Use a pad weight threshold above .5 through 1 and a nonnegative clearance");
  const digits=["Index","Thumb"] as const;
  const chains=digits.map(id=>[1,2,3].map(k=>r.index(side+id+k)));
  for(const [a,b,c] of chains)if(doc.nodes[b].parent!==a||doc.nodes[c].parent!==b)
    throw Error("Expected three direct finger joints for each digit");
  const candidates:{p:Primitive;skin:number;regions:Set<number>[];count:number}[]=[];
  for(const node of doc.nodes){
    if(node.skin===undefined||node.mesh===undefined)continue;
    const skin=node.skin,joints=doc.skins[skin].joints;
    for(const p of doc.meshes?.[node.mesh]?.primitives??[]){
      if(!p.weights||!p.joints||material&&doc.materials?.[p.material!]?.name!==material)continue;
      const regions=chains.map(([, ,end])=>{
        const slot=joints.indexOf(end),region=new Set<number>();
        if(slot<0)return region;
        for(let i=0;i<p.positions.length;i++){
          const k=p.joints![i].indexOf(slot);
          if(k>=0&&p.weights![i][k]>=threshold)region.add(i);
        }
        return region;
      });
      const count=Math.min(...regions.map(region=>region.size));
      if(count>=3)candidates.push({p,skin,regions,count});
    }
  }
  if(!candidates.length)throw Error("No skinned primitive contains both fingertips. Check the skin material and finger joint names");
  const {p,skin,regions}=candidates.sort((a,b)=>b.count-a.count)[0];
  function patch(asset:ReturnType<typeof model>){
    const id=Object.keys(asset.patches).find(k=>asset.patches[k].rest===p.positions);
    if(!id)throw Error("Select a visible skin material from this model's own rig");
    return id;
  }
  const pad=(digit:"index"|"thumb")=>(i:number)=>regions[digit==="index"?0:1].has(i);
  const rest=r.rest.palette(skin);
  const tips=chains.map(([, ,end],i)=>{
    let length=0,tip=-1;
    for(const j of regions[i]){
      const d=norm(sub(skinVertex(p,j,rest),r.rest.position(end)));
      if(d>length){tip=j;length=d;}
    }
    return tip;
  });
  // Fit the two proximal links analytically while rotating the distal
  // segment to face the other pad. Compensate for blended skinning using
  // the actual weighted tip, never a rescaled or translated finger bone.
  function fit(source:RigPose,target:V,axis:V,amount=1,closed=1){
    if(!(amount>=0&&amount<=1&&closed>=0&&closed<=1&&
      axis.length===3&&target.length===3&&[...axis,...target].every(Number.isFinite)&&norm(axis)>1e-9))
      throw Error("Supply a finite grip point, pad direction and blend values in [0,1]");
    if(!amount)return source;
    axis=mul(axis,1/norm(axis));
    const corrections:V[]=[[0,0,0],[0,0,0]];
    const goals=chains.map((_,i)=>add(target,mul(axis,(i?-1:1)*(clearance+.014*(1-closed)))));
    const initial=source.palette(skin);
    let pose=source;
    for(let iteration=0;iteration<4;iteration++){
      const controls:BoneControls={};
      chains.forEach(([a,b,c],i)=>{
        const start=source.position(a),mid=source.position(b),end=source.position(c);
        const ray=sub(skinVertex(p,tips[i],initial),end);
        const turn=axisTurn(ray,mul(axis,i?1:-1));
        const aim=sub(add(goals[i],corrections[i]),rotate(turn,ray));
        const result=reach({root:start,target:aim,pole:mid,lengths:[norm(sub(start,mid)),norm(sub(mid,end))]});
        const rotations=[axisTurn(sub(mid,start),sub(result.elbow,start)),
          axisTurn(sub(end,mid),sub(result.end,result.elbow)),turn];
        let parent=source.rotation[doc.nodes[a].parent]??quaternion();
        for(const [k,joint] of [a,b,c].entries()){
          const world=product(rotations[k],source.rotation[joint]);
          const local=product(inverse(parent),world);
          controls[joint]=product(inverse(source.local[joint].rotation),local);
          parent=world;
        }
      });
      pose=r.change(source,controls);
      const palette=pose.palette(skin);
      let peak=0;
      for(const [i,tip] of tips.entries()){
        const error=sub(goals[i],skinVertex(p,tip,palette));
        corrections[i]=add(corrections[i],error);peak=Math.max(peak,norm(error));
      }
      if(peak<.00002)break;
    }
    return amount===1?pose:r.blend(source,pose,amount);
  }
  return {pad,patch,fit};
}

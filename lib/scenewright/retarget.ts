/** Sample glTF TRS curves in seconds, then pose a second skeleton or skin.
 * Matrices are column major. Rotations are XYZW or [pitch,yaw,roll] in degrees. */
type V=[number,number,number];
type Q=[number,number,number,number];
type Ref=number|string;
type Rotation=V|Q;
export interface RigTransform {translation:V;rotation:Q;scale:V}
export interface RigNode extends RigTransform {
  name:string; parent:number; children:number[]; mesh?:number; skin?:number;
}
export interface RigSkin {name:string;skeleton?:number;joints:number[];inverseBindMatrices:number[][]}
export interface RigAnimation {
  name:string;duration:number;
  channels:{node:number;path:keyof RigTransform;interpolation:"STEP"|"LINEAR"|"CUBICSPLINE";times:number[];values:number[][]}[];
}
export interface RigAsset {version?:number;roots?:number[];nodes:RigNode[];skins:RigSkin[];animations:RigAnimation[]}
/** Additional local rotation, parent-space offset, multiplicative local scale. */
export type BoneControls=Record<string,Rotation|{rotation?:Rotation;translation?:V;scale?:V}>;
export interface RigPose {
  local:RigTransform[];
  world:number[][];
  /** Accumulated rotations without inherited scale. */
  rotation:Q[];
  position(node:Ref):V;
  /** Joint matrices take bind vertices to world, or optionally mesh-node space. */
  palette(skin:number,meshNode?:Ref):number[][];
}
export interface RigSample {clip?:Ref|null;loop?:boolean;controls?:BoneControls}
export interface Rig {
  asset:RigAsset;rest:RigPose;order:number[];bones:Record<string,number>;
  index(node:Ref):number;
  pose(seconds?:number,options?:RigSample):RigPose;
  change(pose:RigPose,controls:BoneControls):RigPose;
  blend(a:RigPose,b:RigPose,weight:number):RigPose;
}
const unit:Q=[0,0,0,1];
const plus=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const minus=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const times=(a:V,s:number):V=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=(a:V)=>Math.hypot(...a);
const normalized=(a:V)=>times(a,1/(length(a)||1));
const inv=([x,y,z,w]:Q):Q=>[-x,-y,-z,w];
function normalize([x,y,z,w]:number[]):Q {
  const n=Math.hypot(x,y,z,w);
  if(!(n>1e-12&&Number.isFinite(n)))throw Error("Invalid joint quaternion");
  return [x/n,y/n,z/n,w/n];
}
function mul([x,y,z,w]:Q,[i,j,k,r]:Q):Q {
  return [w*i+x*r+y*k-z*j,w*j+y*r+z*i-x*k,w*k+z*r+x*j-y*i,w*r-x*i-y*j-z*k];
}
function turn(q:Q,v:V):V {
  const p:V=[q[0],q[1],q[2]],t=times(cross(p,v),2);
  return plus(v,plus(times(t,q[3]),cross(p,t)));
}
function quat(r:Rotation):Q {
  if(r.length===4)return normalize(r);
  const [x,y,z]=r.map(a=>a*Math.PI/360);
  return normalize(mul(mul([0,Math.sin(y),0,Math.cos(y)],[Math.sin(x),0,0,Math.cos(x)]),[0,0,Math.sin(z),Math.cos(z)]));
}
function slerp(a:number[],b:number[],t:number):Q {
  const d=a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3],theta=Math.acos(Math.min(1,Math.abs(d)));
  const f=(u:number)=>theta<.0001?u:Math.sin(u*theta)/Math.sin(theta);
  const x=f(1-t),y=(d<0?-1:1)*f(t);
  return normalize(a.map((v,i)=>v*x+b[i]*y));
}
function align(a:V,b:V):Q {
  if(length(a)<1e-10||length(b)<1e-10)return unit;
  a=normalized(a);b=normalized(b);
  const w=1+dot(a,b);
  if(w<1e-10)return [...normalized(cross(a,Math.abs(a[0])<.8?[1,0,0]:[0,1,0])),0];
  return normalize([...cross(a,b),w]);
}
// Orientation with +Y along up and +X as close as possible to left.
function basis(left:V,up:V):Q {
  const q=align([0,1,0],up),v=turn(inv(q),left);
  const a=Math.atan2(-v[2],v[0])/2;
  return mul(q,[0,Math.sin(a),0,Math.cos(a)]);
}
function matrix({translation:p,rotation:[x,y,z,w],scale:[a,b,c]}:RigTransform){
  return [(1-2*(y*y+z*z))*a,2*(x*y+w*z)*a,2*(x*z-w*y)*a,0,
    2*(x*y-w*z)*b,(1-2*(x*x+z*z))*b,2*(y*z+w*x)*b,0,
    2*(x*z+w*y)*c,2*(y*z-w*x)*c,(1-2*(x*x+y*y))*c,0,...p,1];
}
function compose(a:number[],b:number[]){
  const out:number[]=[];
  for(let j=0;j<16;j+=4)for(let i=0;i<4;i++)
    out.push(a[i]*b[j]+a[i+4]*b[j+1]+a[i+8]*b[j+2]+a[i+12]*b[j+3]);
  return out;
}
function inverse(m:number[]){
  const col=(i:number):V=>[m[i],m[i+1],m[i+2]];
  const x=col(0),y=col(4),z=col(8),p=col(12),c=cross(y,z),d=dot(x,c);
  if(!d||!Number.isFinite(d))throw Error("Cannot invert singular node transform");
  const a=times(c,1/d),b=times(cross(z,x),1/d),e=times(cross(x,y),1/d);
  return [a[0],b[0],e[0],0,a[1],b[1],e[1],0,a[2],b[2],e[2],0,-dot(a,p),-dot(b,p),-dot(e,p),1];
}
function point(m:number[],[x,y,z]:V):V {
  const f=(i:number)=>m[i]*x+m[i+4]*y+m[i+8]*z+m[i+12];
  return [f(0),f(1),f(2)];
}
function sample(c:RigAnimation["channels"][number],t:number) {
  const {values:v,times:k,interpolation:mode,path}=c,cubic=mode==="CUBICSPLINE";
  let lo=0,hi=k.length;
  while(lo<hi){const i=(lo+hi)>>>1;if(k[i]<=t)lo=i+1;else hi=i;}
  const i=Math.max(0,lo-1),a=v[cubic?3*i+1:i];
  if(!lo||lo===k.length||mode==="STEP")return a.slice();
  const dt=k[i+1]-k[i],u=(t-k[i])/dt;
  if(cubic){
    const b=v[3*i+4],out=v[3*i+2],enter=v[3*i+3],s=u*u*(3-2*u);
    return a.map((x,j)=>x+(b[j]-x)*s+dt*u*(1-u)*((1-u)*out[j]-u*enter[j]));
  }
  return path==="rotation"?slerp(a,v[i+1],u):a.map((x,j)=>x+(v[i+1][j]-x)*u);
}
const own=(o:object,s:string)=>Object.prototype.hasOwnProperty.call(o,s);
const sides=["left","right"],digits=["Thumb","Index","Middle","Ring","Little"];
function semantic(name:string):string|undefined {
  let n=name.toLowerCase().split(/[:|]/).pop()!.replace(/^mixamorig\d*|^j_bip_|^def[-_]|^bip\d*[_ ]?/,"");
  let side="";
  const end=n.match(/[._ -](l|r|left|right)$/);
  if(end){side=end[1];n=n.slice(0,-end[0].length);}
  n=n.replace(/[^a-z0-9]/g,"");
  const trunk:Record<string,string>={hip:"hips",hips:"hips",pelvis:"hips",spine:"spine",spine01:"spine",spine1:"chest",spine02:"chest",
    chest:"chest",spine2:"upperChest",spine03:"upperChest",upperchest:"upperChest",neck:"neck",neck01:"neck",head:"head",jaw:"jaw"};
  if(!side&&own(trunk,n))return trunk[n];
  if(!side){const prefix=n.match(/^(left|right|l|r)/);if(!prefix)return;side=prefix[1];n=n.slice(side.length);}
  side=side[0]==="l"?"left":"right";
  const part:Record<string,string>={shoulder:"Shoulder",clavicle:"Shoulder",arm:"UpperArm",upperarm:"UpperArm",forearm:"LowerArm",lowerarm:"LowerArm",
    elbow:"LowerArm",wrist:"Hand",hand:"Hand",upleg:"UpperLeg",upperleg:"UpperLeg",thigh:"UpperLeg",leg:"LowerLeg",calf:"LowerLeg",shin:"LowerLeg",
    lowerleg:"LowerLeg",knee:"LowerLeg",foot:"Foot",ankle:"Foot",toe:"Toes",toebase:"Toes",toes:"Toes",ball:"Toes"};
  if(own(part,n))return side+part[n];
  const finger=n.match(/^(?:hand|finger)?(thumb|index|middle|ring|little|pinky)0?([123]|proximal|intermediate|distal)$/);
  if(finger){
    const digit=finger[1]==="pinky"?"little":finger[1];
    const k=["","proximal","intermediate","distal"].indexOf(finger[2]);
    return side+digit[0].toUpperCase()+digit.slice(1)+(k>0?k:finger[2]);
  }
}
function check(v:number[],n:number){
  if(v.length!==n||!v.every(Number.isFinite))throw Error("Invalid rig transform or key value");
}
function evaluate(r:Rig,local:RigTransform[],modify?:(i:number,parent:Q,m?:number[])=>void):RigPose {
  const {asset,index}=r,world:number[][]=[],rotation:Q[]=[];
  for(const i of r.order){
    const p=asset.nodes[i].parent,q=p<0?unit:rotation[p];
    modify?.(i,q,world[p]);
    const f=local[i],m=matrix(f);
    world[i]=p<0?m:compose(world[p],m);
    rotation[i]=mul(q,f.rotation);
  }
  return {local,world,rotation,
    position(node){const m=world[index(node)];return [m[12],m[13],m[14]];},
    palette(skin,meshNode){
      const s=asset.skins[skin];
      if(!s)throw Error("Unknown skin "+skin);
      const toMesh=meshNode==null?null:inverse(world[index(meshNode)]);
      return s.joints.map((j,k)=>{
        const m=compose(world[j],s.inverseBindMatrices[k]);
        return toMesh?compose(toMesh,m):m;
      });
    }};
}
function copy(f:RigTransform):RigTransform{return {translation:[...f.translation],rotation:[...f.rotation],scale:[...f.scale]};}
function adjust(r:Rig,local:RigTransform[],controls:BoneControls){
  for(const [id,input] of Object.entries(controls)){
    const f=local[r.index(id)],o=Array.isArray(input)?{rotation:input}:input;
    if(o.rotation)f.rotation=mul(f.rotation,quat(o.rotation));
    if(o.translation){check(o.translation,3);f.translation=plus(f.translation,o.translation);}
    if(o.scale){check(o.scale,3);f.scale=f.scale.map((x,i)=>x*o.scale![i]) as V;}
  }
}
export function rig(asset:RigAsset,options:{bones?:Record<string,Ref>}={}):Rig {
  const {nodes,animations,skins}=asset,order:number[]=[],state:number[]=[];
  const names=new Map<string,number>(),bones:Record<string,number>=Object.create(null);
  const valid=(i:number)=>Number.isInteger(i)&&i>=0&&i<nodes.length;
  function visit(i:number){
    if(!valid(i))throw Error("Invalid node index "+i);
    if(state[i]===2)return;
    if(state[i])throw Error("Rig parent cycle at "+i);
    state[i]=1;
    const n=nodes[i];
    if(n.parent!==-1)visit(n.parent);
    check(n.translation,3);check(n.scale,3);check(n.rotation,4);
    state[i]=2;order.push(i);
  }
  nodes.forEach((n,i)=>{
    visit(i);
    names.set(n.name,names.has(n.name)?-1:i);
    const key=semantic(n.name);
    if(key)bones[key]=own(bones,key)?-1:i;
  });
  for(const key in bones)if(bones[key]<0)delete bones[key];
  const overrides=new Set<string>();
  function index(node:Ref){
    const i=typeof node==="number"?node:overrides.has(node)?bones[node]:
      names.get(node)??bones[node]??(/^\d+$/.test(node)?Number(node):-1);
    if(!valid(i))throw Error("Unknown or ambiguous rig node "+node+" (use numeric index)");
    return i;
  }
  for(const [key,id] of Object.entries(options.bones??{})){bones[key]=index(id);overrides.add(key);}
  for(const s of skins){
    if(s.inverseBindMatrices.length!==s.joints.length||!s.joints.every(valid))throw Error("Invalid skin "+s.name);
    for(const m of s.inverseBindMatrices)check(m,16);
  }
  for(const clip of animations){
    if(!Number.isFinite(clip.duration)||clip.duration<0)throw Error("Invalid clip duration");
    for(const c of clip.channels){
      if(!valid(c.node)||!["scale","rotation","translation"].includes(c.path)||!["LINEAR","STEP","CUBICSPLINE"].includes(c.interpolation)
        ||!c.times.length||c.times.some((t,i)=>!Number.isFinite(t)||i>0&&t<=c.times[i-1])
        ||c.values.length!==c.times.length*(c.interpolation==="CUBICSPLINE"?3:1))throw Error("Invalid channel in "+clip.name);
      for(const v of c.values)check(v,c.path==="rotation"?4:3);
    }
  }
  function pose(seconds=0,{clip=animations.length?0:null,loop=false,controls}:RigSample={}):RigPose {
    if(!Number.isFinite(seconds))throw Error("Expected finite sample time");
    const local=nodes.map((n):RigTransform=>({translation:[...n.translation],rotation:normalize(n.rotation),scale:[...n.scale]}));
    if(clip!=null){
      const a=typeof clip==="string"?animations.find(x=>x.name===clip):animations[clip];
      if(!a)throw Error("Unknown clip "+clip);
      const d=a.duration,wrapped=loop&&d>0?seconds%d:seconds;
      const t=wrapped<0&&loop&&d>0?wrapped+d:wrapped;
      for(const c of a.channels){
        const v=sample(c,t);
        if(c.path==="rotation")local[c.node].rotation=normalize(v);
        else local[c.node][c.path]=v as V;
      }
    }
    if(controls)adjust(r,local,controls);
    return evaluate(r,local);
  }
  const r:Rig={asset,bones,index,order,pose,rest:null as unknown as RigPose,
    change(a,controls){const local=a.local.map(copy);adjust(r,local,controls);return evaluate(r,local);},
    blend(a,b,t){
      if(!(t>=0&&t<=1))throw Error("Blend weight must be in [0,1]");
      const mix=(x:V,y:V)=>plus(x,times(minus(y,x),t));
      return evaluate(r,a.local.map((x,i)=>{
        const y=b.local[i];
        return {translation:mix(x.translation,y.translation),rotation:slerp(x.rotation,y.rotation,t),scale:mix(x.scale,y.scale)};
      }));
    }};
  r.rest=pose(0,{clip:null});
  return r;
}

/** Approximate anatomical axes in the imported rest transform, including armature nodes. */
function anatomical(r:Rig):Q {
  const {bones:b,rest:p}=r;
  let left:V=[1,0,0],up:V=[0,1,0];
  for(const id of ["UpperLeg","UpperArm","Shoulder"]){
    if(b["left"+id]!=null&&b["right"+id]!=null){
      left=minus(p.position(b["left"+id]),p.position(b["right"+id]));break;
    }
  }
  if(b.hips!=null)for(const id of ["neck","head","upperChest","chest","spine"]){
    if(b[id]!=null){
      const v=minus(p.position(b[id]),p.position(b.hips));
      if(length(v)>1e-7){up=v;break;}
    }
  }
  if(normalized(up)[1]>.98)up=[0,1,0]; // Avoid pitching the body for a small rest neck offset.
  return basis(left,up);
}
function measure(r:Rig){
  const {bones:b,rest:p}=r;
  for(const s of sides){
    const [a,m,z]=["UpperLeg","LowerLeg","Foot"].map(k=>b[s+k]);
    if(a!=null&&m!=null&&z!=null)return length(minus(p.position(a),p.position(m)))+length(minus(p.position(m),p.position(z)));
  }
  return 0;
}
function ratio(a:Rig,b:Rig){
  const x=measure(a),y=measure(b);
  if(x>1e-8&&y>1e-8)return y/x;
  for(const key of ["head","neck","chest"]){
    const d=(r:Rig)=>r.bones.hips!=null&&r.bones[key]!=null?
      length(minus(r.rest.position(r.bones[key]),r.rest.position(r.bones.hips))):0;
    if(d(a)>1e-8&&d(b)>1e-8)return d(b)/d(a);
  }
  return 1;
}
function segmentMap(r:Rig){
  const segments=new Map<number,number>();
  for(const side of sides){
    const chains=[["UpperArm","LowerArm","Hand"],["UpperLeg","LowerLeg","Foot"],...digits.map(d=>[d+1,d+2,d+3])];
    for(const chain of chains)for(let i=1;i<chain.length;i++){
      const a=r.bones[side+chain[i-1]],b=r.bones[side+chain[i]];
      if(a!=null&&b!=null)segments.set(a,b);
    }
  }
  return segments;
}
function applyDirection(rest:RigPose,i:number,ref:V,goal:V,desired:Q){
  const delta=mul(desired,inv(rest.rotation[i]));
  return mul(align(turn(delta,ref),goal),desired);
}
export interface RetargetOptions {
  /** Target name/index to source name/index. null skips a target. */
  map?:Record<string,Ref|null>;
  /** Also match unambiguous identical node names. Defaults to true. */
  names?:boolean;
  /** Source world to target world. Defaults to alignment of rest torso axes. */
  align?:Rotation;
  /** Hip displacement ratio. Defaults to leg length ratio or torso ratio. */
  scale?:number;
  /** Target joint to move, normally hips. false locks root motion. */
  root?:Ref|false;
  /** Match limb directions even when bind poses differ, e.g. T vs A. */
  matchDirections?:boolean;
}
/** Build once. Retarget each sample with rest-relative world rotations, solved
 * back to target locals in parent order. Animated ancestor motion is included. */
export function retarget(source:Rig,target:Rig,options:RetargetOptions={}){
  const matches=new Map<number,number>(),names=new Map<string,number>();
  if(options.names!==false){
    source.asset.nodes.forEach((n,i)=>{if(n.name)names.set(n.name,names.has(n.name)?-1:i);});
    const used=new Set<string>(),duplicates=new Set<string>();
    for(const n of target.asset.nodes){if(used.has(n.name))duplicates.add(n.name);used.add(n.name);}
    target.asset.nodes.forEach((n,i)=>{
      const j=names.get(n.name);if(j!=null&&j>=0&&!duplicates.has(n.name))matches.set(i,j);
    });
  }
  for(const key in target.bones)if(source.bones[key]!=null)matches.set(target.bones[key],source.bones[key]);
  for(const [id,src] of Object.entries(options.map??{})){
    const i=target.index(id);
    if(src===null)matches.delete(i);else matches.set(i,source.index(src));
  }
  if(!matches.size)throw Error("No matching rig nodes. Provide map:{targetName:'sourceName'}");
  const root=options.root===false?undefined:options.root!=null?target.index(options.root):
    matches.has(target.bones.hips)?target.bones.hips:target.order.find(i=>matches.has(i));
  if(root!=null&&!matches.has(root))throw Error("Retarget root needs a source match");
  const frame=options.align?quat(options.align):mul(anatomical(target),inv(anatomical(source)));
  const size=options.scale??ratio(source,target);
  if(!Number.isFinite(size))throw Error("Invalid root motion scale");
  const segments=options.matchDirections?segmentMap(target):new Map<number,number>();
  const offsets=new Map<number,Q>();
  for(const [i,j] of matches)offsets.set(i,mul(inv(source.rest.rotation[j]),mul(inv(frame),target.rest.rotation[i])));
  function transfer(input:RigPose,controls?:BoneControls){
    const local=target.rest.local.map(copy);
    const out=evaluate(target,local,(i,parent,m)=>{
      const j=matches.get(i);
      if(j==null)return;
      let desired=mul(frame,mul(input.rotation[j],offsets.get(i)!));
      const end=segments.get(i),k=end!=null?matches.get(end):undefined;
      if(end!=null&&k!=null)desired=applyDirection(target.rest,i,
        minus(target.rest.position(end),target.rest.position(i)),turn(frame,minus(input.position(k),input.position(j))),desired);
      local[i].rotation=normalize(mul(inv(parent),desired));
      if(i===root){
        const motion=turn(frame,minus(input.position(j),source.rest.position(j)));
        const p=plus(target.rest.position(i),times(motion,size));
        local[i].translation=m?point(inverse(m),p):p;
      }
    });
    return controls?target.change(out,controls):out;
  }
  return Object.assign(transfer,{matches,scale:size,root,unmapped:target.order.filter(i=>!matches.has(i))});
}

export interface SolvedActor {
  joints:Record<string,V>;
  frames?:Record<string,{rotation:Q}>;
}
/** Approximate options for actor(...) using rest sockets in world metres.
 * Assumes a conventional humanoid rig with straight paired limb chains. */
export function actorDimensions(r:Rig) {
  const point=(key:string)=>r.rest.position(r.bones[key]);
  const span=(id:string)=>length(minus(point("left"+id),point("right"+id)));
  const mid=(id:string)=>times(plus(point("left"+id),point("right"+id)),.5);
  const link=(a:string,b:string)=>sides.reduce((x,s)=>x+.5*length(minus(point(s+a),point(s+b))),0);
  const arm:[number,number]=[link("UpperArm","LowerArm"),link("LowerArm","Hand")];
  const leg:[number,number]=[link("UpperLeg","LowerLeg"),link("LowerLeg","Foot")];
  return {height:length(minus(mid("UpperArm"),mid("UpperLeg")))*1.74/.508,arm,leg,hips:span("UpperLeg"),shoulders:span("UpperArm")};
}
export interface ActorFit {
  /** "legs" places the midpoint of the upper leg joints at actor hips. */
  anchor?:"pelvis"|"legs";
  /** Re-solve two-link limbs to actor wrists and ankles. Unreachable goals clamp. */
  reach?:boolean;
  /** World-space hip position = offset + actor hips (metres) * scale. */
  offset?:V;scale?:number;
  /** Keep the target pelvis at rest. The limb directions still animate. */
  lockHips?:boolean;
  /** Rest orientation of the imported body, in world axes. Usually inferred. */
  facing?:Rotation;
  controls?:BoneControls;
}
/** Fit actor(...).solve(...) to an imported human. +Y up, +Z forward, +X
 * anatomical left. Preserves imported bone lengths, so verify contact at
 * pose.position("leftHand") etc. Use a proportionally matched actor for IK. */
export function actorPose(target:Rig,actor:SolvedActor,options:ActorFit={}):RigPose {
  const {bones:b,rest}=target,{joints:j,frames}=actor;
  if(b.hips==null||!j.hips)throw Error("actorPose needs hips. Set rig(asset,{bones:{hips:'pelvisName'}})");
  const axes=options.facing?quat(options.facing):anatomical(target);
  const rotations=new Map<number,Q>(),directions=new Map<number,[V,V]>();
  const world=(key:string,q:Q)=>{
    if(b[key]!=null)rotations.set(b[key],mul(q,rest.rotation[b[key]]));
  };
  const frame=(name:string,fallback:Q)=>frames?.[name]?.rotation??fallback;
  const hips=frame("hips",unit),chest=frame("chest",hips),head=frame("head",chest);
  const set=(key:string,q:Q)=>world(key,mul(q,inv(axes)));
  set("hips",hips);
  const trunk=["spine","chest","upperChest"].filter(k=>b[k]!=null);
  trunk.forEach((key,i)=>set(key,slerp(hips,chest,(i+1)/trunk.length)));
  set("neck",slerp(chest,head,.5));set("head",head);
  if(j.jawOpen&&b.jaw!=null){
    const a=j.jawOpen[0]/2;set("jaw",mul(head,[Math.sin(a),0,0,Math.cos(a)]));
  }
  for(const s of sides){
    set(s+"Shoulder",frame(s+"Blade",chest));
    set(s+"Foot",frame(s+"Foot",hips));
    const aim=(key:string,next:string,start:string,end:string,previous?:string)=>{
      const i=b[s+key],a=j[s+start],c=j[s+end];
      if(i==null||!a||!c)return;
      const k=b[s+next]??target.asset.nodes[i].children[0],prev=previous?b[s+previous]:undefined;
      if(k==null&&prev==null)return;
      const ref=k==null?minus(rest.position(i),rest.position(prev!)):minus(rest.position(k),rest.position(i));
      directions.set(i,[ref,minus(c,a)]);
    };
    aim("UpperLeg","LowerLeg","Hip","Knee");
    aim("LowerLeg","Foot","Knee","Ankle");
    aim("UpperArm","LowerArm","Shoulder","Elbow");
    aim("LowerArm","Hand","Elbow","Wrist");
    const hand=b[s+"Hand"],middle=b[s+"Middle1"],index=b[s+"Index1"],little=b[s+"Little1"];
    const wrist=j[s+"Wrist"],middle0=j[s+"Middle0"],index0=j[s+"Index0"],little0=j[s+"Little0"];
    if(hand!=null&&middle!=null&&index!=null&&little!=null&&wrist&&middle0&&index0&&little0){
      const from=basis(minus(rest.position(index),rest.position(little)),minus(rest.position(middle),rest.position(hand)));
      const to=basis(minus(index0,little0),minus(middle0,wrist));
      world(s+"Hand",mul(to,inv(from)));
    }else if(middle!=null)aim("Hand","Middle1","Wrist","Middle0");
    for(const digit of digits)for(let k=1;k<=3;k++)
      aim(digit+k,digit+(k+1),digit+(k-1),digit+(k===3?"Tip":k),k>1?digit+(k-1):undefined);
  }
  const place=(p:V)=>plus(options.offset??[0,0,0],times(p,options.scale??1));
  let goal=place(j.hips);
  if(options.anchor==="legs"){
    const mid=times(plus(rest.position(b.leftUpperLeg),rest.position(b.rightUpperLeg)),.5);
    goal=plus(goal,turn(mul(hips,inv(axes)),minus(rest.position(b.hips),mid)));
  }
  check(goal,3);
  function solve(){
    const local=rest.local.map(copy);
    return evaluate(target,local,(i,parent,m)=>{
      const aim=directions.get(i);
      let desired=rotations.get(i);
      if(aim)desired=applyDirection(rest,i,aim[0],aim[1],desired??mul(parent,local[i].rotation));
      if(desired)local[i].rotation=normalize(mul(inv(parent),desired));
      if(i===b.hips&&!options.lockHips)local[i].translation=m?point(inverse(m),goal):goal;
    });
  }
  let out=solve();
  if(options.reach){
    for(const side of sides)for(const limb of ["Arm","Leg"]){
      const arm=limb==="Arm",u=b[side+"Upper"+limb],l=b[side+"Lower"+limb],e=b[side+(arm?"Hand":"Foot")];
      const joint=j[side+(arm?"Elbow":"Knee")],end=j[side+(arm?"Wrist":"Ankle")];
      if(u==null||l==null||e==null||!end||!joint)continue;
      const origin=out.position(u),delta=minus(place(end),origin),d=length(delta);
      const upper=minus(rest.position(l),rest.position(u)),lower=minus(rest.position(e),rest.position(l));
      const a=length(upper),bLen=length(lower);
      if(Math.min(d,a,bLen)<1e-8)continue;
      const axis=times(delta,1/d),reach=Math.max(1e-9,Math.abs(a-bLen),Math.min(d,a+bLen));
      const along=(reach*reach+a*a-bLen*bLen)/(2*reach);
      const project=(v:V)=>minus(v,times(axis,dot(v,axis)));
      let pole=project(minus(place(joint),origin));
      if(length(pole)<1e-7)pole=project(minus(out.position(l),origin));
      if(length(pole)<1e-7)pole=project(Math.abs(axis[1])>.8?[0,0,1]:[0,1,0]);
      const bend=plus(times(axis,along),times(normalized(pole),Math.sqrt(Math.max(0,a*a-along*along))));
      directions.set(u,[upper,bend]);
      directions.set(l,[lower,minus(times(axis,reach),bend)]);
    }
    out=solve();
  }
  return options.controls?target.change(out,options.controls):out;
}

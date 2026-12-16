/** Procedural anatomy in real units. All poses can be inspected before rendering. */
import {armature,bindSkin,type Controls,type JointMark} from "scenewright/rigging";
import {sculpt,type Stroke} from "scenewright/sculpt";
import {capsule,ellipsoid,union,type Solid} from "scenewright/solid";
import type {Vec3 as V,Rotation,Pose} from "scenewright/character";
import type {Weights} from "scenewright/character";
import {modelPart,type ModelStyle} from "scenewright/models";
import {rgb} from "scenewright";

export type Digit="thumb"|"index"|"middle"|"ring"|"little";
export interface HandPose {
  /** Absolute XYZ of the wrist in metres. */
  wrist?:V;
  /** Degrees Y·X·Z or a quaternion. Palm faces +Z, fingertips point up at rest. */
  turn?:Rotation;
  /** Fractions from 0 open to 1 curled. Applied to each phalanx separately. */
  curl?:number|Partial<Record<Digit,number>>;
  /** Angular spreading in degrees between adjacent fingers. */
  spread?:number;
  /** Opposition fraction of the thumb, from 0 to 1. */
  oppose?:number;
  /** World-space tips. Solve IK after the gesture. Inspect the returned residuals. */
  tips?:Partial<Record<Digit,V>>;
  /** Optional local joint overrides, e.g. index1 or thumb2. */
  rotate?:Controls["rotate"];
}
export interface HandOptions {
  side?:"left"|"right";
  /** Scale relative to an adult hand about 185 mm long. */
  scale?:number;
  /** Entire wrist to tip, in rest space. Optionally extend the wrist down the forearm. */
  forearm?:number;
}

/** Editable hand. Query solve({curl:{index:.6}}).point("indexTip") or mount a
 * rigid part on world.index2. Bind the procedural mesh only for close-ups.
 * The four ulnar fingers have three articulated segments and a tip marker.
 * The thumb includes a moving base. This is a pose rig. A closed grasp needs
 * an explicit contact check on the actual skin and obstacle. */
export function handRig(options:HandOptions={}) {
  const k=options.scale??1,sign=options.side==="left"?-1:1;
  const forearm=options.forearm??.03*k;
  if(!(k>0&&Number.isFinite(k)&&forearm>=0&&Number.isFinite(forearm)))throw Error("Expected positive scale and nonnegative forearm length");
  const mm=k*.001;
  const p=(x:number,y:number,z:number):V=>[x*mm*sign,y*mm,z*mm];
  const size=(x:number,y:number,z:number):V=>[x*mm,y*mm,z*mm];
  const names:Digit[]=["thumb","index","middle","ring","little"];
  const digits:V[][]=[
    [p(20,22,5),p(42,48,10),p(56,70,16),p(65,90,21)],
    [p(29,94,0),p(32,132,-1),p(34,155,0),p(36,175,3)],
    [p(9,97,-3),p(9.5,140,-4),p(10,166,-3),p(10,186,0)],
    [p(-11.5,93,-2),p(-13,132,-3),p(-14.5,156,-1),p(-16,175,3)],
    [p(-30,85,2),p(-34,115,2),p(-36,133,4),p(-38,148,8)]
  ];
  const widths=[[13,10.9,9.7,8],[9,8.6,7.6,7.2],[9.2,8.7,7.8,7.4],[8.8,8,7.1,6.8],[7.6,7,6.1,5.8]];
  const marks:Record<string,JointMark>={wrist:{at:[0,0,0],to:p(0,78,0),radius:.04*k}};
  for(let d=0;d<names.length;d++){
    const id=names[d];
    for(let j=0;j<3;j++)marks[id+j]={
      at:digits[d][j],parent:j?id+(j-1):"wrist",radius:widths[d][j]*mm,
      hinge:d&&j?{axis:[1,0,0],min:-12,max:j===1?105:82}:undefined
    };
    marks[id+"Tip"]={at:digits[d][3],parent:id+"2",influence:false};
  }
  const arm=armature(marks);
  function solve(pose:HandPose={}) {
    const {wrist=[0,0,0],turn=[0,0,0],curl=0,spread=0,oppose=0,tips={}}=pose;
    if(!(oppose>=0&&oppose<=1)||!Number.isFinite(spread))throw Error("Expected opposition in [0,1] and finite spread");
    const rotate:Record<string,Rotation>={wrist:turn};
    const reach:NonNullable<Controls["reach"]>=[];
    names.forEach((id,d)=>{
      const v=typeof curl==="number"?curl:curl[id]??0;
      if(!(v>=0&&v<=1))throw Error("Curl should be between 0 and 1");
      if(!d){
        rotate.thumb0=[14*oppose,-sign*62*oppose,sign*(-spread*.7+32*oppose)];
        rotate.thumb1=[16*v,0,sign*41*v];
        rotate.thumb2=[10*v,0,sign*44*v];
      }else{
        rotate[id+"0"]=[68*v,0,sign*(d-2.35)*spread];
        rotate[id+"1"]=[92*v,0,0];
        rotate[id+"2"]=[58*v,0,0];
      }
      if(tips[id])reach.push({from:id+"0",end:id+"Tip",to:tips[id]!});
    });
    return arm.solve({move:{wrist},rotate:{...rotate,...pose.rotate},reach});
  }
  function rest(spec:{cell?:number;strokes?:Stroke[]}={}) {
    const forms:Solid[]=[
      ellipsoid(p(0,50,0),size(40,55,14)),
      ellipsoid(p(0,78,0),size(41,27,12.8)),
      ellipsoid(p(20,40,6),size(19,34,12)),
      ellipsoid(p(-21,42,4),size(15,36,11)),
      ellipsoid(p(0,4,0),size(28,25,17)),
      ellipsoid(p(0,0,0),size(25,24,15))
    ];
    if(forearm>0) {
      forms.push(ellipsoid([0,-forearm*.45,0],size(28,forearm/mm*.72,18)));
      forms.push(ellipsoid([0,-forearm*.8,0],size(29.5,forearm/mm*.51,20.5)));
    }
    for(let d=1;d<=4;d++) {
      const [x,y,z]=digits[d][0];
      forms.push(ellipsoid([x*.96,y-.008*k,z],size(widths[d][0]+.8,18,11)));
      // The tendons run along the back of the hand toward each metacarpal.
      forms.push(capsule([x*.45,.006*k,-.012*k],[x,y,z-.007*k],.0028*k));
    }
    const palm=union(forms,{blend:.0055*k});
    const fingers=digits.map((js,d)=>{
      const parts:Solid[]=[];
      for(let j=0;j<3;j++){
        const a=js[j],b=js[j+1],r=widths[d][j]*mm;
        const span=Math.hypot(...b.map((v,k)=>v-a[k]));
        const end:V=j<2?b:b.map((v,k)=>v-(v-a[k])*widths[d][3]*mm*.94/span) as V;
        parts.push(capsule(a,end,widths[d][j+1]*mm*.94));
        parts.push(ellipsoid(a,[r,r*1.12,r*1.03]));
        const mid:V=[(a[0]+end[0])*.5,(a[1]+end[1])*.5,(a[2]+end[2])*.5+.0006*k];
        parts.push(ellipsoid(mid,[r*.93,Math.hypot(...a.map((x,i)=>x-end[i]))*.55,r*.97]));
      }
      return union(parts,{blend:.0026*k});
    });
    const body=union([palm,union(fingers)],{blend:.0045*k});
    // Relax the saddle between the mobile thumb and the thenar pad before
    // binding. Keep the finger pads and the nail outlines at full volume.
    return sculpt({base:body,cell:spec.cell??.0021*k,strokes:[
      {at:[p(39,60,10),p(37,85,5)],radius:.025*k,polish:.72},
      ...(spec.strokes??[])
    ]});
  }
  function seed(pos:V):string|Weights{
    const x=pos[0]*sign/mm,y=pos[1]/mm,z=pos[2]/mm;
    if(y<9)return "wrist";
    // The thenar pad blends into the palm. Drive it from the first thumb
    // bone only at its free edge. Rotate the finger webs gradually.
    const ease=(d:number,r:number)=>{const t=Math.max(0,Math.min(1,.5+.5*d/r));return t*t*(3-2*t);};
    if(y<103&&x>14){
      const outer=ease(x-(21+.33*(y-18)-.16*z),8)*ease(y-16,16)*ease(z+4,13);
      if(outer>0){
        const b=ease(.53*(x-42)+.81*(y-48)+.2*(z-10),12);
        const c=ease(.38*(x-56)+.91*(y-70)+.2*(z-16),9);
        return {wrist:1-outer,thumb0:outer*(1-b),thumb1:outer*b*(1-c),thumb2:outer*b*c};
      }
    }
    if(y<67)return "wrist";
    let best=Infinity,digit=1;
    for(let d=1;d<=4;d++){
      const a=digits[d][0],b=digits[d][3];
      const t=Math.min(1,Math.max(0,(pos[1]-a[1])/(b[1]-a[1])));
      const gap=Math.abs(pos[0]-a[0]-(b[0]-a[0])*t);
      if(gap<best){best=gap;digit=d;}
    }
    const name=names[digit],j=digits[digit];
    const first=ease(y-j[0][1]/mm,16),middle=ease(y-j[1][1]/mm,10),last=ease(y-j[2][1]/mm,8);
    return {wrist:1-first,[name+"0"]:first*(1-middle),[name+"1"]:first*middle*(1-last),[name+"2"]:first*middle*last};
  }
  function skin(gesture:(t:number)=>HandPose,spec:{duration:number;rate?:number;cell?:number;strokes?:Stroke[];blend?:number}){
    const mesh=rest(spec);
    const motion=(t:number):Pose=>solve(gesture(t)).pose;
    // Heat diffusion acts on the surface itself. Maintain an approximately
    // constant physical transition width as artists refine the hand grid.
    const blend=Math.min(64,Math.max(5,Math.ceil(36*(.002*k/(spec.cell??.0021*k))**2)));
    // Diffuse around the fleshy thumb base, keeping shorter transitions
    // on the finger webs, which otherwise collapse in a spread pose.
    const passes=(p:V)=>{
      const x=p[0]*sign/mm,y=p[1]/mm;
      const amount=Math.max(0,Math.min(1,Math.max((y-107)/14,Math.min((x-9)/18,(103-y)/24))));
      return Math.round(4+(blend-4)*amount);
    };
    const live=bindSkin(mesh,arm.rig,motion,{...spec,blend:spec.blend??blend,seed,passes:spec.blend===undefined?passes:undefined});
    /** A continuous mesh with nail beds, knuckle and palm creases evaluated in
     * rest coordinates. You can override individual features in the part's patches. */
    function part(name:string,style:Partial<ModelStyle> & {nails?:string}={}){
      const {color="#bd7d5c",nails="#e3aba0",...paint}=style;
      const vec=(v:number[])=>"vec3f("+v.map(x=>x.toExponential(7)).join(",")+")";
      const local="swSkin"+name, q=(x:number)=>x.toExponential(7);
      const setup=digits.map((finger,d)=>{
        const [,middle,distal,tip]=finger;
        return `  {
          let nearJoint=${vec(middle)};
          let a=${vec(distal)};let b=${vec(tip)};
          let axis=swSafe(b-a);
          let side=swSafe(cross(axis,vec3f(0.,0.,-1.)));
          let down=cross(side,axis);
          let lateral=dot(p-a,side);
          let w=${q(widths[d][3]*mm)};
          let offset=vec2f(lateral/(.68*w),(dot(p-b,axis)+1.04*w)/(.79*w));
          let edge=length(offset*offset);
          let dorsal=dot(p-a,down)/w;
          let extent=smoothstep(.43,.75,dorsal)*(1.-smoothstep(.9,1.26,edge));
          nail=max(nail,extent);
          tipColor=max(tipColor,extent*smoothstep(.54,.84,offset.y));
          let dist=min(length(p-a),length(p-nearJoint));
          let axisDist=min(abs(dot(p-a,axis)),abs(dot(p-nearJoint,axis)))/w;
          let ring=1.-smoothstep(.07,.26,abs(axisDist-.16));
          crease=max(crease,ring*(1.-smoothstep(1.15,1.6,dist/w)));
        }`;
      }).join("\n");
      const shader=`
        fn ${local}Marks(p:vec3f)->vec3f{
          var nail=0.;var tipColor=0.;var crease=0.;
          ${setup}
          let x=p.x*${q(sign/mm)};let y=p.y*${q(1/mm)};let z=p.z*${q(1/mm)};
          let stroke1=abs(y-77.+.22*x+sin(x*.119)*1.2);
          let stroke2=abs(y-59.-.29*x-.003*x*x);
          let stroke3=abs(x-6.-.011*(y-37.)*(y-37.));
          let palmar=smoothstep(4.,14.,z)*(1.-smoothstep(29.,40.,abs(x)));
          let band=smoothstep(9.,26.,y)*(1.-smoothstep(48.,72.,y));
          crease=max(crease,palmar*(1.-smoothstep(.09,1.32,min(min(stroke1,stroke2),mix(80.,stroke3,band)))));
          let wrist=1.-smoothstep(.12,1.42,min(abs(y+4.-.062*x),abs(y+1.+.085*x)));
          return vec3f(nail,tipColor,max(crease,wrist*palmar));
        }
        fn ${local}Tone(p:vec3f,base:vec3f)->vec3f{
          let marks=${local}Marks(p);
          let variation=swNoise(p.xy*${q(67/k)})-.5;
          let ridge=swNoise(p.xy*${q(978/k)})-.5;
          let blush=smoothstep(.085,.13,p.y/${q(k)})+smoothstep(.006,.021,p.z/${q(k)})*.42;
          let dye=base*(1.+vec3f(.094,-.065,-.033)*blush+.046*ridge+.071*variation)*(1.-.126*marks.z);
          let tip=mix(${vec(rgb(nails))},vec3f(.92,.69,.51),marks.y*.76);
          return mix(dye,tip,marks.x);
        }
      `;
      const base=color.startsWith("#")?vec(rgb(color)):color;
      const part=modelPart(name,live,{
        color:local+"Tone(p,"+base+")",roughness:"mix(.54,.32,"+local+"Marks(p).x)",
        scatter:.82,diffusion:q(.0024*k)+"*(1.-"+local+"Marks(p).x)",coat:local+"Marks(p).x",
        bump:"(vec2f(swNoise(p.xy*1770.),swNoise(p.zy*1800.))-.5)*.105",...paint
      });
      return {...part,code:shader+part.code};
    }
    /** Distal contact region for surfaces().grip. Membership follows skin
     * weights, so a neighboring fingertip cannot satisfy this pad's check. */
    function pad(digit:Digit){
      const id=digit+"2";
      return (vertex:number)=>(live.skin.weights![vertex]?.[id]??0)>.51;
    }
    return {...live,part,pad};
  }
  return {solve,marks,rig:arm.rig,rest,skin};
}

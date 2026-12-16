/** A fitted full-body garment. Cut it once in an A-pose. The performance
 * deforms that same seam-free mesh in every frame. */
import type {Performance} from "scenewright/actor";
import type {Markers} from "scenewright/puppet";
import type {Vec3 as V,Rotation} from "scenewright/character";
import {volumeRig,type Band,type Volume,type VolumePose} from "scenewright/volumes";
import type {ModelStyle} from "scenewright/models";
import type {Stroke} from "scenewright/sculpt";

export interface Tailoring {
  /** Width multipliers around the neutral athletic silhouette. */
  waist?:number;
  seat?:number;
  chest?:number;
  arms?:number;
  legs?:number;
  /** Thickness outside the body, in metres. */
  ease?:number;
  /** Detail in metres. Default .011 at 1.74 m height, .006 for closeups. */
  cell?:number;
  /** In the rest frame, hips at the origin. */
  strokes?:Stroke[];
  /** Add rest-space relief such as knit ridges. */
  detail?:(p:V,n:V)=>number;
  /** Blend extra poses into the rest surface. */
  correct?:{strokes:Stroke[];amount:(pose:VolumePose,t:number)=>number}[];
}
const move=(v:V,d:V,l:number):V=>[v[0]+l*d[0],v[1]+l*d[1],v[2]+l*d[2]];
const avg=(a:number,b:number)=>(a+b)/2;

/** Use figure(act,{fit:{waist:.92,chest:1.07}}) for the complete outfit.
 * Use this lower layer to check the garment mesh, bind a detail to a moving
 * point or apply custom material. Replace one figure's arms, torso and legs
 * together. Positions use the actor's dimensions. */
export function bodysuit(performance:Performance,fit:Tailoring={}){
  const {arm,leg,k,hips,shoulders}=performance.dims;
  const {waist=1,seat=1,chest=1,arms=1,legs=1,ease=0}=fit;
  if(![waist,seat,chest,arms,legs].every(v=>v>=.6&&v<=1.7)||
      !Number.isFinite(ease)||ease<0||ease>.05*k)throw Error("Use dimensions between 0.6 and 1.7 and ease between 0 and .05 times body scale");
  const rest:Markers={hips:[0,0,0],waist:[0,.135*k,0],sternum:[0,.508*k,0]};
  const bones:Record<string,Volume>={};
  const profile=(bands:Band[],m=1)=>bands.map(([t,w,f=w,b=f,z=0,x=0]):Band=>
      [t,w>0?w*k*m+ease:0,f>0?f*k*m+ease:0,b>0?b*k*m+ease:0,z*k,x*k]);
  const seatW=hips/(2*k)+.077,shoulderW=shoulders/(2*k);
  bones.pelvis={from:"hips",to:"waist",profile:profile([
    [-.715,0,0,0,-.028],[-.508,.104*seat,.049*seat,.086*seat,-.022],
    [-.133,seatW*seat,.113*seat,.125*seat,-.007],
    [.263,(seatW+.003)*seat,.113*seat,.137*seat,-.004],
    [.711,.145*avg(waist,seat),.11*seat,.11*seat],[1.012,.121*waist,.099*waist,.094*waist]
  ]),caps:[1,.49],feather:.026*k};
  bones.trunk={from:"waist",to:"sternum",profile:profile([
    [.011,.124*waist,.095*waist,.094*waist],
    [.134,.117*waist,.095*waist,.083*waist,.004],
    [.359,.129*avg(waist,chest),.104*avg(waist,chest),.091,.003],
    [.518,.14*chest,.113*chest,.097],
    [.686,.159*chest,.143*chest,.103,-.001],
    [.808,.159*chest,.129*chest,.113,-.005],
    [.953,(shoulderW-.012)*Math.sqrt(chest),.095*chest,.108,-.004],
    [1.029,shoulderW,.081,.082,-.001],[1.077,shoulderW*.82,.07,.066],
    [1.144,.068,.061,.054,.006],[1.15,.057,.058,.051,.006]
  ]),caps:[.32,.3],feather:.029*k};
  for(const side of ["left","right"]){
    const sign=side==="left"?1:-1;
    const hip=rest[side+"Hip"]=[sign*hips*.5,0,0] as V;
    const shoulder=rest[side+"Shoulder"]=[sign*shoulders*.5,.508*k,0] as V;
    const d:V=[sign*.56,-Math.sqrt(1-.56**2),0],l:V=[sign*.136,-Math.sqrt(1-.136**2),0];
    const knee=rest[side+"Knee"]=move(hip,l,leg[0]);
    const elbow=rest[side+"Elbow"]=move(shoulder,d,arm[0]);
    rest[side+"Ankle"]=move(knee,l,leg[1]);
    rest[side+"Wrist"]=move(elbow,d,arm[1]);
    bones[side+"Sleeve"]={from:side+"Shoulder",to:side+"Elbow",joins:["trunk"],feather:.022*k,
      profile:profile([[0,.05,.058,.064],[.157,.057,.064,.068],[.363,.049,.052,.062],
        [.558,.044,.057,.053],[.826,.037,.04,.044],[1,.038,.035,.041,-.002]],arms),caps:[.83,1]};
    bones[side+"Cuff"]={from:side+"Elbow",to:side+"Wrist",caps:[.84,.35],feather:.013*k,
      profile:profile([[0,.037,.034,.041,-.002],[.206,.044,.049,.044,.002],[.379,.043,.049,.04,.003],
        [.712,.031,.033,.026,.001],[.921,.027,.023,.022],[.975,.028,.022,.022],[1,.027,.021,.02]],arms)};
    bones[side+"Thigh"]={from:side+"Hip",to:side+"Knee",joins:["pelvis"],feather:.021*k,
      profile:profile([[0,.081,.089,.112,-.009],[.163,.09,.099,.121,-.011],
        [.296,.085,.106,.092,-.002],[.491,.075,.102,.077,.002],[.71,.062,.078,.061,.005],
        [.858,.061,.065,.056,.005],[1,.055,.064,.055,.002]],legs)};
    bones[side+"Shin"]={from:side+"Knee",to:side+"Ankle",feather:.015*k,
      profile:profile([[0,.053,.065,.052,.002],[.182,.051,.048,.055,-.003],
        [.347,.056,.043,.076,-.003],[.495,.053,.04,.071,-.004],[.697,.039,.032,.051,-.002],
        [.817,.031,.028,.038],[.951,.032,.029,.038],[1,.033,.03,.036]],legs),caps:[.94,.58]};
  }
  const rig=volumeRig({rest,bones,cell:fit.cell??.011*k,blend:.038*k,
    strokes:fit.strokes,correct:fit.correct,
    detail:fit.detail?(p,_u,_v,n)=>fit.detail!(p,n):undefined});
  function pose(t:number):VolumePose{
    const {joints,frames}=performance.pose(t);
    const turn:Record<string,Rotation>={pelvis:frames.hips.rotation,trunk:frames.chest.rotation};
    for(const side of ["left","right"]){
      turn[side+"Sleeve"]=turn[side+"Cuff"]=frames.chest.rotation;
      turn[side+"Thigh"]=turn[side+"Shin"]=frames.hips.rotation;
    }
    return {joints,turn};
  }
  const part=(style:ModelStyle,name=performance.name+"Suit")=>rig.part(name,pose,style);
  return {rig,rest,bones,pose,part,at:(time:number)=>rig.at(pose,time)};
}

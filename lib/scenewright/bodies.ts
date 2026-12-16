/** A dressable performer driven by actor().perform(). All parts share the
 * same joint table. Use the same markers when you place a prop or garment. */
import {portrait,type Portrait} from "scenewright/portrait";
import {sculptPatch,sculpt,type Section} from "scenewright/sculpt";
import {solidOf,ellipsoid,capsule,subtract,union,type Solid} from "scenewright/solid";
import type {Patch,SurfacePart} from "scenewright/surfaces";
import {fromMesh} from "scenewright/models";
import {rgb} from "scenewright";
import type {Performance} from "scenewright/actor";
import {bodysuit,type Tailoring} from "scenewright/tailor";

export interface FigureLook {
  /** A clothed character or an anatomical study with segmented bones. */
  mode?:"suit"|"skeleton";
  /** One fitted skinned mesh. Set false for separate procedural limbs.
   * Hiding arms, legs or torso also switches to the segmented version. */
  fit?:false|Tailoring;
  face?:Omit<Portrait,"copies"|"name"|"place"|"scale">|false;
  suit?:string;
  skin?:string;
  bone?:string;
  shoes?:string;
  /** Optional close-up hands with full mesh skinning. Supply clip duration. */
  hands?:{duration:number;rate?:number;cell?:number;nails?:string};
  /** Omit built-in sections to attach clothes or custom mechanisms. */
  hide?:("torso"|"legs"|"arms"|"head"|"feet"|"hands")[];
  /** Change the finish of the active costume. */
  costume?:Partial<Pick<Patch,"color"|"roughness"|"sheen"|"metal"|"bump"|"coat"|"scatter"|"paintCode"|"paintSetup"|"anisotropy"|"anisotropyAngle"|"fiber">>;
}
const gauss=(x:number,c:number,r:number)=>Math.exp(-(((x-c)/r)**2));

// The cavities have a real rim, recess and back wall. A turning head exposes
// the zygomatic arches and the aperture from below and from either side.
function skull() {
  const upper:Solid[]=[
    ellipsoid([0,.048,-.021],[.073,.074,.092]),
    ellipsoid([0,.018,-.051],[.070,.067,.064]),
    ellipsoid([0,.031,.034],[.063,.057,.045]),
    ellipsoid([0,-.033,.037],[.052,.034,.044]),
    ellipsoid([0,-.057,.047],[.040,.015,.03]),
    capsule([0,.015,.074],[0,-.026,.091],.009)
  ];
  const sockets:Solid[]=[
    ellipsoid([0,-.033,.078],[.013,.017,.034]),
    ellipsoid([0,-.018,.089],[.007,.014,.035])
  ];
  for(const s of [-1,1]){
    upper.push(
      capsule([.013*s,.016,.074],[.05*s,.018,.059],.012),
      capsule([.059*s,.012,.041],[.058*s,-.017,.054],.012),
      capsule([.056*s,-.018,.044],[.04*s,-.024,.064],.010),
      capsule([.06*s,-.019,.048],[.067*s,-.021,-.005],.007),
      capsule([.067*s,-.021,-.005],[.053*s,-.019,-.044],.007),
      ellipsoid([.046*s,-.026,.048],[.016,.015,.018]),
      ellipsoid([.046*s,-.028,-.029],[.014,.025,.02]));
    sockets.push(
      ellipsoid([.032*s,-.002,.073],[.021,.019,.037]),
      ellipsoid([.04*s,-.003,.064],[.017,.015,.027]),
      ellipsoid([.064*s,-.007,.017],[.014,.016,.024]),
      ellipsoid([.032*s,-.041,.077],[.006,.005,.016]));
  }
  return fromMesh(sculpt({base:subtract(union(upper,{blend:.009}),sockets,{blend:.0026}),cell:.0027,
    detail:([x,y,z])=>.00026*Math.sin(204*x+21*y)*Math.cos(175*y-230*z)
      -.00069*gauss(x+.001*Math.sin(127*z),0,.0019)*gauss(y,.112,.024)}));
}

function pelvis(width:number) {
  const parts:Solid[]=[ellipsoid([0,.034,-.062],[.055,.066,.033]),
    capsule([-.024,-.05,.058],[.024,-.05,.058],.013)];
  const hollows:Solid[]=[];
  for(const a of [-1,1]){
    const x=width*.5*a;
    const rim=sculpt({sides:36,steps:3,sections:[
      [-.025,.022,.034,.03,x*.92,-.003],[-.002,.033,.055,.051,x*.91,-.011],
      [.031,.021,.079,.074,x*.94,-.017],[.064,.023,.089,.079,x*1.12,-.014],
      [.096,.026,.066,.068,x*1.175,-.033],[.116,.017,.036,.036,x*1.04,-.05],
      [.119,0,0,0,x*.97,-.051]
    ]});
    parts.push(solidOf(rim),
      capsule([x*.3,.064,-.068],[x,.046,-.069],.023),
      capsule([x*.95,.003,.012],[a*.021,-.042,.06],.016),
      capsule([x*.77,-.005,0],[x*.59,-.087,-.011],.019),
      capsule([x*.59,-.087,-.011],[a*.014,-.059,.055],.013));
    hollows.push(ellipsoid([x*.54,.089,.008],[.043,.067,.086]),
      ellipsoid([x*1.22,.002,.014],[.029,.02,.024]));
  }
  return fromMesh(sculpt({base:subtract(union(parts,{blend:.014}),hollows,{blend:.005}),cell:.004}));
}

/** Combine a rig and a selection of procedural parts into a single SurfacePart.
 * const act=actor().perform("solo",t=>({leftFoot:[.1,0,0],rightFoot:[-.1,0,0]}));
 * const s=surfaces({parts:[figure(act,{suit:"#034336"})]});
 * In WGSL, solo(t).leftKnee is a world position. soloHead(p,t) places a
 * head accessory. Use act.pose(t).joints for CPU markers and act.check as
 * a rehearsal sample for locked targets. Only the rig enforces length.
 * Measure visible surfaces, floor clearance and self-contact separately. */
export function figure(performance:Performance,look:FigureLook={}):SurfacePart {
  const {name,rig,dims}=performance;
  const {k}=dims;
  const {mode="suit",hide=[],suit="#1b3448",skin="#bd7d5c",bone="#cebe9d",shoes="#201e23"}=look;
  const skeleton=mode==="skeleton";
  const patches:Record<string,Patch>={};
  const sub:SurfacePart[]=[rig];
  const n=(x:number)=>x.toExponential(9);
  const scope=(s:string)=>s.replaceAll("Ax",name);
  const put=(key:string,part:Patch)=>{
    const p={...part};
    for(const action of ["position","color","bump","metal","roughness","scatter","sheen","coat","emission"] as const){
      const v=part[action];if(typeof v==="string")Object.assign(p,{[action]:scope(v)});
    }
    patches[name+key]=p;
  };
  const outfit={color:suit,roughness:.54,sheen:.34,fiber:1,...look.costume};
  const fitted=!skeleton&&look.fit!==false&&!hide.some(item=>["torso","arms","legs"].includes(item));
  if(fitted)sub.push(bodysuit(performance,look.fit||{}).part(outfit));
  const pores="(vec2f(swNoise(vec2f(u*180.,v*70.)),swNoise(vec2f(u*170.+8.,v*90.-4.)))-.5)*.114";
  const mineral=bone.startsWith("#")?"vec3f("+rgb(bone).map(n).join(",")+")":"("+bone+")";
  const ivory={color:mineral+"*(.9+.12*swNoise(vec2f(u,v)*12.)+.08*swNoise(vec2f(u,v)*69.))",
    roughness:.56,scatter:.28,bump:pores};
  const flesh={color:skin,roughness:.54,scatter:.78,bump:pores};
  const code=scope(`
    const AxUnit=${n(k)};
    fn AxHead(p:vec3f,t:f32)->vec3f{
      let m=Ax(t);
      return m.head+p.x*m.headX+p.y*m.headY+p.z*m.headZ;
    }
    fn AxTorso(p:vec3f,t:f32)->vec3f{
      let m=Ax(t);
      let h=smoothstep(.06,.34,p.y);
      let local=m.hips+(p.x*m.hipsX+p.y*m.hipsY+p.z*m.hipsZ)*AxUnit;
      let upper=m.waist+(p.x*m.chestX+(p.y-.135)*m.chestY+p.z*m.chestZ)*AxUnit;
      return mix(local,upper,h);
    }
    fn AxStation(u:f32,v:f32,a:vec3f,b:vec3f,c:vec3f,r:f32)->vec3f{
      let d=swSafe(b-a);let e=swSafe(c-b);
      let turn=swSafe(cross(d,e));
      let along=swSafe(mix(d,e,smoothstep(.43,.57,v)));
      let left=swSafe(cross(turn,along));
      let q=mix(a,b,min(v*2.,1.))+max(0.,v*2.-1.)*(c-b);
      let s=q+.009*(e-d)*(1.-smoothstep(0.,.085,abs(v-.5)))*AxUnit-
        .91*d*r*AxUnit*(1.-smoothstep(0.,.12,v))+.32*e*r*AxUnit*smoothstep(.96,1.,v);
      let angle=TAU*u;
      let cap=sqrt(max(0.,1.-pow(max(0.,1.-v/.104),2.)))*(1.-smoothstep(.979,1.,v));
      return s+AxUnit*r*cap*(cos(angle)*turn+sin(angle)*left);
    }
    fn AxBell(d:f32,c:f32,w:f32)->f32{let x=(d-c)/w;return exp(-x*x);}
    fn AxSleeve(v:f32)->f32{
      return .036+.023*AxBell(v,.12,.18)+.01*AxBell(v,.35,.18)+
        .012*AxBell(v,.649,.118)-.012*smoothstep(.71,1.,v);
    }
    fn AxLeg(v:f32)->f32{
      return .054+.044*AxBell(v,.13,.23)+.008*AxBell(v,.42,.15)+
        .015*AxBell(v,.675,.111)-.018*smoothstep(.69,1.,v);
    }
    fn AxOs(u:f32,v:f32,a:vec3f,b:vec3f,r:f32)->vec3f{
      let h=1.+.78*AxBell(v,.08,.10)+.64*AxBell(v,.92,.09)-.154*AxBell(v,.58,.18);
      let joint=1.+.125*cos(2.*TAU*u)*max(AxBell(v,.09,.09),AxBell(v,.92,.11));
      let d=swSafe(b-a);
      let q=mix(a,b,v)+d*(smoothstep(.89,1.,v)-1.+smoothstep(0.,.11,v))*r*.65;
      return q+swRing(u,d)*h*r*joint*sqrt(max(0.,1.-pow(abs(v*2.-1.),13.)));
    }
    fn AxShoe(u:f32,v:f32)->vec3f{
      let a=TAU*u;
      let w=smoothstep(0.,1./6.,v)*sqrt(max(0.,1.-pow(max(0.,v-.3)/.7,2.)));
      let h=max(0.,v-1./6.)*1.2;
      let z=.0595+.1125*sin(a)*w;
      return AxUnit*vec3f(.052*cos(a)*w,-.075+h*(.102-.064*smoothstep(.0,.139,z)),z-.078*h*h*h);
    }
    fn AxRibPath(v:f32,i:u32)->vec3f{
      let k=f32(i/2u);
      let j=k/11.;
      let side=select(-1.,1.,i%2u==1u);
      let arc=select(select(.97,1.76,k>0.),3.12-.23*(1.-smoothstep(2.,6.,k)),k>=2.);
      let a=arc*v;
      let r=.102+.038*sin(PI*j)-.04*smoothstep(.62,1.,j);
      let x=side*(r*sin(a)+.010*(1.-v));
      let y=.218+.024*k;
      let z=-.045-.042*sin(PI*y/.57)+.024*sin(2.*PI*y/.57);
      let tip=.091-.032*smoothstep(.76,1.,j);
      let drop=.045+.04*sin(PI*j);
      return vec3f(x,y-drop*sin(a*.94)+.014*smoothstep(1.94,3.1,a),
        mix(z,tip,.5-.5*cos(a))-.012*sin(2.*a));
    }
    fn AxRib(u:f32,v:f32,i:u32,t:f32)->vec3f{
      let center=AxRibPath(v,i);
      let tangent=swSafe(AxRibPath(v+.004,i)-AxRibPath(v-.004,i));
      let binormal=swSafe(cross(tangent,vec3f(0,1,0)));
      let normal=cross(binormal,tangent);
      let r=(1.+.38*AxBell(v,.07,.05)+.23*AxBell(v,.89,.13))*(1.-.37*smoothstep(.94,1.,v));
      return AxTorso(center+r*(normal*.0078*cos(u*TAU)+binormal*.0043*sin(u*TAU)),t);
    }
    fn AxVertebra(u:f32,v:f32,i:u32,t:f32)->vec3f{
      let m=Ax(t);
      let f=f32(i)/23.;let y=.013+.552*f;
      let z=-.045-.042*sin(PI*f)+.024*sin(2.*PI*f);
      let p=swBall(u,v,vec3f(0.,y,z),vec3f(.027-.008*f,.016,.028-.008*f));
      let over=smoothstep(.72,1.,f);
      return mix(AxTorso(p,t),m.neck+AxUnit*(p.x*m.chestX+(p.y-.57)*m.chestY+(p.z+.044)*m.chestZ),over);
    }
    fn AxJaw(p:vec3f,t:f32)->vec3f{
      let a=Ax(t).jawOpen.x;
      let pivot=vec3f(0.,-.037,.0);
      let d=p-pivot;
      return AxHead((pivot+vec3f(d.x,d.y*cos(a)-d.z*sin(a),d.y*sin(a)+d.z*cos(a)))*AxUnit,t);
    }
  `);
  if(!hide.includes("torso")){
    if(!skeleton){
      if(!fitted){
        const profile:Section[]=[
        [-.103,0,0],[-.074,.117,.097],[-.025,.15,.122],[.066,.157,.111],
        [.186,.111,.087],[.245,.119,.094],[.326,.138,.108],[.389,.159,.125],
        [.453,.162,.109],[.486,dims.shoulders*.519/k,.099],[.514,.183,.083],
        [.54,.128,.069],[.569,.061,.056],[.58,0,0]
      ];
      const shirt=sculptPatch({sections:profile,sides:84,steps:5,
        detail:([x,y,z])=>.0021*Math.cos(180*y+27*x)*gauss(y,.167,.065)+.0026*Math.exp(-((x/.012)**2))*gauss(z,.08,.06)});
        put("Torso",{...shirt,...outfit,position:"AxTorso(p,t)"});
      }
      put("Neck",{...flesh,cells:[40,8],wrapU:true,
        position:"swRod(u,v,Ax(t).sternum,Ax(t).head-.035*AxUnit*Ax(t).headY,(.048+.012*(1.-v))*AxUnit)"});
    }else{
      put("Spine",{...ivory,copies:24,cells:[18,10],wrapU:true,position:"AxVertebra(u,v,i,t)"});
      put("Cervical",{...ivory,cells:[20,28],wrapU:true,
        position:"swCapsule(u,v,Ax(t).neck-.05*AxUnit*Ax(t).chestY,AxHead(vec3f(0.,-.047,-.034)*AxUnit,t),AxUnit*(.015+.003*cos(v*TAU*5.)))"});
      put("Ribs",{...ivory,copies:24,cells:[10,40],wrapU:true,position:"AxRib(u,v,i,t)"});
      put("Breastbone",{...ivory,cells:[24,24],wrapU:true,position:"AxTorso(swBall(u,v,vec3f(0.,.351,.084),vec3f(.018,.112,.011)),t)"});
      put("Pelvis",{...pelvis(dims.hips/k),...ivory,position:"AxTorso(p,t)"});
      put("CostalArch",{...ivory,copies:2,cells:[14,24],wrapU:true,
        position:"AxTorso(swCapsule(u,v,vec3f(0.,.338,.094),vec3f(select(-.042,.042,i==1u),.258,.084),.008),t)"});
      put("Spines",{...ivory,copies:21,cells:[10,10],wrapU:true,
        position:"swCapsule(u,v,AxVertebra(.75,.5,i,t),AxVertebra(.75,.5,i,t)-(.029*Ax(t).chestZ+.011*Ax(t).chestY)*AxUnit,.007*AxUnit)"});
    }
  }
  if(!hide.includes("head")){
    if(!skeleton){
      if(look.face!==false)sub.push(portrait({detail:"medium",skin,...look.face,scale:k,name:name+"Face",place:name+"Head(p,t)"}));
    }else{
      const eyeCavity="length((abs(p.xy)-vec2f(.033,.0))/vec2f(.023,.021))";
      const noseCavity="length((p.xy-vec2f(0.,-.028))/vec2f(.012,.022))";
      const shade="(1.-.93*(1.-smoothstep(.54,1.09,min("+eyeCavity+","+noseCavity+")))*(1.-smoothstep(.045,.07,p.z))*smoothstep(.003,.026,p.z))";
      put("Skull",{...skull(),...ivory,position:"AxHead(p*AxUnit,t)",
        color:mineral+"*"+shade+"*(.87+.22*swNoise(p.xy*211.)+.084*swNoise(p.yz*53.))",
        bump:"(vec2f(swNoise(p.xy*182.),swNoise(p.yz*156.))-.5)*.13"});
      put("Jaw",{...ivory,cells:[14,64],wrapU:true,
        position:"AxJaw(vec3f(.051*sin((v-.5)*3.56),-.089+.048*pow(abs(v-.5)*2.,7.),.013+.06*cos((v-.5)*3.53))+.01*swRing(u,swSafe(vec3f(cos((v-.5)*3.56),0.,-sin((v-.5)*3.56)))),t)"});
      const teeth="swBall(u,v,vec3f(.036*sin((f32(i)-6.5)*.199),-.079,.036+.037*cos((f32(i)-6.5)*.199)),vec3f(.0039,.0064,.0052))";
      put("UpperTeeth",{...ivory,color:"#ede3c8",copies:14,cells:[10,8],wrapU:true,position:"AxHead(("+teeth+"+vec3f(0.,.011,0.))*AxUnit,t)"});
      put("LowerTeeth",{...ivory,color:"#e8dec6",copies:14,cells:[10,8],wrapU:true,position:"AxJaw("+teeth+",t)"});
    }
  }

  for(const side of ["left","right"] as const){
    const sign=side==="left"?1:-1;
    const axis=(part:string,q:string)=>
      "(Ax(t)."+side+part+"X*("+q+").x+Ax(t)."+side+part+"Y*("+q+").y+Ax(t)."+side+part+"Z*("+q+").z)";
    const pt=(s:string)=>"Ax(t)."+side+s;
    const base=side==="left"?"Left":"Right";
    const leg=[pt("Hip"),pt("Knee"),pt("Ankle")],arm=[pt("Shoulder"),pt("Elbow"),pt("Wrist")];
    function link(key:string,a:string,b:string,radius:number,slender=false){
      const r=n(radius*k);
      put(base+key,{...ivory,wrapU:true,cells:slender?[10,10]:[20,32],
        position:"AxOs(u,v,"+a+","+b+","+r+")"});
    }
    if(skeleton&&!hide.includes("torso")){
      const blade=(coords:string)=>arm[0]+"+"+axis("Blade","AxUnit*("+coords+")");
      const dx=n(sign);
      link("Clavicle","Ax(t).sternum+.039*AxUnit*"+pt("BladeZ"),blade("vec3f(0.,.009,.03)"),.0105);
      put(base+"Scapula",{...ivory,cells:[32,21],wrapU:true,
        position:blade("swBall(u,v,vec3f("+dx+"*(-.116+.048*v),-.081,-.096+.038*v),vec3f(.056*(.51+.66*v),.078,.012))")});
      const acromion=blade("vec3f("+dx+"*-.077,-.034,-.08)");
      link("BladeSpine",acromion,arm[0],.012);
      put(base+"Socket",{...ivory,cells:[24,18],wrapU:true,position:"swBall(u,v,"+arm[0]+",vec3f(.029*AxUnit))"});
    }
    if(!hide.includes("arms")){
      if(skeleton){
        link("Humerus",arm[0],arm[1],.016);
        link("Ulna",arm[1],arm[2],.0096);
        link("Radius",arm[1]+"+.019*AxUnit*"+pt("HandX"),arm[2]+"+.021*AxUnit*"+pt("HandX"),.0088);
        put(base+"ElbowJoint",{...ivory,cells:[18,14],wrapU:true,position:"swBall(u,v,"+arm[1]+",vec3f(.022*AxUnit))"});
      }else if(!fitted)put(base+"Arm",{...outfit,cells:[32,60],wrapU:true,
        position:"AxStation(u,v,"+arm.join(",")+",AxSleeve(v))"});
    }
    if(!hide.includes("legs")){
      if(skeleton){
        link("Femur",leg[0],leg[1],.024);
        link("Tibia",leg[1],leg[2],.019);
        link("Fibula",leg[1]+"+"+n(.033*sign*k)+"*Ax(t).hipsX",leg[2]+"+"+n(.027*sign*k)+"*"+pt("FootX"),.009);
        const kneecap="swSafe(("+leg[1]+"-"+leg[0]+")+("+leg[1]+"-"+leg[2]+"))";
        put(base+"Patella",{...ivory,cells:[18,12],wrapU:true,
          position:"swBall(u,v,"+leg[1]+"+.022*AxUnit*"+kneecap+",vec3f(.025*AxUnit))"});
      } else if(!fitted)put(base+"Leg",{...outfit,cells:[36,68],wrapU:true,
        position:"AxStation(u,v,"+leg.join(",")+",AxLeg(v))"});
    }
    if(!hide.includes("feet")){
      if(skeleton){
        const foot=(x:number,y:number,z:number)=>leg[2]+"+"+axis("Foot","vec3f("+[x,y,z].map(v=>n(v*k)).join(",")+")");
        put(base+"Heel",{...ivory,cells:[22,16],wrapU:true,
          position:"swBall(u,v,"+foot(0,-.042,-.018)+",vec3f(.04,.033,.035)*AxUnit)"});
        for(let a=0;a<5;a++){
          const x=(a-2)*.018*sign;
          const chain=["Base","Link0","Link1","Tip"].map(key=>pt("Toe"+a+key));
          const ball=chain[0];
          link("Arch"+a,foot(x*.76,-.036,-.005),ball,.008,true);
          for(let j=0;j<3;j++)link("Toe"+a+"Link"+j,chain[j],chain[j+1],(.0055-.00045*j)*(a===0?1.29:1),true);
        }
      }else {
        put(base+"Foot",{color:shoes,cells:[40,24],wrapU:true,roughness:.48,
          position:leg[2]+"+"+axis("Foot","AxShoe(u,v)")});
        put(base+"Boot",{color:shoes,cells:[32,12],wrapU:true,roughness:.39,
          position:"swBall(u,v,"+leg[2]+",vec3f(.041,.045,.045)*AxUnit)"});
      }
    }
    if(!hide.includes("hands")){
      if(look.hands&&!skeleton){
        const {duration,rate,cell,nails}=look.hands;
        const mesh=performance.hands[side].skin(t=>performance.pose(t).hands[side],{duration,rate,cell});
        sub.push(mesh.part(name+base+"Hand",{color:skin,nails}));
      }else{
        if(!skeleton){
          put(base+"Wrist",{...flesh,cells:[24,14],wrapU:true,
            position:"swCapsule(u,v,"+arm[2]+","+arm[2]+"+.032*AxUnit*"+pt("HandY")+",.018*AxUnit)"});
          put(base+"Palm",{...flesh,cells:[32,20],wrapU:true,
            position:arm[2]+"+"+axis("Hand","AxUnit*swBall(u,v,vec3f(0.,.056,0.),vec3f(.042,.061,.015))")});
        }
        for(const [which,digit] of ["Thumb","Index","Middle","Ring","Little"].entries()){
          const A=pt(digit+0);
          if(skeleton)link("Metacarpal"+which,arm[2],A,.0055,true);
          for(let j=0;j<3;j++){
            const a=pt(digit+j),b=pt(digit+(j===2?"Tip":String(j+1)));
            if(skeleton)link(digit+j,a,b,(.0043-.00035*j)*(which===0?1.3:1),true);
            else {
              const r=n((.0096-.001*j)*(which===0?1.18:which===4?.85:1)*k);
              put(base+digit+j,{...flesh,cells:[12,12],wrapU:true,
                position:"swCapsule(u,v,"+a+","+b+","+r+")"});
            }
          }
        }
      }
    }
  }
  for(const kit of sub)Object.assign(patches,kit.patches);
  return {code:sub.map(kit=>kit.code??"").join("\n")+"\n"+code,patches,
    bindings:()=>Object.assign({},...sub.map(kit=>kit.bindings?.()??{}))};
}

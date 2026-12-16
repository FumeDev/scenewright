/** An editable, procedural adult head for surfaces(). Chin is about 99 mm
 * below the eye line. Local +Y is up and +Z faces forward. Shape, pose,
 * illumination and delivery resolution all affect the result. */
import {rgb} from "scenewright";
import {sculptPatch,groom,type Section,type Stroke} from "scenewright/sculpt";
import type {Patch,SurfacePart} from "scenewright/surfaces";

type V=[number,number,number];
export interface Portrait {
  /** Letters and digits, starting with a letter. Unique for each part. */
  name?:string;
  /** WGSL expression taking local p (metres), i (head copy) and t (seconds)
   * to world space. e.g. "neckPose(p,i,t)" */
  place?:string;
  copies?:number;
  scale?:number;
  /** Skin, iris, lip and hair colours in sRGB. hair:false omits scalp and bun. */
  skin?:string;
  /** Skin diffusion length in local metres. 0 skips the extra screen pass. */
  diffusion?:number;
  iris?:string;
  lips?:string;
  hair?:string|false;
  bun?:boolean;
  /** Swept fringe, close crop, short coils or brushed back. With bun
   * the default is tied, otherwise swept. */
  cut?:"swept"|"crop"|"coils"|"tied";
  /** Strength of the eyebrows, as a fraction. Defaults to .64. */
  browDensity?:number;
  /** 0 open to 1 closed. Numbers or WGSL expressions in i,t. */
  blink?:number|string;
  /** Independent lid tension, brow elevation, lip separation and iris aperture.
   * Expressions take head copy i and time t. Fractions 0–1. */
  squint?:number|string;
  brows?:number|string;
  part?:number|string;
  pupil?:number|string;
  /** Surface pigmentation and line strength, 0–1. */
  freckles?:number;
  maturity?:number;
  /** Short facial hair coverage, 0–1. */
  stubble?:number;
  /** Direction of the main reflected softbox, in world space. */
  catchlight?:V;
  /** Positive switches the swept part toward +X. Range -1..1. */
  parting?:number;
  /** Additional flyaway density 0–1, close shots only. */
  flyaways?:number;
  /** 0 neutral to 1 raised cheeks and mouth. */
  smile?:number|string;
  /** Local XY fractions (±1) or a WGSL vec2f expression in i,t. */
  gaze?:[number,number]|string;
  /** World-space target or WGSL vec3f in i,t. Each eye aims separately.
   * Expects a rigid place transform. gaze then adds small local offsets. */
  lookAt?:V|string;
  /** Individual proportions, as multipliers of the base face, 0.8–1.2. */
  features?:{jaw?:number;eyes?:number;nose?:number;mouth?:number;cheeks?:number;chin?:number;lipFullness?:number;browHeight?:number;bridge?:number;eyeWidth?:number;eyeHeight?:number;forehead?:number;cheekWidth?:number;noseLength?:number};
  /** Rest-space custom strokes in metres, before eye, nose and lip shaping. */
  strokes?:Stroke[];
  /** Close includes individual brows, lashes and flyaways. All levels animate the eyes. */
  detail?:"close"|"medium"|"far";
}

const f=(n:number)=>{
  if(!Number.isFinite(n))throw Error("Expected a finite number");
  return n.toExponential(8);
};
const ink=(s:string)=>"vec3f("+rgb(s).map(f).join(",")+")";
function curve(c:string|number){
  if(typeof c==="string")return "("+c+")";
  if(!(c>=0&&c<=1))throw Error("Use a fraction from 0 to 1");
  return f(c);
}

/** Skull profile, jaw and forehead. Angles are measured around the vertical
 * axis, seam behind the ears. Facial relief uses the resulting rest surface. */
function skull(steps:number,sides:number,strokes:Stroke[],jaw:number,chin:number,forehead:number,cheekWidth:number) {
  const rings:Section[]=[
    [-99,0,0,0,0,52],[-98,10,10,12,0,51],[-95,20,20,25,0,49],
    [-91,28,29,26,0,44],[-85,37,40,32,0,35],[-78,45,49,36,0,26],
    [-70,52,58,42,0,16],[-60,57,66,50,0,8],[-49,61,71,65,0,4],
    [-38,64,73,83,0,1],[-29,67,74,95],[-20,69,74,101],[-12,70,73,103],
    [-6,70,72.8,104],[0,69.6,72.8,105],[6,69.2,73.3,106],[12,69.2,74,106],
    [24,70.4,75,106],[39,72,74,104],[55,72,71,99],[70,69,65,93],
    [83,66,58,84],[97,56,46,71],[108,42,33,55],[116,26,20,33,0,-5],
    [120,12,11,13,0,-9],[121,0,0,0,0,-10]
  ];
  return sculptPatch({sides,steps,strokes,sections:rings.map(([y,w,a,b=a,x=0,z=0])=>
    [(y+Math.min(0,y+68)*(chin-1)-.095*Math.max(0,y-32))/1000,
      w/1000*(1+(jaw-1)*Math.min(1,Math.max(0,(-36-y)/48))+
        .52*(forehead-1)*Math.min(1,Math.max(0,(y+9)/48))+
        .38*(cheekWidth-1)*Math.exp(-(((y+19)/21)**2))),
      a/1000,b/1000,x/1000,z/1000,2.2])});
}

/** Follow the sculpted skull. Hair bundles diverge on either side of a
 * part and fan sideways over the forehead, then back toward the nape. */
function crown(head:ReturnType<typeof skull>,sides:number,rings:number,part:number,cut:Cut) {
  const [nx,ny]=head.cells,rest:V[]=[];
  const clamp=(x:number)=>Math.min(1,Math.max(0,x));
  const g=(x:number)=>Math.exp(-x*x);
  for(let i=0;i<=sides;i++) {
    const u=i/sides,a=Math.PI*2*(u-.5);
    const front=clamp(Math.cos(a)*1.31);
    const short=cut==="crop",coils=cut==="coils";
    const hairline=-.053+.073*(.5+.5*Math.cos(a))+front*.043+
      .0024*Math.sin(5*a+.3)+.002*Math.sin(a*2)+.001*Math.sin(18*a)+.00045*Math.sin(39*a)-
      .003*g((a-.05)/.11)+(short ? .012:.006)*g((Math.abs(a)-.73)/.23)+
      (short ? .005:coils?-.008:0)*front+.004*g((a-part)/.09)+.015*g((Math.abs(a)-1.19)/.15)+.021*g((Math.abs(a)-1.69)/.19)-
      .014*g((Math.abs(a)-1.43)/.085);
    let row=0;
    const x=Math.min(nx-1,Math.floor(nx*u));
    const at=(r:number)=>{
      const j=r*(nx+1)+x,a=head.rest[j],b=head.rest[j+1];
      return a.map((z,k)=>z+(b[k]-z)*(nx*u-x)) as V;
    };
    while(row<ny-1&&at(row+1)[1]<hairline)row++;
    const edge=row+clamp((hairline-at(row)[1])/Math.max(.00001,at(row+1)[1]-at(row)[1]));
    for(let j=0;j<=rings;j++){
      const v=j/rings;
      const y=edge+(ny-edge)*v,k=Math.min(ny-1,Math.floor(y)),p=at(k),q=at(k+1);
      const h=p.map((z,c)=>z+(q[c]-z)*(y-k)) as V;
      const root=1-Math.exp(-v*11);
      const lift=clamp(h[1]/.112545);
      const path=a-Math.sin(a-part)*(.8*v+.17*Math.sin(v*Math.PI));
      const wave=.0018*Math.sin(13*path+.62*Math.cos(4*path))+.00073*Math.cos(31*path);
      const curl=.0024*(Math.cos(a*29+3*Math.sin(v*24))+Math.sin(v*43+Math.cos(a*17)));
      const volume=short ? .0045+(.004*front*lift+wave*.6)*(1-v):
        coils ? .014+(.003*lift+curl)*(1-v):.011+(.004*Math.cos(a*2+.9)+wave-.007*g((path-part)/.085))*(1-v);
      const scale=(root*volume-.00037*(1-root))*Math.sqrt(1-lift**2);
      h[0]+=Math.sin(a)*scale;
      h[2]+=Math.cos(a)*scale;
      h[1]+=lift*volume*root;
      rest[j*(sides+1)+i]=h;
    }
  }
  return {cells:[sides,rings] as [number,number],rest,wrapU:true};
}

type Cut=NonNullable<Portrait["cut"]>;
const rnd=(x:number)=>{const a=17437.473*Math.sin(x*78.233+.71);return a-Math.floor(a);};
const unit=(p:V)=>{const l=Math.hypot(...p)||1;return p.map(x=>x/l) as V;};
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const minus=(a:V,b:V)=>a.map((x,k)=>x-b[k]) as V;

// Tapered locks laid over the skull. An arched cross section gives each
// lock a changing anisotropic highlight as the head turns. The root and
// the part move together. Short curls use the same UV-aligned frame.
function locks(cap:ReturnType<typeof crown>,cut:Cut,part:number,fly:number,close:boolean,far:boolean){
  const [nx,ny]=cap.cells,rest:V[]=[];
  const coils=cut==="coils",crop=cut==="crop",tied=cut==="tied";
  const steps=far?6:close?16:10,sides=far?2:close?3:2;
  const count=coils?(far?36:close?544:152):(far?23:close?224:120);
  const fineRest:V[]=[];
  const side=part<0?-1:1;
  function sample(u:number,v:number){
    const x=(u-Math.floor(u))*nx,y=Math.min(.998,Math.max(0,v))*ny;
    const i=Math.floor(x),j=Math.floor(y),id=j*(nx+1)+i;
    const at=(k:number,d:number)=>cap.rest[k][d]*(i+1-x)+cap.rest[k+1][d]*(x-i);
    return [0,1,2].map(k=>(j+1-y)*at(id,k)+(y-j)*at(id+nx+1,k)) as V;
  }
  for(let i=0;i<count;i++){
    const h=(i+rnd(i+8))/count;
    const front=!tied&&!crop&&!coils&&h<.47;
    const fringe=front&&h<.34;
    const loose=rnd(i+46)**4*fly;
    const a=front?(fringe?h/.34:(h-.34)/.13):Math.PI*(h*2-1);
    const seed=front ? .5+(part+.24*(rnd(i+6)-.5))/(2*Math.PI):h;
    const fine=!far&&i%4===1;
    const width=(fine ? .00038:coils ? .00132:crop ? .00212:.00255)*(.4+.9*rnd(i+4))*(1-.68*loose);
    function path(t:number):V{
      if(front){
        const sign=fringe?-side:side;
        const begin=sample(seed,.09+.47*a+.19*rnd(i+17));
        const end=sample(.5+sign*(.029+.162*a+.032*(rnd(i+1)-.5)),.025+.112*rnd(i+7));
        end[1]-=(.009+.026*loose+.018*rnd(i+14));
        const wave=(.5-rnd(i+44))*.015;
        const c1:V=[begin[0]+sign*.018,.092+.034*a+wave,.081-.032*a];
        const c2:V=[end[0]+sign*.006,.036+.059*a+wave,.083-.034*a];
        const u=1-t;
        return begin.map((b,k)=>u*u*u*b+3*u*u*t*c1[k]+3*u*t*t*c2[k]+t*t*t*end[k]) as V;
      }
      const phase=rnd(i+37)*Math.PI*2;
      const v0=coils?(i%3===0?0:rnd(i+18)*.77):crop?rnd(i+18)*.71:0;
      const v=v0+t*(coils ? .18:crop ? .23:.38+.4*rnd(i+3));
      const angle=t*(coils?7.2:2.6)+phase;
      const u=(coils||crop||tied?h:(h-.47)/.53)+Math.sin(a-part)*t*(crop ? .015:coils ? .012:.063);
      const p=sample(u+(coils ? .012:.004)*Math.sin(angle),v+(coils ? .036:.012)*Math.cos(angle));
      const n=unit(p);
      const lift=(coils ? .0036:crop ? .0029:.003)*Math.sin(t*Math.PI)-.001+.004*loose*t-.0016*(1-t)**6;
      return p.map((x,k)=>x+n[k]*lift-(k===1 ? .0013*(1-t)*(1+loose):0)) as V;
    }
    const centers=Array.from({length:steps+1},(_,j)=>path(j/steps));
    const guides:{x:V;y:V;taper:number}[]=[];
    for(let j=0;j<=steps;j++){
      const v=j/steps,p=centers[j];
      const z=unit(minus(centers[Math.min(steps,j+1)],centers[Math.max(0,j-1)]));
      const x=unit(cross(z,unit(p))),y=cross(x,z);
      const taper=Math.pow(Math.max(0,1-v),.47)*(.1+1.29*Math.sin(v*Math.PI));
      guides.push({x,y,taper});
      for(let k=0;k<=sides;k++){
        const u=2*k/sides-1;
        rest.push(p.map((a,d)=>a+width*taper*(x[d]*u-y[d]*u*u*.33)) as V);
      }
    }
    // Fine secondary hairs inherit the lock's path and fan out at the
    // tips. The random seed is constant across frames and head copies.
    if(close)for(let k=0;k<(front?10:coils?2:3);k++){
      const id=i*13+k;
      const h=rnd(id+18.22)*2-1,rad=.00007+.00019*rnd(id+3.8);
      const lift=.00022+.00039*rnd(id+.02)+.0025*fly*rnd(id+2.17)**6;
      for(let j=0;j<=steps;j++){
        const {x,y,taper}=guides[j],v=j/steps;
        const w=h*width*taper+(.00076+.0027*fly)*Math.sin(v*4+id)*v;
        const d=(lift+.00021*Math.cos(id+v*5))*Math.sin(Math.PI*v)-.3*width*taper*h*h;
        for(const sign of [-1,1]){
          fineRest.push(centers[j].map((a,c)=>a+(w+sign*rad*(1-v))*x[c]+d*y[c]) as V);
        }
      }
    }
  }
  return {cells:[sides,steps] as [number,number],rest,copies:count,fineRest};

}

function comb(cap:ReturnType<typeof crown>,count:number,part:number,fly:number){
  const [nx,ny]=cap.cells;
  const rnd=(x:number)=>{const a=17437.473*Math.sin(x*78.233+.71);return a-Math.floor(a);};
  return groom({count,sides:3,steps:15,
    radius:(i,v)=>(.000061+.000105*rnd(i+59))*Math.pow(1-v,.46),
    path:(i,v)=>{
      const u0=(i+rnd(i))/count,a=2*Math.PI*(u0-.5);
      const loose=fly*rnd(i+95)**11;
      const s=v*(.24+rnd(i+17)*.69);
      const bundle=.8*s+.17*Math.sin(s*Math.PI);
      const u=u0+Math.sin(a-part)*bundle/(2*Math.PI)+
        (.012*Math.sin(a*16+.52)+.024*(rnd(i+28)-.5))*s+
        (.002+.018*loose)*Math.sin(8*s+4*rnd(i+25))*Math.sin(v*Math.PI);
      const x=nx*(u-Math.floor(u)),y=s*ny,ix=Math.floor(x),iy=Math.floor(y);
      const h=iy*(nx+1)+ix;
      const at=(j:number,k:number)=>cap.rest[j][k]*(1-x+ix)+cap.rest[j+1][k]*(x-ix);
      const point=[0,1,2].map(k=>at(h,k)*(1-y+iy)+at(h+nx+1,k)*(y-iy)) as V;
      const l=Math.hypot(...point);
      const fuzz=(.00072+.0011*rnd(i+45)+.016*loose)*Math.sin(Math.PI*v);
      const edge=((rnd(i+2)-.22)*.0042+.007*loose)*Math.exp(-s*13);
      return point.map((z,k)=>z+(fuzz+.00061)*z/l-(k===1?edge:0)) as V;
    }});
}
// Sample Z where a hair meets the sculpted front. Store the neutral anchor
// on the CPU, then animate the follicle with the same GPU relief as the skin.
function browRoots(head:ReturnType<typeof skull>,count:number,separation:number,span:number,height:number){
  const [nx,ny]=head.cells;
  const rest:V[]=[];
  const rnd=(x:number)=>{const a=5034.94*Math.sin(x*78.23+.31);return a-Math.floor(a);};
  const depth=(x:number,y:number)=>{
    const sample=(row:number)=>{
      const offset=row*(nx+1);
      let l=nx/4,r=nx*3/4;
      while(r-l>1){
        const m=Math.floor((l+r)/2);
        if(head.rest[offset+m][0]>x)r=m;
        else l=m;
      }
      const a=head.rest[offset+l],b=head.rest[offset+r];
      const t=Math.max(0,Math.min(1,(x-a[0])/Math.max(.000001,b[0]-a[0])));
      return [a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
    };
    let l=0,r=ny;
    while(r-l>1){
      const m=Math.floor((r+l)/2);
      if(sample(m)[0]>y)r=m;
      else l=m;
    }
    const a=sample(l),b=sample(r);
    return a[1]+(b[1]-a[1])*(y-a[0])/Math.max(.000001,b[0]-a[0]);
  };
  for(let k=0;k<count*2;k++) {
    const side=k<count?-1:1;
    const h=((k%count)+rnd(k))/count;
    const offset=(rnd(k+93)-.56)*(5.65-3.52*h);
    const length=1.2+3.7*rnd(k+11)+2.33*h;
    for(let j=0;j<=5;j++){
      const v=j/5;
      const dx=-17.85+h*33.75+length*v;
      const x=side*(separation+span*dx/13.8);
      const y=14.55*height+side*.55+1.28*Math.sin(.124*dx+.27)-.007*dx*dx+
        offset*(1-.48*v)+v*(1.9-3.67*h)+Math.sin(v*Math.PI)*(1.34-h)+.45*rnd(k+21);
      const z=depth(x*.001,y*.001)*1000;
      for(let u=0;u<=3;u++)rest.push([x,y,z]);
    }
  }
  return {cells:[3,5] as [number,number],wrapU:true,rest};
}

// Sample the same material lattice used for the face. Stubble roots inherit
// jaw opening, cheek lift and identity strokes before growing outwards.
function follicles(head:ReturnType<typeof skull>,density:number,mouth:number,nose:number){
  const [nx,ny]=head.cells,rest:V[]=[];
  const point=(x:number,y:number)=>{
    const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*(nx+1)+i;
    const l=head.rest;
    return l[k].map((d,m)=>d*(1-Math.max(a,b))+l[k+(a>b?1:nx+1)][m]*Math.abs(a-b)+
      l[k+nx+2][m]*Math.min(a,b)) as V;
  };
  const desired=Math.round(4200*density);
  for(let i=0;rest.length<desired*4&&i<desired*10;i++){
    const p=point(nx*(.245+.51*rnd(i+.112)),ny*(.023+.411*rnd(i+.213)));
    const x=Math.abs(p[0])*1000,y=p[1]*1000;
    const edge=Math.max(0,(x-27.)*.73);
    const beard=(-48-y+edge)/12;
    const lip=Math.hypot(x/(mouth*27),(y+59)/11);
    const noseGap=Math.hypot(x/15,(y+35*nose)/8.3);
    if(lip<1||noseGap<1.06||p[2]<.004||y < -95||beard<rnd(i+.41)*.6)continue;
    for(let k=0;k<4;k++)rest.push(p);
  }
  return {cells:[1,1] as [number,number],rest,copies:rest.length/4};
}

/** Returns a SurfacePart to combine with other rigs and props, e.g.
 * surfaces({parts:[portrait({place:"turnHead(p,t)",blink:"blink(t)"})],code}).
 * Use a different name for each head. Expression globals are scoped per part. */
export function portrait(opts:Portrait={}):SurfacePart {
  const {name="face",copies=1,place="p",scale=1,skin="#b87f65",lips,
    hair="#35231d",iris="#5a4331",blink=0,smile=0,gaze=[0,0],detail="close",bun=false}=opts;
  if(!/^[A-Za-z][A-Za-z0-9]*$/.test(name)||!(scale>0)||!Number.isFinite(scale)||!Number.isSafeInteger(copies)||copies<1)
    throw Error("Portrait needs a unique alphanumeric name, positive scale and copy count");
  const {jaw=1,eyes=1,nose=1,mouth=1,cheeks=1,chin=1,bridge=1,lipFullness=1,browHeight=1,eyeWidth=1,eyeHeight=1,forehead=1,cheekWidth=1,noseLength=1}=opts.features??{};
  const {brows=0,squint=0,part=0,pupil=.48,freckles=.19,browDensity=.64,maturity=.28,stubble=0,catchlight=[-.56,.42,.9],parting=.32,flyaways=.42}=opts;
  if(![freckles,browDensity,maturity,stubble,flyaways,Math.abs(parting)].every(x=>x>=0&&x<=1)||
     catchlight.length!==3||!catchlight.every(Number.isFinite)||Math.hypot(...catchlight)<1e-6||
     typeof gaze!=="string"&&(gaze.length!==2||!gaze.every(x=>x>=-1&&x<=1)))
    throw Error("Portrait: check gaze and parting (±1), catchlight direction and styling fractions (0–1)");
  if(![jaw,eyes,nose,mouth,cheeks,chin,bridge,lipFullness,browHeight,eyeWidth,eyeHeight,forehead,cheekWidth,noseLength].every(x=>x>=.8&&x<=1.2))throw Error("Facial proportions must be in 0.8–1.2");
  const cut=opts.cut??(bun?"tied":"swept");
  if(!["swept","crop","coils","tied"].includes(cut))throw Error("Unknown portrait haircut: "+cut);
  const close=detail==="close",far=detail==="far";
  const look=opts.lookAt;
  if(look!==undefined&&!(typeof look==="string"?look.trim():Array.isArray(look)&&look.length===3&&look.every(Number.isFinite)))
    throw Error("Portrait: lookAt needs a world XYZ or vec3f expression");
  const diffusion=(opts.diffusion??(close ? .00275:far?0:.0022))*scale;
  if(!(diffusion>=0&&Number.isFinite(diffusion)))throw Error("Expected nonnegative diffusion in metres");
  const body=skull(close?8:far?1:3,close?384:far?48:114,opts.strokes??[],jaw,chin,forehead,cheekWidth);
  const eyeSpan=13.8*eyeWidth*Math.sqrt(eyes);
  const separation=31.2*eyes;
  const hairInk=ink(hair||"#36201b");
  const lipInk=lips?ink(lips):"skin*vec3f(.76,.54,.647)+vec3f(.021,.002,.005)";
  const browInk=hairInk+"*vec3f(.38,.34,.32)";
  const white=f(Math.max(.36,Math.min(1,.38+rgb(skin)[0])));
  const browCount=194;
  const target=typeof look==="string"?look:look&&"vec3f("+look.map(f).join(",")+")";
  const eyeMotion=typeof gaze==="string"?gaze:"vec2f("+gaze.map(f).join(",")+")";
  const folliclesPatch=close&&stubble>0?follicles(body,stubble,mouth,1+(noseLength-1)*.65):undefined;
  const code=`
  fn PfSq(x:f32)->f32{return x*x;}
  fn PfPlace(local:vec3f,i:u32,t:f32)->vec3f{
    // Apply a small non-symmetric set of landmark offsets to all tissues
    // and their attachments together, before the rigid head pose.
    let w=local*1000.;
    let f=smoothstep(20.,57.,w.z)*(1.-smoothstep(-23.,-10.,w.y));
    let nose=exp(-PfSq((w.y+34.)/17.)-PfSq(w.x/15.));
    let cheek=exp(-PfSq((w.y+33.)/18.)-PfSq((w.x-28.)/23.));
    let lower=1.-smoothstep(-95.,-31.,w.y);
    let p=local*${f(scale)}+vec3f(-1.43*lower+.81*nose,
      .86*nose-.4*cheek+.022*w.x*lower,.88*cheek-.53*lower)*f*${f(scale*.001)};
    return ${place};
  }
  fn PfSmile(i:u32,t:f32)->f32{return clamp(${curve(smile)},0.,1.);}
  fn PfBlink(i:u32,t:f32)->f32{return clamp(${curve(blink)},0.,1.);}
  fn PfTension(i:u32,t:f32)->f32{return clamp(${curve(squint)},0.,1.);}
  fn PfLift(i:u32,t:f32)->f32{return clamp(${curve(brows)},0.,1.);}
  fn PfPart(i:u32,t:f32)->f32{return clamp(${curve(part)},0.,1.);}
  fn PfLook(i:u32,t:f32,a:f32)->vec2f{
    ${target?`
    let origin=PfPlace(vec3f(0.),i,t);
    let axisX=swSafe(PfPlace(vec3f(.04,0.,0.),i,t)-origin);
    let axisY=swSafe(PfPlace(vec3f(0.,.04,0.),i,t)-origin);
    let eye=PfPlace(vec3f(a*${f(.001*separation)},.00025,.0554),i,t);
    let ray=swSafe((${target})-eye);
    let aim=vec2f(dot(axisX,ray),dot(axisY,ray))*vec2f(2.09,3.25);`
      :"let aim=vec2f(0.);"}
    return clamp(aim+(${eyeMotion}),vec2f(-1.),vec2f(1.));
  }
  fn PfSpot(p:vec2f,c:vec2f,r:vec2f)->f32{
    let q=(p-c)/r;return exp(-dot(q,q));
  }
  // The medial canthus is h=-1 on both eyes. The two margins meet on
  // one curve during a blink. The lower lid participates in closure.
  fn PfLid(h:f32,a:f32,i:u32,t:f32)->vec2f{
    let shut=PfBlink(i,t);
    let smile=PfSmile(i,t);
    let squint=PfTension(i,t);
    let arch=pow(max(0.,1.-h*h),1.09)*${f(eyeHeight)};
    let tilt=.84*h-.19+.29*a-.37*exp(-PfSq((h+.85)/.14));
    let follow=PfLook(i,t,a).y;
    let bottom=tilt+arch*(-3.42-1.67*h+1.36*smile+1.92*squint+.55*follow);
    let top=tilt+arch*(4.69-1.98*h-.48*smile-1.72*squint+1.34*follow+.63*PfLift(i,t));
    let mid=bottom+.18*(top-bottom);
    return mix(vec2f(top,bottom),vec2f(mid),shut);
  }
  fn PfLens(dx:f32,y:f32,a:f32,i:u32,t:f32)->f32{
    let c=PfLook(i,t,a)*vec2f(a*5.6,3.6)+vec2f(-${f(target?0:.87)},.21+.29*a);
    // Move the aperture with the curved skull when changing eye spacing.
    let x=${f(separation)}+dx*${f(eyeSpan/13.8)};
    let recess=.0084*(PfSq(31.2+dx)-x*x);
    let q=vec2f(dx,y-.55);
    let r=length(vec2f(dx*${f(eyeSpan/13.8)}-c.x,y-c.y));
    return 67.4+recess-.183*dx-(.03+.00145*dx)*dx*dx-.033*PfSq(q.y)+.78*exp(-PfSq(r/4.7));
  }
  fn PfMouth(x:f32,s:f32)->vec3f{
    let a=sqrt(x*x+1.);
    let h=a/(${f(25.6*mouth)}*(1.+s*.135));
    let fade=pow(max(0.,1.-h*h),.72);
    let line=-59.4+.74*exp(-PfSq((a-6.)*.23))-.49*exp(-PfSq(a*.23))-.79*h*h-.27*sin(a*.45)+
      s*(7.92*h*h+1.36)+x*(.015+.029*s);
    return vec3f(line,${f(lipFullness)}*fade*(5.01+1.12*exp(-PfSq((a-5.)*.28))-.85*exp(-PfSq(a*.3))),
      ${f(lipFullness)}*fade*(6.83-.52*s));
  }
  fn PfOpening(x:f32,s:f32,i:u32,t:f32)->f32{
    return 4.82*PfPart(i,t)*(1.-smoothstep(.28,1.,abs(x)/(${f(23.8*mouth)}*(1.+s*.12))));
  }
  fn PfBrow(dx:f32,a:f32,i:u32,t:f32)->f32{
    return ${f(14.55*browHeight)}+a*.55+1.28*sin(.124*dx+.27)-.007*dx*dx+
      PfLift(i,t)*(5.-.1*dx)-PfTension(i,t)*(1.2-.056*dx);
  }
  fn PfFace(mm:vec3f,i:u32,t:f32)->vec3f{
    var q=mm;
    let s=PfSmile(i,t);
    let x=abs(q.x);let a=sign(q.x);let y=q.y;
    let m=vec2f(x,y);
    let front=smoothstep(3.,36.,q.z);
    if(front<=0.){return q;}
    let dx=(x-${f(separation)})*${f(13.8/eyeSpan)};
    let d=vec2f(dx,y);
    var z=q.z;
    // Malar pad, temporal hollow, broad lower cheek and orbital fat.
    let pad=PfSpot(m,vec2f(36.+2.*s,-28.+s*4.),vec2f(24.,23.));
    z+=${f(6.32*cheeks)}*pad*(1.+.19*s);
    z+=1.93*PfSpot(m,vec2f(46.,-17.),vec2f(21.,18.));
    z-=1.01*PfSpot(m,vec2f(49.,-46.),vec2f(18.,21.));
    z+=2.12*PfSpot(m,vec2f(32.,-55.),vec2f(21.,20.));
    z-=4.81*PfSpot(d,vec2f(.0,2.),vec2f(21.,13.5));
    z-=1.52*PfSpot(m,vec2f(56.,10.),vec2f(13.,19.));
    z+=2.1*PfSpot(m,vec2f(11.,14.),vec2f(10.,10.));
    z+=3.21*PfSpot(d,vec2f(.0,12.+PfLift(i,t)*2.),vec2f(19.,8.9));
    z+=1.46*PfSpot(d,vec2f(-1.,-7.3),vec2f(16.,6.1));
    let edge=PfLid(dx/13.8,a,i,t);
    let rim=max(y-edge.x,edge.y-y);
    let socket=exp(-PfSq(PfSq(max(0.,abs(dx)-9.)*.137))-
                   PfSq(PfSq(max(0.,rim)/6.96)));
    let cover=PfLens(dx-sign(dx)*max(0.,abs(dx)-12.)*smoothstep(12.,21.,abs(dx)),
      clamp(y,edge.y-1.8,edge.x+2.1),a,i,t)+mix(-.62,.78,smoothstep(-.9,1.41,rim));
    z=mix(z,cover,socket);
    let crease=y-edge.x-4.19+1.03*PfBlink(i,t)-.042*dx;
    z-=1.14*exp(-PfSq(crease*.74))*(1.-smoothstep(8.,15.5,abs(dx)))*(1.-.66*PfBlink(i,t));
    let trough=y+10.5+.33*dx-.015*dx*dx-s*2.3;
    z-=(.39+${f(.53*maturity)})*exp(-PfSq(trough*.37))*exp(-PfSq((dx+4.)/11.));
    z-=(.42+.34*s)*exp(-PfSq((y-edge.y+4.1+.06*dx)*.53))*(1.-smoothstep(6.,16.,abs(dx)));
    let nx=x/${f(nose)};
    let nose=vec2f(nx,y/${f(1+(noseLength-1)*.65)});
    // A descending dorsal ridge, paired alae and a columella below the tip.
    z+=(1.-socket)*${f(nose)}*(${f(11.9*bridge)}*PfSpot(nose,vec2f(0.,-13.),vec2f(8.76,25.))
      +12.46*PfSpot(nose,vec2f(0.,-31.4),vec2f(10.9,9.54))
      +8.9*PfSpot(nose,vec2f(11.43,-34.),vec2f(5.71,6.31))
      -3.27*PfSpot(nose,vec2f(8.8,-38.8),vec2f(4.23,2.35))
      +4.37*PfSpot(nose,vec2f(0.,-39.),vec2f(3.94,5.17))
      -1.45*PfSpot(nose,vec2f(17.,-34.),vec2f(2.1,5.5)));
    z+=.51*PfSpot(vec2f(sqrt(x*x+1.),y),vec2f(4.1,-47.8),vec2f(3.,7.));
    z-=.28*PfSpot(m,vec2f(0.,-48.),vec2f(3.4,7.));
    let lip=PfMouth(q.x,s);
    let h=y-lip.x+1.15*PfPart(i,t);
    let part=PfOpening(x,s,i,t);
    let size=select(lip.z,lip.y,h>0.);
    let width=smoothstep(0.,3.,size);
    let ridge=max(.0,abs(h)-part)/max(.12,size);
    z+=select(3.67,3.82,h>0.)*exp(-PfSq((ridge-.35)*1.72))*width;
    z-=1.74*(1.-smoothstep(.0,2.24,abs(h)-part))*width;
    z+=4.12*PfSpot(m,vec2f(0.,-56.),vec2f(28.,14.));
    z-=1.56*PfSpot(m,vec2f(0.,-71.),vec2f(16.,4.15));
    z+=3.07*PfSpot(m,vec2f(0.,-83.),vec2f(22.,10.));
    z-=2.13*PfSpot(m,vec2f(${f(25*mouth)}+s*3.,-60.+s*7.2),vec2f(3.91,3.55));
    let age=${f(maturity)};
    z-=age*1.44*PfSpot(m,vec2f(56.,31.),vec2f(19.,18.));
    z+=age*2.1*PfSpot(m,vec2f(40.,-66.),vec2f(14.,15.));
    z-=age*1.32*PfSpot(m,vec2f(28.,-67.),vec2f(4.5,11.));
    z-=age*.61*PfSpot(m,vec2f(6.1+a,19.),vec2f(1.61,9.));
    let fold=x-(${f(16*nose)}+(14.+3.5*s)*(1.-exp(-.061*max(0.,-y-35.))));
    z-=(.15+.64*s+${f(.86*maturity)})*exp(-PfSq(fold/2.37))*exp(-PfSq((y+47.)*.076));
    z+=(1.35+1.67*s)*exp(-PfSq((fold-5.)/6.3))*exp(-PfSq((y+47.)*.064));
    q.x+=a*front*(pad*s*1.54+age*1.45*PfSpot(m,vec2f(46.,-64.),vec2f(12.,16.)));
    q.y+=front*(s*2.32*PfSpot(m,vec2f(34.,-44.),vec2f(19.,24.))-
      age*1.27*PfSpot(m,vec2f(43.,-64.),vec2f(14.,21.)));
    q.y-=4.1*PfPart(i,t)*(1.-smoothstep(-86.,-64.,y))*front;
    q.z=mix(q.z,z,front);
    return q;
  }
  fn PfEye(u:f32,v:f32,j:u32,t:f32,band:i32)->vec3f{
    let i=j/2u;
    let a=select(-1.,1.,j%2u==1u);
    let h=2.*u-1.;let dx=h*13.8;
    let edge=PfLid(h,a,i,t);
    var y=mix(edge.y,edge.x,v);var dz=${f(far ? .94:close ? .14:.29)};
    if(band!=0){
      let height=select(2.5,3.54,band>0);
      y=select(edge.y,edge.x,band>0)+f32(band)*v*(.87+height*(1.-h*h));
      dz+=.05+select(1.02,1.19,band>0)*sin(v*PI)-v*v*.72;
    }
    let mm=vec3f((${f(separation)}+h*${f(eyeSpan)})*a,y,PfLens(dx,y,a,i,t)+dz);
    return PfPlace(mm*.001,i,t);
  }
  fn PfLash(u:f32,v:f32,k:u32,t:f32)->vec3f{
    let j=k/108u;let i=j/2u;let a=select(-1.,1.,j%2u==1u);
    let rnd=swHash(vec2f(f32(k),.41));
    let low=k%108u>=72u;
    let h=select((f32(k%108u)+rnd)*.0246-.824,(f32(k%36u)+rnd)*.039-.52,low);
    let dx=h*13.8;let shut=PfBlink(i,t);
    let lid=PfLid(h,a,i,t);
    let y=select(lid.x+.21,lid.y-.38,low);
    let base=vec3f((${f(separation)}+h*${f(eyeSpan)})*a,y,PfLens(dx,y,a,i,t)+.55);
    let span=select(3.51+1.6*h+1.75*rnd+1.28*(1.-h*h),1.96+.81*h+1.17*rnd,low);
    let q=base+vec3f(a*(.61*h+.17+.24*rnd),select(-.05-.74*shut+v*.65,-.64-.3*v,low),1.-.24*v)*span*v;
    return PfPlace(.001*(q+select(.116,.076,low)*(1.-v)*vec3f(cos(TAU*u),sin(TAU*u),0.)),i,t);
  }
  fn PfIris(u:f32,v:f32,j:u32,t:f32,n:vec3f,view:vec3f)->vec4f{
    let i=j/2u;let h=2.*u-1.;
    let a=select(-1.,1.,j%2u==1u);
    let edge=PfLid(h,a,i,t);
    let dx=h*13.8;
    let y=mix(edge.y,edge.x,v);
    let ray=PfLook(i,t,a);
    let xy=vec2f((dx*${f(eyeSpan/13.8)}+${f(target?0:.87)})*a,y-.21-.29*a)-ray*vec2f(5.6,3.6);
    let r=length(xy);let angle=atan2(xy.y,xy.x+.000001);
    let flecks=swNoise(vec2f(angle*32.,r*.85));
    let fibre=.37+.58*swNoise(vec2f(angle*76.,r*.52))+.54*flecks;
    let rim=1.-smoothstep(4.4,5.93,r+.3*flecks);
    let pupil=1.39+1.8*clamp(${curve(pupil)},0.,1.);
    let pigment=${ink(iris)}*fibre*(.98-.25*xy.y/5.)+vec3f(.086,.036,.007)*(1.-smoothstep(pupil,pupil+2.*flecks+1.,r));
    let iris=mix(vec3f(.004,.003,.004),pigment*(.14+.65*rim),smoothstep(pupil-.15,pupil+.14,r));
    let corner=1.-smoothstep(.42,.97,abs(h));
    let white=mix(vec3f(.176,.082,.07),vec3f(.285,.269,.247),corner*.74+.12)*${white};
    let vessel=.14*pow(.5+.5*sin(y*4.2+swNoise(vec2f(dx*.39,y*.64))*6.),8.)*(1.-corner);
    let sclera=white*(1.-vec3f(0.,1.,.92)*vessel);
    let tear=1.-smoothstep(-.862,-.698,h+.073*sin(4.3*v));
    let eye=mix(mix(iris,sclera,smoothstep(5.57,6.16,r)),${ink(skin)}*vec3f(.83,.43,.48),tear);
    // Approximate reflection on a steeper, transparent corneal dome.
    // Its specular normal follows the head and gaze axis. Use
    // the geometric shell normal for the exposed sclera.
    let origin=PfPlace(vec3f(0.),i,t);
    let local=vec3f(ray*vec2f(.43,.29)+xy*.116,1.);
    let cornea=swSafe(PfPlace(.01*local,i,t)-origin);
    let reflected=reflect(-view,swSafe(mix(cornea,n,smoothstep(5.1,6.4,r))));
    let softbox=normalize(vec3f(${catchlight.map(f).join(",")}));
    let l=reflected-softbox;
    let fill=reflected-vec3f(.38,.65,.66);
    let glint=(exp(-dot(l,l)*112.)+.27*exp(-dot(l,l)*28.)+.45*exp(-dot(fill,fill)*162.))*
      smoothstep(0.,.14,v)*(1.-smoothstep(.8,1.,v));
    let shade=(1.-.78*smoothstep(.39,1.,v))*(.42+.58*smoothstep(.0,.21,v))*(.56+.44*corner);
    let water=.36*exp(-PfSq((v-.057)*32.))*corner*swNoise(vec2f(4.,dx));
    return vec4f(eye*shade+glint*vec3f(1.3,1.18,1.06)+water*.23,.05+1.95*glint+water);
  }
  // Pigment stays fixed in rest space. Match moving expression lines to
  // the relief, including both lips of the changing oral aperture.
  fn PfColor(p:vec3f,i:u32,t:f32)->vec4f{
    let mm=p*1000.;let m=vec2f(abs(mm.x),mm.y);
    let x=m.x;let y=m.y;let s=PfSmile(i,t);let a=sign(mm.x);
    let st=vec2f(mm.x+.35*mm.z,mm.y-.12*mm.z);
    let grain=swNoise(st*1.93);
    let tint=.47*swNoise(st*.16)+.29*swNoise(mm.yz*.47)+.24*swNoise(st*.057)-.5;
    let skin=${ink(skin)}*(.943+.114*grain+vec3f(.16,.26,.29)*tint);
    let rough=.59-.114*grain+.101*tint;
    if(mm.z<8.){return vec4f(skin,rough);}
    var base=skin;
    let dx=(x-${f(separation)})*${f(13.8/eyeSpan)};
    let d=vec2f(dx,y);
    let lid=PfLid(dx/13.8,a,i,t);
    let blush=PfSpot(m,vec2f(40.,-23.+3.*s),vec2f(25.,17.));
    base*=1.+vec3f(.038,-.131,-.104)*blush;
    // Random centres with space for a feathered edge inside each cell.
    let grid=mat2x2f(.32,.14,-.14,.32)*st+.32*vec2f(swNoise(st*.21),swNoise(st*.29));
    let id=floor(grid);
    let dotPos=fract(grid)-.218-.564*vec2f(swHash(id+.4),swHash(id+1.5));
    let speck=exp(-dot(dotPos,dotPos)*(24.+54.*swHash(id+.28)))*smoothstep(.56,.95,swHash(id+5.));
    base*=1.-${f(freckles)}*speck*(.29+.64*blush);
    let orbit=PfSpot(d,vec2f(-2.,4.),vec2f(20.,12.));
    base*=1.-vec3f(.17,.27,.245)*orbit;
    let gate=1.-smoothstep(10.,16.,abs(dx));
    let lash=exp(-PfSq((y-lid.x)*1.34));
    let fold=exp(-PfSq((y-lid.x-4.19+1.03*PfBlink(i,t)-.042*dx)*.7));
    base*=1.-gate*(.38*lash+.23*fold*(1.-.7*PfBlink(i,t)));
    base*=1.-vec3f(.15,.18,.134)*PfSpot(d,vec2f(-5.,-7.3),vec2f(14.,5.5));
    let crows=PfSpot(d,vec2f(18.,-.5),vec2f(6.,5.5));
    let age=${f(maturity)};
    base*=1.-age*crows*(.24+.28*s)*pow(.5+.5*cos((y-.21*dx)*2.34+.6*grain),5.);
    let arch=PfBrow(dx,a,i,t);
    let browFurrow=PfSpot(m,vec2f(16.,32.+3.*PfLift(i,t)),vec2f(25.,8.));
    let trough=y+10.5+.33*dx-.015*dx*dx-s*2.3;
    let wrinkles=exp(-PfSq((trough+.67*tint)*.54))*exp(-PfSq((dx+4.)*.103));
    base*=1.-(.083+.4*age)*wrinkles;
    base*=1.-age*.18*PfSpot(d,vec2f(-2.,-7.),vec2f(16.,6.));
    base*=1.-age*vec3f(.24,.29,.37)*smoothstep(.68,.91,swNoise(st*.68))*(.32+blush);
    base*=1.-age*(.08+.11*PfLift(i,t))*browFurrow*
      pow(.5+.5*cos(1.21*y+.105*x+.65*tint-1.47*PfLift(i,t)),6.);
    ${stubble ? `
    let beard=1.-smoothstep(-61.,-43.,y-.76*max(0.,x-27.));
    let moustache=PfSpot(m,vec2f(11.,-49.),vec2f(12.,5.));
    let shadow=max(beard,moustache)*(1.-PfSpot(m,vec2f(0.,-60.),vec2f(21.,11.)));
    let beardGrain=.62*swNoise(mm.xy*vec2f(2.96,1.44))+.38*swNoise(mm.zy*vec2f(2.11,1.14));
    base=mix(base,${hairInk},${f(stubble)}*shadow*(.31+.63*smoothstep(.38,.86,beardGrain)));` : ""}
    let stroke=sin(8.*dx-(3.+.16*dx+.012*dx*dx)*y+2.4*grain)*.5+.5;
    let brow=(1.-smoothstep(.96,4.56,abs(y-arch)+.62*stroke+.049*dx))*
      smoothstep(-19.,-12.,dx)*(1.-smoothstep(13.,22.,dx));
    base=mix(base,${browInk},brow*(.84+.16*stroke)*${f(1-(1-browDensity)**(close?1.64:2.5))});
    let nx=x/${f(nose)};
    let nostril=PfSpot(vec2f(nx,y/${f(1+(noseLength-1)*.65)}-.25*(nx-8.7)),vec2f(8.7,-39.01),vec2f(4.41,1.72));
    base*=1.-vec3f(.04,.19,.137)*PfSpot(vec2f(nx,y),vec2f(3.,-33.),vec2f(14.,8.));
    base=mix(base,vec3f(.017,.004,.003),smoothstep(.04,.8,nostril));
    let lip=PfMouth(mm.x,s);let q=y-lip.x+1.15*PfPart(i,t);
    let open=PfOpening(x,s,i,t);
    let dLip=abs(q)-open;
    let edge=dLip-select(lip.z,lip.y,q>0.);
    let mask=(1.-smoothstep(-1.53,2.38,edge+.72*grain))*smoothstep(.0,2.2,lip.y);
    let grooves=sin(5.*x-.033*x*q+swNoise(mm.xy*vec2f(.65,.16))*3.);
    let pigment=(${lipInk})*(.858+.174*grain+.061*grooves+.161*tanh(-q));
    base=mix(base,pigment,mask);
    let gap=(1.-smoothstep(-.29,1.43+.25*grain,dLip))*smoothstep(.0,1.01,lip.y);
    base*=1.-.23*PfSpot(m,vec2f(${f(24*mouth)}+2.4*s,-60.+7.*s),vec2f(3.6,2.04));
    let enamel=.82*mm.x;
    let teeth=smoothstep(1.4,3.2,open)*smoothstep(-.18,.36,q+.51+.11*cos(enamel))*
      (.86-.23*pow(.5+.5*cos(enamel),9.)-.18*smoothstep(8.,17.,x));
    base=mix(base,mix(vec3f(.021,.004,.004),vec3f(.51,.43,.36),teeth),gap);
    let faceLine=abs(x-(${f(16*nose)}+(14.+3.5*s)*(1.-exp(-.061*max(0.,-y-35.)))));
    let foldStain=(.035+.18*age+.067*s)*exp(-PfSq(faceLine/1.74)-PfSq((y+47.)*.063));
    base*=1.-foldStain;
    let tZone=PfSpot(m,vec2f(0.,-6.),vec2f(14.,36.));
    return vec4f(mix(skin,base,smoothstep(8.,32.,mm.z)),rough-.09*tZone+.026*mask+.192*gap);
  }
  fn PfHair(u:f32,v:f32,k:f32)->f32{
    let h=u+sin(TAU*u - ${f(parting)})*(.8*v+.17*sin(v*PI))/TAU;
    let wave=sin(TAU*h*k+.37*sin(113.*h));
    ${cut==="coils"?"let pen=vec2f(h*267.,v*159.);return .25+.52*swNoise(pen)+.68*swNoise(pen*.42);":"return .57+.117*wave+.64*swNoise(vec2f(h*1360.,v*4.));"}

  }
  // Parametric auricle in millimetres. W stores the local warm shadow
  // within the concha and scapha, so the tint tracks individual folds.
  fn PfAuricle(u:f32,v:f32)->vec4f{
    let ball=swBall(u,v,vec3f(0.),vec3f(1.));
    let y=ball.y*29.;
    let z=ball.z*(15.4+2.15*ball.y+1.7*exp(-PfSq((y-14.)*.12)));
    let d=vec2f(y,z);
    let r=length(vec2f((y-4.)/24.,z/15.2));
    let helix=exp(-PfSq((r-.93)*8.6))*smoothstep(-20.,-7.,y);
    let groove=exp(-PfSq((r-.75)*10.))*smoothstep(-17.,-4.,y);
    let concha=PfSpot(d,vec2f(-3.,2.),vec2f(10.,7.7));
    let antihelix=exp(-PfSq((z+7.7-.033*PfSq(y-3.))/2.83))*exp(-PfSq((y-1.)/14.));
    let fork=PfSpot(vec2f(y-.39*z,z),vec2f(9.,.1),vec2f(2.4,7.));
    let tragus=PfSpot(d,vec2f(-5.,9.2),vec2f(4.7,3.5));
    let notch=PfSpot(d,vec2f(-12.,7.),vec2f(3.2,4.));
    let relief=3.6*helix-1.66*groove+2.37*antihelix+2.4*fork-6.4*concha+3.67*tragus-2.72*notch;
    let outside=smoothstep(-.11,.24,ball.x);
    let x=69.+.109*y-.29*z+ball.x*(7.8-1.18*ball.y)+outside*relief;
    return vec4f(x,y-16.,z-.22*y-4.,outside*(.22*groove+.63*concha+.44*notch));
  }
  fn PfEar(u:f32,v:f32,j:u32,t:f32)->vec3f{
    let a=select(-1.,1.,j%2u==1u);
    let q=PfAuricle(u,v);
    return PfPlace(q.xyz*vec3f(a,1.,1.)*.001,j/2u,t);
  }
  ${folliclesPatch?.copies?`
  fn PfStubble(p:vec3f,u:f32,v:f32,k:u32,t:f32)->vec3f{
    let i=k/${folliclesPatch.copies}u;
    let root=PfFace(p*1000.,i,t);
    let hue=swHash(vec2f(f32(k),.45));
    let yaw=swHash(vec2f(f32(k),.81));
    let outward=swSafe(vec3f(root.x*.019,-.31-.74*yaw,.7));
    let width=swSafe(cross(vec3f(0.,1.,0.),outward));
    let d=outward*((.41+hue*.97)*v-.081)+width*(u-.5)*(.17-.14*v);
    return PfPlace(.001*(root+d),i,t);
  }`:""}
  fn PfBristle(p:vec3f,u:f32,v:f32,k:u32,t:f32)->vec3f{
    let j=k/${browCount}u;let i=j/2u;let a=sign(p.x);
    let dx=(abs(p.x)-${f(separation)})*${f(13.8/eyeSpan)};
    let lift=PfLift(i,t)*(5.-.1*dx)-PfTension(i,t)*(1.2-.056*dx);
    let anchor=PfFace(p+vec3f(0.,lift,.11*lift),i,t);
    let rnd=swHash(vec2f(f32(k),.73));
    let axis=swSafe(vec3f(a,-.05-.033*dx,-.6));
    let hair=swRing(u,axis)*(.051+.045*rnd)*${f(.25+1.03*browDensity)}*(1.-v);
    return PfPlace((anchor+hair+vec3f(0.,0.,.09+(.18+.38*rnd)*sin(PI*v)))*.001,i,t);
  }
  `;
  // Bind a unique WGSL scope to each portrait in a shared GPU program.
  const scope=(s:string)=>s.replace(/Pf([A-Z])/g,name+"_$1");
  const patches:Record<string,Patch>={};
  const add=(key:string,p:Patch)=>{
    const result={...p};
    for(const k of ["fiber","color","position","roughness","emission","bump","metal","sheen","scatter","coat","paintSetup","paintCode","anisotropy","anisotropyAngle"] as const){
      const value=p[k];if(typeof value==="string")Object.assign(result,{[k]:scope(value)});
    }
    patches[name+key]=result;
  };
  const pores="(vec2f(swNoise(p.xy*2600.),swNoise(p.yz*2850.))-.5)*.126";
  add("Skin",{...body,copies,position:"PfPlace(.001*PfFace(p*1000.,i,t),i,t)",
    paintSetup:"let dermis=PfColor(p,i,t);",color:"dermis.rgb",roughness:"dermis.a",scatter:.91,diffusion,bump:pores});
  add("Ears",{copies:2*copies,cells:far?[12,8]:close?[84,64]:[32,26],wrapU:true,position:"PfEar(u,v,i,t)",
    color:ink(skin)+"*vec3f(1.,.84,.81)*(1.-PfAuricle(u,v).w)",roughness:.58,scatter:.95,diffusion:diffusion*1.21});
  add("Eyes",{copies:2*copies,cells:close?[96,32]:far?[16,5]:[32,12],position:"PfEye(u,v,i,t,0)",
    paintSetup:"let pigment=PfIris(u,v,i,t,n,viewDir);",color:"pigment.rgb",emission:"pigment.w",roughness:.41,coat:.03});
  if(folliclesPatch?.copies)add("Stubble",{...folliclesPatch,copies:copies*folliclesPatch.copies,
    position:"PfStubble(p,u,v,i,t)",roughness:.83,fiber:.95,
    color:hairInk+"*(.61+.43*swHash(vec2f(f32(i),.32)))"});
  if(close&&browDensity>0)add("Brows",{...browRoots(body,browCount,separation,eyeSpan,browHeight),copies:2*browCount*copies,
    position:"PfBristle(p,u,v,i,t)",color:hairInk+"*(.66+.66*swHash(vec2f(f32(i),.53)))",roughness:.73});
  if(close)add("Lashes",{copies:216*copies,cells:[4,5],wrapU:true,
    position:"PfLash(u,v,i,t)",color:"#321b14",roughness:.73});
  for(const sign of [1,-1])add(sign>0?"UpperLid":"LowerLid",{
    copies:2*copies,cells:close?[96,15]:far?[16,3]:[32,6],position:`PfEye(u,v,i,t,${sign})`,scatter:.95,roughness:.65,diffusion:diffusion*.55,
    color:`${ink(skin)}*mix(${sign>0?"vec3f(.18,.12,.11)":"vec3f(.76,.43,.41)"},vec3f(.91,.76,.72),smoothstep(.04,.47,v))`});
  if(hair){
    const cap=crown(body,far?48:close?224:96,far?18:close?54:42,parting,cut);
    add("Hair",{...cap,copies,
      position:"PfPlace(p+swSafe(p)*.00045*(PfHair(u,v,62.)-.98),i,t)",
      paintSetup:"let roots=swNoise(vec2f(760.*u,8.*v));",
      color:`mix(${ink(skin)}*.73+${hairInk}*.16,${hairInk}*PfHair(u,v,99.),
        smoothstep(-.034,.094,v+.079*(roots-.43)+.031*(PfHair(u,v,123.)-.8)))`,
      anisotropy:.55,fiber:.84,roughness:.63,bump:"vec2f(.198*(PfHair(u,v,143.)-.8),0.)",sheen:.17});
    const tufts=locks(cap,cut,parting,flyaways,close,far);
    const fibers=tufts.fineRest.length/(2*(tufts.cells[1]+1));
    if(fibers)add("Loose",{cells:[1,tufts.cells[1]],rest:tufts.fineRest,copies:fibers*copies,
      position:`PfPlace(p,i/${fibers}u,t)`,color:hairInk+"*(.37+1.16*swHash(vec2f(f32(i),.79)))",
      roughness:.76,anisotropy:.71,fiber:.96,sheen:.11});
    add("Locks",{cells:tufts.cells,rest:tufts.rest,copies:tufts.copies*copies,
      position:`PfPlace(p,i/${tufts.copies}u,t)`,
      paintSetup:"let seed=f32(i);let strand=swNoise(vec2f(17.*u+seed*4.3,1.7*v+.03*seed));",
      color:hairInk+"*(.36+.83*strand+.44*swHash(vec2f(seed,.63)))",
      anisotropy:.85,fiber:.96,roughness:.71,sheen:.13,bump:"vec2f(.21*(strand-.5),.0)"});
    const strands=135+Math.floor(261*flyaways);
    if(close)add("Strands",{...comb(cap,strands,parting,flyaways),copies:strands*copies,
      position:`PfPlace(p,i/${strands}u,t)`,color:ink(hair)+"*(.51+swHash(vec2f(f32(i),.4)))",
      roughness:.86,fiber:.93,sheen:.05,anisotropy:.5});
    if(bun)add("Roll",{copies,cells:far?[24,14]:[84,64],wrapU:true,
      position:"PfPlace(swBall(u,v,vec3f(.005,.062,-.096),vec3f(.057,.053,.047)+.003*sin(v*PI)*sin(9.*TAU*u+16.*v)),i,t)",
      color:ink(hair)+"*PfHair(u+.27*v,v,52.)",roughness:.46,sheen:.24});
  }
  return {code:scope(code),patches};
}

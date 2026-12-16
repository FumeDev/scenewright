/** Continuous camera moves and optical finishing for linear HDR images and custom geometry. */
import {image, rgb, type Tex, type Signal} from "scenewright";
import {bloom} from "scenewright/std";
type Vec = [number,number,number];

export interface View {
  /** Camera and aim in world space. Y up. */
  eye:Vec;
  aim:Vec;
  /** Vertical field of view in degrees. */
  fov:number;
  /** Rotates around the viewing direction in degrees. */
  roll?:number;
}
export interface ShotKey extends View {
  time:number;
  /** Zero velocity through this key. Endpoint velocities are zero by default. */
  stop?:boolean;
}

function finite3(p:Vec) {return p?.length===3 && [...p].every(Number.isFinite);}
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const offset=(a:Vec,b:Vec):Vec=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const unit=(v:Vec):Vec=>{const d=Math.hypot(...v); if(!(d>1e-9)) throw Error("Camera needs distinct eye and aim, and up must not be parallel to view");
  return [v[0]/d,v[1]/d,v[2]/d];};
function axes(v:View,up:Vec){
  if (!finite3(v.eye)||!finite3(v.aim)||!finite3(up)||!(v.fov>0 && v.fov<179)||!Number.isFinite(v.roll??0))
    throw Error("Use finite eye, aim, up, roll and vertical fov between 0 and 179 degrees");
  const look=unit(offset(v.aim,v.eye)), x=unit(cross(look,unit(up))), y=cross(x,look);
  const angle=(v.roll??0)*Math.PI/180;
  const right=x.map((e,i)=>e*Math.cos(angle)+y[i]*Math.sin(angle)) as Vec;
  return {right,top:cross(right,look),look,lens:1/Math.tan(v.fov*Math.PI/360)};
}

/** Smooth, non-overshooting Hermite interpolation of eye, aim, fov and roll.
 * Intermediate keys carry velocity through the move. Insert keys around a subject
 * to curve around it. Choose a constant up perpendicular to an overhead shot.
 * project() returns pixel x, y and signed depth for rehearse/frameError. */
export function cameraPath(keys:readonly ShotKey[], up:Vec=[0,1,0]) {
  if (!keys.length) throw Error("cameraPath needs one or more ShotKeys");
  const samples=keys.map((k,i)=>{
    if(!Number.isFinite(k.time) || k.time<0 || (i && k.time<=keys[i-1].time)) throw Error("cameraPath needs increasing times in seconds");
    axes(k,up);
    return {t:k.time,stop:k.stop,v:[...k.eye,...k.aim,k.fov,k.roll??0]};
  });
  const tangent=samples.map((k,i)=>k.v.map((x,d)=>{
    if (!i || i===samples.length-1 || k.stop) return 0;
    const before=samples[i-1],after=samples[i+1],h=k.t-before.t,j=after.t-k.t;
    const a=(x-before.v[d])/h,b=(after.v[d]-x)/j;
    return a*b<=0?0:3*(h+j)/((2*j+h)/a+(j+2*h)/b);
  }));
  function at(t:number):View {
    if (!Number.isFinite(t)) throw Error("Check camera time");
    let i=0;
    while (i+1<samples.length && t>=samples[i+1].t) i++;
    const a=samples[i],b=samples[i+1];
    let v=a.v;
    if(b && t>a.t){
      const dt=b.t-a.t,u=(t-a.t)/dt;
      v=v.map((x,d)=>x+(b.v[d]-x)*u*u*(3-2*u)+dt*u*(1-u)*(tangent[i][d]*(1-u)-tangent[i+1][d]*u));
    }
    return {eye:[v[0],v[1],v[2]],aim:[v[3],v[4],v[5]],fov:v[6],roll:v[7]};
  }
  return {at, up, project:(t:number,point:Vec,size:[number,number]):Vec=>project(at(t),point,size,up)};
}

/** Pixel x,y and signed depth from the same lens used by surfaces(). */
export function project(view:View, point:Vec, size:[number,number], up:Vec=[0,1,0]):Vec {
  if(!finite3(point)||!size.every(v=>v>0&&Number.isFinite(v))) throw Error("Expected finite point and image size");
  const a=axes(view,up),p=offset(point,view.eye),z=dot(p,a.look);
  const s=a.lens*size[1]/(2*(z||1e-12));
  return [size[0]*.5+s*dot(p,a.right),size[1]*.5-s*dot(p,a.top),z];
}

/** Back the camera up along its viewing direction just enough to keep every
 * given subject sphere inside a fractional margin on all four sides. Rehearse
 * the resulting move. Changing the subjects abruptly can move the camera abruptly. */
export function keepInShot(view:View, subjects:readonly {at:Vec;radius?:number}[], options:{size:[number,number]; margin?:number; up?:Vec}) {
  const {size,margin=.08,up=[0,1,0]}=options;
  if(!subjects.length||!size.every(v=>v>0&&Number.isFinite(v))||!(margin>=0 && margin<.5)) throw Error("keepInShot needs subjects, image size and margin in [0,.5)");
  const {right,top,look,lens}=axes(view,up);
  const h=(1-margin*2)/lens,w=h*size[0]/size[1];
  let retreat=0;
  for(const {at,radius=0} of subjects){
    if(!finite3(at)||!Number.isFinite(radius)||radius<0) throw Error("Use finite subjects and nonnegative radii");
    const p=offset(at,view.eye),z=dot(p,look);
    retreat=Math.max(retreat,(Math.abs(dot(p,right))+radius*Math.hypot(1,w))/w-z,
      (Math.abs(dot(p,top))+radius*Math.hypot(1,h))/h-z,.001+radius-z);
  }
  return {...view,eye:view.eye.map((x,k)=>x-retreat*look[k]) as Vec,retreat};
}

/** Warm highlights, smooth bright rolloff, subtle halation, restrained vignette and
 * film grain. Supply an opaque linear HDR texture, before tonemap or gamma. For a
 * linear pass set finish:false on surfaces(). Exposure is a multiplier. */
export function finishFilm(src:Tex, options:{exposure?:Signal; glow?:number; grain?:number; vignette?:number; warmth?:number; black?:string}={}):Tex {
  const {exposure=1,glow=.12,grain=.008,vignette=.16,warmth=.28,black="#05060a"}=options;
  if (![glow,grain,vignette,warmth].every(Number.isFinite) || Math.min(glow,grain,vignette)<0) throw Error("Check finishFilm parameters");
  const plate=glow?bloom(src,{threshold:1.25,radius:.018,strength:glow}):src;
  return image(`
    var film_plate:texture_2d<f32>;
    struct Params { exposure:f32, grain:f32, edge:f32, warmth:f32, floor_color:vec3f }
    fn image(uv:vec2f,t:f32,p:Params)->vec4f{
      let a=sample(film_plate,uv);
      let d=uv*2.-1.;
      let s=max(a.rgb,vec3f(0.))*p.exposure*(1.-p.edge*smoothstep(.22,1.82,dot(d,d)));
      let base=aces(s);
      let l=luma(base);
      let tintShift=mix(vec3f(-.027,.003,.034),vec3f(.046,.009,-.036),smoothstep(.04,.85,l));
      let n=hash21(floor(uv*sw.resolution)+fract(t*14.13)*378.)-.5;
      let c=mix(vec3f(l),base,1.035)+tintShift*p.warmth*(.3+.7*l)+p.floor_color*(1.-l);
      return vec4f(clamp(c+vec3f(n*p.grain*(.23+sqrt(max(l,0.)))),vec3f(0.),vec3f(1.)),a.a);
    }`,{bind:{film_plate:plate},params:{exposure,grain,edge:vignette,warmth,floor_color:rgb(black)}});
}

/** Named rigid assemblies, manufactured parts and moving connections.
 * Right handed. Angles in radians. World units default to metres.
 * No runtime dependencies until surface(buffer). */
import type {Guard,GpuSurface} from "scenewright/rehearse";
import type {buffer} from "scenewright";
import type {Patch,SurfacePart} from "scenewright/surfaces";

type V=[number,number,number];
type P=[number,number];
type Signal<T>=T|((t:number)=>T);
type Style=Omit<Patch,"cells"|"rest"|"copies"|"wrapU"|"wrapV"|"position"|"mesh">;
type Paint=string|Style;
/** Point in world coordinates, a named part origin, "part.socket", or
 * ["part",x,y,z] for an arbitrary part-local point. */
export type Anchor=Signal<V>|string|readonly [string,number,number,number];

export interface HardwarePart {
  /** Position of pivot in the parent's frame. */
  at?:Signal<V>;
  /** The point in this part's drawing that maps to at. Default origin. */
  pivot?:V;
  /** Local spindle (+Z) and preferred local X expressed in the parent. */
  axis?:Signal<V>;
  right?:Signal<V>;
  /** Rotation about hinge, in radians. Hinge defaults to axis. */
  angle?:Signal<number>;
  hinge?:Signal<V>;
  sockets?:Record<string,V>;
  children?:Record<string,HardwarePart>;
  /** Repeat the geometry at local offsets. Children and sockets are
   * defined once in the common frame. */
  repeat?:readonly V[];
  /** Point the local X of each repeat outward, e.g. spokes or tick marks. */
  radial?:boolean;
  /** Use at most one primitive per part. Empty groups are legal. */
  box?:V;
  /** Counterclockwise convex XY outline and total extrusion depth. */
  plate?:{outline:readonly P[];depth:number};
  /** Outer radius and axial length. Add bore for a tube. */
  shaft?:P;
  /** Radius, local Z pairs from bottom to top. */
  turned?:readonly P[];
  /** External circumradius and total head height. Recessed hex drive. */
  bolt?:P;
  ball?:number;
  /** stage.Mesh, e.g. a solidMesh() result. Coordinates in author units. */
  mesh?:{vertices:readonly number[];indices:readonly number[];flat?:boolean};
  bore?:number;
  /** Plan-view corner fillet on a box or plate. */
  corner?:number;
  /** Axial edge chamfer radius. */
  bevel?:number;
  /** Number of actual grip ridges around a shaft. */
  knurl?:number;
  /** External teeth on a shaft. The shaft radius is the pitch radius. */
  teeth?:number;
  /** Cut a circumferential reveal at local Z on a shaft. */
  groove?:{z:number;width:number;depth:number};
  segments?:number;
  /** Palette key, hex color or full finish.*() result. Inherited. */
  paint?:Paint;
}
export interface Connector {
  from:Anchor;
  to:Anchor;
  /** Radius of rod or cable, half-width of bar, or spring wire radius. */
  radius:number;
  kind?:"rod"|"bar"|"piston"|"cable"|"spring";
  /** Out-of-plane pin direction for bars. Sag direction for cables.
   * World direction, projected perpendicular to the line of centers. */
  normal?:Signal<V>;
  /** End joint radius. Defaults to ball joints on a rod/piston and open
   * bearings on a bar. False disables sockets. */
  socket?:number|false;
  /** Inner bearing radius for bars. */
  bore?:number;
  /** Pin-to-pin length target. A bar defaults to the initial span.
   * Cables sag to this arc length, within discretization tolerance. */
  length?:number;
  /** Additional allowed pin span range. */
  range?:P;
  /** Cable midpoint droop, used only without length. */
  sag?:Signal<number>;
  /** Spring turns and centerline radius. */
  turns?:number;
  coil?:number;
  /** Piston barrel length. */
  barrel?:number;
  segments?:number;
  paint?:Paint;
  trim?:Paint;
}

export interface HardwareSpec {
  fps:number;
  duration:number;
  /** Patch and binding prefix. Supply different IDs for separate machines. */
  id?:string;
  /** Dimensions, pivots, anchors and pose outputs use these units.
   * A number specifies metres per author unit. Audits always return metres. */
  units?:"m"|"mm"|number;
  palette?:Record<string,Style|string>;
  parts:Record<string,HardwarePart>;
  links?:Record<string,Connector>;
  /** Optional checks between arbitrary moving anchors. No bounds means
   * coincidence. These are diagnostics, not an inverse kinematics solver. */
  mates?:Record<string,{a:Anchor;b:Anchor;distance?:number;range?:P}>;
}

const X:V=[1,0,0],Y:V=[0,1,0],Z:V=[0,0,1],O:V=[0,0,0],tau=2*Math.PI;
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,k:number):V=>[a[0]*k,a[1]*k,a[2]*k];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=(a:V)=>Math.sqrt(dot(a,a));
const dist=(a:V,b:V)=>length(sub(a,b));
const positive=(x:number)=>Number.isFinite(x)&&x>0;
function need(ok:boolean,msg:string):asserts ok {if(!ok)throw Error("hardware: "+msg);}
function vector(a:V,name:string) {
  need(a.length===3&&a.every(Number.isFinite),"invalid coordinates for "+name);
  return a;
}
function unit(a:V,name:string) {
  const s=length(a);
  need(Number.isFinite(s)&&s>1e-10,"zero or parallel axes on "+name);
  return mul(a,1/s);
}
function normal(z:V){
  return Math.abs(z[0])<.92?X:Y;
}
function rotate(p:V,n:V,a:number) {
  const c=Math.cos(a);
  return add(add(mul(p,c),mul(cross(n,p),Math.sin(a))),mul(n,(1-c)*dot(p,n)));
}
function value<T>(f:Signal<T>,t:number):T {return typeof f==="function"?(f as (t:number)=>T)(t):f;}
type Frame={o:V;x:V;y:V;z:V;span:number;sag:number};
const identity:Frame={o:O,x:X,y:Y,z:Z,span:0,sag:0};
const direction=(f:Frame,p:V)=>add(add(mul(f.x,p[0]),mul(f.y,p[1])),mul(f.z,p[2]));
const apply=(f:Frame,p:V)=>add(f.o,direction(f,p));
function partFrame(spec:HardwarePart,parent:Frame,t:number,name:string):Frame {
  const z=unit(value(spec.axis??Z,t),name);
  const y=unit(cross(z,value(spec.right??normal(z),t)),name);
  const x=cross(y,z);
  const theta=value(spec.angle??0,t);
  need(Number.isFinite(theta),"invalid angle on "+name);
  const axis=spec.hinge?unit(value(spec.hinge,t),name):z;
  const orient=(p:V)=>direction(parent,theta?rotate(p,axis,theta):p);
  const f={o:O,x:orient(x),y:orient(y),z:orient(z),span:0,sag:0};
  f.o=sub(apply(parent,vector(value(spec.at??O,t),name)),direction(f,spec.pivot??O));
  return f;
}

/** Offsets for a ring of fasteners or detail instances in the local XY plane. */
export function boltCircle(count:number,radius:number,z=0,angle=0):V[] {
  need(Number.isInteger(count)&&count>0&&count<=10000&&positive(radius)&&[z,angle].every(Number.isFinite),"invalid bolt circle");
  return Array.from({length:count},(_,i)=>[radius*Math.cos(angle+tau*i/count),radius*Math.sin(angle+tau*i/count),z]);
}

type Grid={rest:V[];cells:P;mesh?:Patch["mesh"]};
type Shape=Grid&{owner:number;label:string;style:Style;mode:number;scale:number;turns:number;patch:string;copy:number};
function grid(n:number,m:number,p:(u:number,v:number,j:number)=>V):Grid{
  need(Number.isInteger(n)&&n>=4&&n<=2048&&Number.isInteger(m)&&m>=1&&m<=4096&&n*m<=800000,"excessive or invalid grid");
  const rest:V[]=[];
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++)rest.push(p(i/n,j/m,j));
  return {rest,cells:[n,m]};
}
function sphere(radius:number,n:number) {
  need(positive(radius),"invalid ball radius");
  return grid(n,Math.ceil(n/2),(u,v)=>{
    const r=radius*Math.sin(Math.PI*v);
    return [r*Math.cos(tau*u),r*Math.sin(tau*u),-radius*Math.cos(Math.PI*v)];
  });
}
type Profile=[number,number,number?];
function lathe(rows:Profile[],n:number,modify?:(u:number,r:number,z:number,k:number)=>number) {
  return grid(n,rows.length-1,(u,_,j)=>{
    const [r,z,k=0]=rows[j],s=modify?modify(u,r,z,k):r;
    return [s*Math.cos(tau*u),s*Math.sin(tau*u),z];
  });
}
function shaft(r:number,h:number,n:number,p:Partial<HardwarePart>={},z=0){
  need(positive(r)&&positive(h),"invalid shaft dimensions");
  const bore=p.bore??0,grip=p.knurl??0,teeth=p.teeth??0;
  const ridge=grip?Math.min(.04*r,.29*tau*r/grip):0;
  const root=teeth?r*(1-2.25/teeth):r-ridge;
  const b=p.bevel??Math.min(.085*r,.18*h,(root-bore)*.22);
  need(Number.isFinite(b)&&b>=0&&b*2<h&&bore>=0&&bore+2*b<root,"shaft bore or bevel too large");
  need(Number.isInteger(grip)&&grip>=0&&(!grip||grip>=6)&&Number.isInteger(teeth)&&teeth>=0&&
    (!teeth||teeth>=6)&&!(grip&&teeth),"choose either knurl or teeth, at least six");
  const a=z-h/2,d=z+h/2;
  const rows:Profile[]=[[bore+b,a],[root-b,a,1]];
  if(b)rows.push([root-b*.293,a+.293*b,1],[root,a+b,1]);
  if(p.groove){
    const {z:mid,width:w,depth:k}=p.groove;
    need(positive(w)&&positive(k)&&mid-w/2>a+b&&mid+w/2<d-b&&k<root-bore,"invalid shaft groove");
    rows.push([root,mid-.5*w,1],[root-k,mid-.31*w],[root-k,mid+.31*w],[root,mid+.5*w,1]);
  }
  rows.push([root,d-b,1]);
  if(b)rows.push([root-.293*b,d-.293*b,1],[root-b,d,1]);
  rows.push([bore+b,d]);
  if(bore){
    if(b)rows.push([bore,d-b]);
    rows.push([bore,a+b]);
    if(b)rows.push([bore+b,a]);
  } else if(b){
    rows.unshift([0,a]);rows.push([0,d]);
  }
  return lathe(rows,teeth?teeth*12:grip?grip*4:n,(u,q,_,outer)=>{
    if(!outer)return q;
    if(grip)return q+ridge*(.5+.5*Math.cos(tau*u*grip));
    const phase=Math.abs(u*teeth-Math.round(u*teeth));
    return q+(teeth?r*4.25/teeth*Math.min(1,Math.max(0,(.385-phase)/.245)):0);
  });
}
function bolt(r:number,h:number){
  need(positive(r)&&positive(h),"invalid fastener dimensions");
  const b=Math.min(.15*r,.25*h),a=-h/2,d=h/2;
  const rows:Profile[]=[[0,a],[r-b,a],[r,a+b],[r,d-b],[r-.24*b,d-.3*b],[r-b,d],
    [.52*r,d,1],[.44*r,d-.08*h,1],[.44*r,d-.59*h,1],[.38*r,d-.67*h,1],[0,d-.67*h]];
  return lathe(rows,48,(u,q,_,hex)=>{
    const a=tau*u;
    return hex?q*Math.cos(Math.PI/6)/Math.cos(a-(Math.floor(6*u)+.5)*Math.PI/3):q;
  });
}

// Offset an arbitrary convex outline by its edge normals. Sweeping a
// quarter-circle at each end rounds the shoulder and continues the fillet.
function plate(points:readonly P[],depth:number,corner?:number,bevel?:number):Grid {
  need(points.length>=3&&points.length<=256&&positive(depth),"invalid plate");
  const m=points.length;
  let shortest=Infinity;
  const edges=points.map(([x,y],i):P=>{
    const [a,b]=points[(i+1)%m],r=Math.hypot(a-x,b-y);
    need(positive(r)&&points.every(([u,v])=>(a-x)*(v-y)-(b-y)*(u-x)>=-1e-12),"expected convex counterclockwise plate");
    shortest=Math.min(shortest,r);
    return [(a-x)/r,(b-y)/r];
  });
  const b=bevel??Math.min(.12*depth,.04*shortest,corner??Infinity);
  const c=corner??Math.max(b,Math.min(.25*depth,.12*shortest));
  need(c>=b&&b>=0&&Number.isFinite(c)&&2*b<depth,"invalid corner or bevel");
  const center:P=[points.reduce((s,p)=>s+p[0],0)/m,points.reduce((s,p)=>s+p[1],0)/m];
  const perimeter:P[]=[],out:P[]=[],starts:number[]=[];
  for(let j=0;j<m;j++){
    starts.push(perimeter.length);
    const [x,y]=points[j],[u,v]=edges[(j+m-1)%m],[a,d]=edges[j];
    const ca=a*u+d*v;
    need(ca>-.999999,"plate corner too sharp");
    const ox=x-(v+d)*c/(1+ca),oy=y+(u+a)*c/(1+ca);
    const start=Math.atan2(-u,v),arc=Math.acos(Math.min(1,ca)),steps=c?Math.max(1,Math.ceil(arc*4)):0;
    for(let k=0;k<=steps;k++){
      const theta=start+arc*k/(steps||1);
      perimeter.push([ox,oy]);out.push([Math.cos(theta),Math.sin(theta)]);
    }
  }
  for(let j=0;j<m;j++){
    const [u,v]=edges[j];
    const [x,y]=perimeter[starts[j]],[a,d]=perimeter[starts[(j+1)%m]];
    need((a-x)*u+(d-y)*v>=-1e-9,"corner radius consumes a plate edge");
  }
  const h=depth/2;
  const rows:P[]=b?[[0,-h],[c-b,-h],[c-.293*b,-h+.293*b],[c,-h+b],[c,h-b],[c-.293*b,h-.293*b],[c-b,h],[0,h]]:
    [[0,-h],[c,-h],[c,h],[0,h]];
  if(!c)for(let j=m-1;j>=0;j--){
    const [x,y]=points[j],[a,d]=points[(j+1)%m];
    perimeter.splice(j+1,0,[(x+a)*.5,(y+d)*.5]);out.splice(j+1,0,[0,0]);
  }
  return grid(perimeter.length,rows.length-1,(u,_,j)=>{
    const [r,z]=rows[j],i=Math.round(u*perimeter.length)%perimeter.length;
    if(j===0||j===rows.length-1)return [center[0],center[1],z];
    return [perimeter[i][0]+out[i][0]*r,perimeter[i][1]+out[i][1]*r,z];
  });
}
function box([w,h,d]:V,corner?:number,bevel?:number){
  need(positive(w)&&positive(h),"invalid box dimensions");
  return plate([[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]],d,corner,bevel);
}
function geometry(p:HardwarePart):Grid|undefined {
  const n=p.segments??48;
  need([p.box,p.plate,p.shaft,p.ball,p.turned,p.bolt,p.mesh].filter(x=>x!==undefined).length<=1,
    "use one shape per part and children for details");
  need(!(p.teeth||p.groove||p.knurl)||!!p.shaft,"gear teeth, groove and knurl require shaft");
  need(!p.bore||!!p.shaft||!!p.turned,"bore requires shaft or turned profile");
  need(Number.isInteger(n)&&n>=4&&n<=2048,"invalid segments");
  if(p.box)return box(p.box,p.corner,p.bevel);
  if(p.plate)return plate(p.plate.outline,p.plate.depth,p.corner,p.bevel);
  if(p.shaft)return shaft(...p.shaft,n,p);
  if(p.bolt)return bolt(...p.bolt);
  if(p.ball!==undefined)return sphere(p.ball,n);
  if(p.turned){
    const rows=p.turned.slice(),b=p.bore??0;
    need(rows.length>=2&&b>=0&&rows.every(([r,z])=>Number.isFinite(r)&&r>=b&&Number.isFinite(z)),"invalid profile");
    const start=rows[0],end=rows[rows.length-1];
    if(start[0]!==b)rows.unshift([b,start[1]]);
    if(end[0]!==b)rows.push([b,end[1]]);
    if(b)rows.push([b,start[1]]);
    return lathe(rows,n);
  }
  if(p.mesh){
    const {vertices,indices,flat}=p.mesh;
    need(vertices.length%8===0&&indices.length%3===0&&indices.length>0&&vertices.every(Number.isFinite)&&
      indices.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length/8),"invalid stage mesh");
    const rest:V[]=[],uvs:P[]=[],triangles:V[]=[];
    for(let i=0;i<vertices.length;i+=8){
      rest.push([vertices[i],vertices[i+1],vertices[i+2]]);uvs.push([vertices[i+3],vertices[i+7]]);
    }
    for(let i=0;i<indices.length;i+=3)triangles.push([indices[i],indices[i+1],indices[i+2]]);
    return {rest,cells:[1,1],mesh:{triangles,uvs,flat}};
  }
}
function droop(span:number,target:number,n:number) {
  if(span>=target)return 0;
  let lo=0,hi=target/2;
  // Match the actual rendered polyline. An analytic arc length alone
  // leaves low-resolution cable models shorter than the requested length.
  for(let i=0;i<34;i++){
    const mid=(lo+hi)/2;
    let s=0;
    for(let j=0;j<n;j++){
      const y=4*mid*(1-(2*j+1)/n);
      s+=Math.sqrt(span*span+y*y);
    }
    if(s<n*target)lo=mid;else hi=mid;
  }
  return hi;
}
function jointFrame(c:Connector,a:V,b:V,t:number,name:string,m:number):Frame {
  const span=dist(a,b),z=unit(sub(b,a),name+" span");
  const cable=c.kind==="cable";
  const hint=value(c.normal??(cable?[0,-1,0] as V:Z),t);
  let x=cross(hint,z);
  if(length(x)<1e-8){
    need(!c.normal||cable,"pin axis parallel to span on "+name);
    x=cross(normal(z),z);
  }
  x=unit(x,name);
  const y=cross(z,x);
  const sag=cable&&c.length!==undefined?droop(span,c.length,m):value(c.sag??0,t);
  need(Number.isFinite(sag),"invalid cable sag on "+name);
  return {x,y,z,o:a,span,sag};
}
// Modes 0 and 1 are rigid parts at the two anchor frames. Mode 2 scales
// along the linkage. Curves use constant-radius rings normal to the path.
function deform(p:V,v:number,f:Frame,mode:number,scale:number,turns:number):V {
  if(!mode)return p;
  if(mode===1)return [p[0],p[1],p[2]+f.span];
  if(mode===2)return [p[0],p[1],p[2]*f.span/scale];
  if(mode===3){
    const dy=4*f.sag*(1-2*v),q=p[1]/Math.hypot(dy,f.span);
    return [p[0],4*f.sag*v*(1-v)+q*f.span,f.span*v-q*dy];
  }
  const a=tau*turns*v,c=Math.cos(a),s=Math.sin(a),r=scale;
  const q=p[1]/Math.hypot(tau*turns*r,f.span);
  return [(r+p[0])*c-q*s*f.span,(r+p[0])*s+q*c*f.span,f.span*v-q*tau*turns*r];
}

interface Node {name:string;part?:HardwarePart;parent:number;style:Style;link?:Connector;steps:number}
type Location={patch:string;copy:number};
type SocketProbe={shape:Shape;end:number;row:number;paired:boolean};
type Measured={error:number;detail:string};
function worst(){
  const result={error:0,detail:""};
  const add=(error:number,detail:string)=>{
    need(Number.isFinite(error),"invalid measurement "+detail);
    if(error>result.error){result.error=error;result.detail=detail;}
  };
  return {result,add};
}

/** Build a rigid hierarchy and any cross-frame connectors. Rendering uses
 * sampled transform tables. Sample your camera and GPU checks at film FPS. */
export function hardware(spec:HardwareSpec){
  const {fps,duration,id="hw",parts,palette={},links={},mates={}}=spec;
  const unitScale=spec.units==="mm"?.001:typeof spec.units==="number"?spec.units:1;
  const count=Math.ceil(duration*fps);
  need(positive(fps)&&positive(duration)&&positive(unitScale)&&count<=100000&&/^[A-Za-z][A-Za-z0-9_]*$/.test(id),"invalid clock, units or id");
  const steel:Style={color:"#c3cbd0",roughness:.32,metal:.9};
  const nodes:Node[]=[],index=new Map<string,number>(),shapes:Shape[]=[],probes:SocketProbe[]=[];
  const style=(paint:Paint|undefined,base:Style=steel):Style=>{
    const x=paint===undefined?base:typeof paint==="string"&&Object.prototype.hasOwnProperty.call(palette,paint)?palette[paint]:paint;
    if(typeof x!=="string")return x;
    need(/^#[0-9a-f]{6}$/i.test(x),"unknown palette key or invalid hex color "+x);
    return {color:x,roughness:.36};
  };
  function addNode(n:Node){
    need(n.name.length>0&&!n.name.includes(".")&&!index.has(n.name),"invalid or duplicate name "+n.name);
    index.set(n.name,nodes.length);nodes.push(n);
    return nodes.length-1;
  }
  function emit(owner:number,g:Grid,paint:Style,mode=0,scale=1,turns=0,offset:V=O){
    const shape:Shape={...g,rest:g.rest.map(p=>add(p,offset)),owner,style:paint,mode,scale,turns,
      label:nodes[owner].name,patch:"",copy:0};
    shapes.push(shape);return shape;
  }
  function build(dict:Record<string,HardwarePart>,parent=-1){
    for(const [name,part] of Object.entries(dict)){
      const material=style(part.paint,nodes[parent]?.style);
      const i=addNode({name,part,parent,style:material,steps:0});
      if(part.pivot)vector(part.pivot,name);
      for(const [k,p] of Object.entries(part.sockets??{})){
        need(k!== "pivot"&&k.length>0&&!k.includes("."),"invalid socket "+name+"."+k);
        vector(p,name+"."+k);
      }
      const g=geometry(part);
      if(part.repeat){
        need(!!g&&part.repeat.length>0,"repeat requires a shape and offsets");
        need(g.rest.length*part.repeat.length<=8388608,"too many repeated vertices");
      }
      if(g)for(const offset of part.repeat??[O]){
        vector(offset,name);
        const copy=part.radial?{...g,rest:g.rest.map(p=>rotate(p,Z,Math.atan2(offset[1],offset[0])))}:g;
        emit(i,copy,material,0,1,0,offset);
      }
      if(part.children)build(part.children,i);
    }
  }
  build(parts);
  for(const [name,link] of Object.entries(links)){
    const steps=link.kind==="spring"?Math.ceil((link.turns??8)*16):32;
    addNode({name,link,parent:-1,style:style(link.paint),steps});
    if(link.length!==undefined)need(positive(link.length),"invalid length for "+name);
    need(!(link.sag!==undefined&&link.length!==undefined),"choose length or sag on "+name);
  }
  function get(name:string){
    const i=index.get(name);
    need(i!==undefined,"unknown part "+name);
    return i;
  }
  function pose(t:number){
    need(Number.isFinite(t)&&t>=0&&t<=duration+1e-8,"invalid sample time");
    const frames:Frame[]=[];
    function point(ref:Anchor):V {
      if(typeof ref==="function")return vector(ref(t),"anchor");
      if(typeof ref==="string"){
        const [name,key,...rest]=ref.split("."),i=get(name),p=nodes[i].part;
        need(!rest.length&&!!p,"invalid part anchor "+ref);
        if(key===undefined)return frames[i].o;
        const a=key==="pivot"?p.pivot??O:p.sockets?.[key];
        need(!!a&&Array.isArray(a),"unknown socket "+ref);
        return apply(frames[i],a);
      }
      if(typeof ref[0]!=="string")return vector(ref as V,"anchor");
      const i=get(ref[0]);
      need(!!nodes[i].part,"use a part anchor, not a connector");
      return apply(frames[i],vector([ref[1],ref[2],ref[3] as number],ref[0]));
    }
    for(const node of nodes){
      const {part,parent,name,link,steps}=node;
      frames.push(part?partFrame(part,frames[parent]??identity,t,name):
        jointFrame(link!,point(link!.from),point(link!.to),t,name,steps));
    }
    const frame=(name:string)=>frames[get(name)];
    /** Anchored capsule in metres for gpuAt(t).clearance(). */
    function guard(a:Anchor,b:Anchor,radius:number):Guard {
      need(positive(radius),"invalid capsule radius");
      return {a:mul(point(a),unitScale),b:mul(point(b),unitScale),radius:radius*unitScale};
    }
    return {point,frame,frames,guard};
  }
  const initial=pose(0);
  function bounds(pair:P|undefined,name:string){
    if(pair)need(pair[0]>=0&&pair[1]>=pair[0]&&pair.every(Number.isFinite),"invalid range on "+name);
  }
  for(const [name,m] of Object.entries(mates)){
    initial.point(m.a);initial.point(m.b);
    bounds(m.range,name);
    if(m.distance!==undefined)need(Number.isFinite(m.distance)&&m.distance>=0,"invalid distance on "+name);
  }
  for(const [name,c] of Object.entries(links)){
    const i=get(name),h=initial.frames[i].span,k=c.kind??"rod",r=c.radius,n=c.segments??24;
    const paint=nodes[i].style,trim=style(c.trim,paint);
    const socket=c.socket===false?0:c.socket??(k==="bar"?r*1.72:k==="cable"?0:k==="spring"?(c.coil??r*4)+r*1.24:r*1.48);
    need(positive(r)&&Number.isInteger(n)&&n>=8&&n%2===0&&(c.socket===false||c.socket===undefined||positive(socket)),
      "invalid radius, socket or segments on "+name);
    bounds(c.range,name);
    const probe=(shape:Shape,end:number,row:number,paired=false)=>probes.push({shape,end,row,paired});
    let main:Shape;
    if(k==="rod"){
      main=emit(i,shaft(r,h,n,{},h/2),paint,2,h);
    } else if(k==="bar"){
      const inset=.66*socket;
      need(h>2*inset,"bar too short for its bearings");
      main=emit(i,box([2*r,r,h-2*inset],.18*r,.11*r),paint,2,h,0,[0,0,h/2]);
    } else if(k==="piston"){
      const sleeve=c.barrel??h*.64;
      need(positive(sleeve)&&sleeve<h,"invalid piston barrel on "+name);
      main=emit(i,shaft(1.62*r,sleeve,n,{bore:1.05*r},sleeve/2),paint);
      emit(i,shaft(1.84*r,.62*r,n,{bore:1.58*r},sleeve-.42*r),trim);
      const rod=h-sleeve*.5;
      emit(i,shaft(r,rod,n,{},-rod/2),trim,1);
    } else {
      const m=nodes[i].steps,turns=c.turns??8,coil=c.coil??r*4;
      need(k==="cable"||k==="spring"&&positive(turns)&&coil>r,"invalid cable or spring on "+name);
      main=emit(i,grid(n,m,(u,v)=>[r*Math.cos(tau*u),r*Math.sin(tau*u),h*v]),paint,k==="cable"?3:4,coil,turns);
    }
    if(k==="cable"||k==="rod"){
      probe(main,0,0);probe(main,1,main.cells[1]);
    }
    if(socket)for(const end of [0,1]){
      if(k==="bar"||k==="spring"){
        const bore=k==="bar"?c.bore??.43*socket:0;
        need(bore>=0&&bore<.66*socket,"bar bore too large on "+name);
        const seat=shaft(socket,(k==="bar"?1.42:2.2)*r,32,{bore});
        if(k==="bar")seat.rest=seat.rest.map(([x,y,z])=>[x,z,-y]);
        const s=emit(i,seat,trim,end);
        // Rows on opposing shoulders flank the joint midplane.
        probe(s,end,bore?3:4,true);
      } else {
        const s=emit(i,sphere(socket,24),trim,end);
        probe(s,end,6);
      }
    }
  }
  need(shapes.length>0,"no geometry");
  // Batch grids by material and dimensions. Identical parts on separate
  // frames share one shader branch. A single matrix animates an entire grid.
  const groups=new Map<string,Shape[]>();
  let vertexCount=0;
  for(const s of shapes){
    vertexCount+=s.rest.length;
    const key=s.mesh?"mesh"+groups.size:s.cells.join(",")+JSON.stringify(s.style);
    if(!groups.has(key))groups.set(key,[]);
    const batch=groups.get(key)!;
    s.patch=batch[0]?.patch??id+"Shape"+groups.size;
    s.copy=batch.length;batch.push(s);
  }
  need(vertexCount<=8388608,"too many vertices");
  function locations(name:string):Location[]{
    get(name);
    return shapes.filter(s=>s.label===name).map(({patch,copy})=>({patch,copy}));
  }
  /** Combine actual GPU triangles belonging to specific part/link names
   * for clearance(), nearest() or intersections(). Does not include children. */
  function surfaceOf(scene:{surface:(name:string,i:number)=>GpuSurface},...names:string[]):GpuSurface{
    const items=names.flatMap(n=>locations(n).map(q=>scene.surface(q.patch,q.copy)));
    need(items.length>0,"no visible shapes in selection");
    return {buffer:items[0].buffer,field:items[0].field,grids:items.flatMap(p=>p.grids??[]),faces:items.flatMap(p=>p.faces??[])};
  }
  /** Position in author units of a tessellated vertex. */
  function vertex(t:number,name:string,j:number,shape=0):V{
    const s=shapes.filter(s=>s.label===name)[shape];
    need(!!s&&!!s.rest[j],"unknown shape or vertex on "+name);
    return position(s,j,pose(t).frames[s.owner]);
  }
  function position(s:Shape,j:number,f:Frame){
    const v=s.mesh?0:Math.floor(j/(s.cells[0]+1))/s.cells[1];
    return apply(f,deform(s.rest[j],v,f,s.mode,s.scale,s.turns));
  }
  function audit(t:number):Measured {
    const sample=pose(t),{add:check,result}=worst();
    const limit=(name:string,d:number,target?:number,range?:P)=>{
      if(target!==undefined)check(Math.abs(d-target)*unitScale,name+" length");
      if(range)check(Math.max(range[0]-d,d-range[1])*unitScale,name+" travel");
    };
    for(const [name,m] of Object.entries(mates))
      limit(name,dist(sample.point(m.a),sample.point(m.b)),m.distance??(m.range?undefined:0),m.range);
    for(const [name,c] of Object.entries(links)){
      const d=sample.frame(name).span,h=initial.frame(name).span;
      const target=c.kind==="cable"?undefined:c.length??(c.kind==="bar"?h:undefined);
      limit(name,d,target,c.range);
      if(c.kind==="cable"&&c.length)check((d-c.length)*unitScale,name+" taut cable");
      if(c.kind==="piston"){
        const sleeve=c.barrel??.64*h,rod=h-.5*sleeve;
        limit(name,d,undefined,[Math.max(sleeve,rod),sleeve+rod]);
      }
      if(c.kind==="spring")check((2*c.radius*(c.turns??8)-d)*unitScale,name+" coil bind");
    }
    return result;
  }
  const tag=id+"Drive";
  // Fixed subtrees are stored once. Children of moving parents inherit
  // motion, even when all of their own local parameters are constants.
  const moving:boolean[]=[];
  for(const n of nodes){
    const p=n.part;
    moving.push(!p||moving[n.parent]===true||[p.at,p.angle,p.axis,p.right,p.hinge].some(x=>typeof x==="function"));
  }
  const fixed=nodes.map((_,i)=>i).filter(i=>!moving[i]);
  const animated=nodes.map((_,i)=>i).filter(i=>moving[i]);
  const slots:number[]=[];
  fixed.forEach((i,j)=>slots[i]=-1-j);
  animated.forEach((i,j)=>slots[i]=j);
  const rows=shapes.length+4*(fixed.length+count*animated.length);
  function surface(make:typeof buffer):SurfacePart {
    need(rows<=4194304,"motion buffer exceeds 64 MiB; reduce frame count or part count");
    const table=new Float32Array(rows*4);
    let cursor=0;
    const patches:Record<string,Patch>={};
    for(const group of groups.values()){
      const {patch,style,cells,mesh}=group[0],offset=cursor/4,rest:V[]=[];
      for(const s of group){
        for(const p of s.rest)rest.push(mul(p,unitScale));
        table[cursor++]=slots[s.owner];table[cursor++]=s.mode;
        table[cursor++]=s.scale*unitScale;table[cursor++]=s.turns;
      }
      const args=mesh?"p,0.,":"p,v,";
      patches[patch]={...style,cells,mesh,wrapU:!mesh,copies:group.length,rest,
        position:id+"Place("+args+"i+"+offset+"u,t)"};
    }
    function write(f:Frame){
      table.set([...f.x,f.o[0]*unitScale,...f.y,f.o[1]*unitScale,...f.z,f.o[2]*unitScale,
        f.span*unitScale,f.sag*unitScale,0,0],cursor);
      cursor+=16;
    }
    for(const i of fixed)write(initial.frames[i]);
    if(animated.length)for(let j=0;j<count;j++){
      const {frames}=j?pose(j/fps):initial;
      for(const i of animated)write(frames[i]);
    }
    const code=`
    struct ${id}MatrixRow {v:vec4f}
    var<storage,read> ${tag}:array<${id}MatrixRow>;
    fn ${id}Place(p:vec3f,v:f32,i:u32,t:f32)->vec3f{
      let info=${tag}[i].v;
      let frame=min(${count-1}u,u32(round(t*${fps.toExponential(9)})));
      var slot=u32(abs(info.x));
      if(info.x<0.){slot-=1u;}else{slot+=${fixed.length}u+frame*${animated.length}u;}
      let k=${shapes.length}u+4u*slot;
      let x=${tag}[k].v;let y=${tag}[k+1u].v;let z=${tag}[k+2u].v;
      let d=${tag}[k+3u].v.xy;
      var q=p;
      switch u32(info.y) {
        case 1u:{q.z+=d.x;}
        case 2u:{q.z*=d.x/info.z;}
        case 3u:{
          let dy=4.*d.y*(1.-2.*v);
          let a=p.y/length(vec2f(dy,d.x));
          q=vec3f(p.x,4.*d.y*v*(1.-v)+a*d.x,d.x*v-a*dy);
        }
        case 4u:{
          let angle=TAU*info.w*v;let r=info.z;
          let a=p.y/length(vec2f(TAU*info.w*r,d.x));
          q=vec3f((r+p.x)*cos(angle)-a*sin(angle)*d.x,
            (r+p.x)*sin(angle)+a*cos(angle)*d.x,d.x*v-a*TAU*info.w*r);
        }
        default:{}
      }
      return vec3f(x.w,y.w,z.w)+q.x*x.xyz+q.y*y.xyz+q.z*z.xyz;
    }`;
    const bytes=encode(table);
    return {patches,code,bindings:()=>({[tag]:make(rows,{id:tag,bytes})})};
  }
  /** Compare actual position-buffer samples to independent part poses.
   * Also recover joint centers and cable lengths from opposite vertices. */
  function gpuAudit(t:number,scene:{id:string;row:(name:string,u:number,v:number,i:number)=>number;
    surface?:(name:string,i:number)=>{faces?:readonly (readonly number[])[]}},
    gpu:{rows:(buffer:string,field:string,indices:number[])=>number[][]}):Measured {
    const {result,add:check}=worst(),sample=pose(t),rows:number[]=[],expected:V[]=[],labels:string[]=[];
    const measure=(s:Shape,j:number,actual:number)=>{
      const index=rows.length;
      rows.push(actual);
      expected.push(mul(position(s,j,sample.frames[s.owner]),unitScale));
      labels.push(s.label+" vertex "+j);return index;
    };
    const row=(s:Shape,i:number,j:number)=>measure(s,j*(s.cells[0]+1)+i,scene.row(s.patch,i/s.cells[0],j/s.cells[1],s.copy));
    const ring=(s:Shape,j:number)=>[row(s,0,j),row(s,s.cells[0]/2,j)];
    const probesRead=probes.map(({shape:s,row:j,paired})=>paired?[...ring(s,j),...ring(s,j+1)]:ring(s,j));
    const curves:{s:Shape;indices:number[][]}[]=[];
    for(const s of shapes){
      if(s.mesh){
        const triangle=scene.surface?.(s.patch,s.copy).faces?.[0];
        need(!!triangle,"need scene.surface() for indexed hardware");
        triangle.forEach((actual,k)=>measure(s,s.mesh!.triangles[0][k],actual));
      }else{
        const [x,y]=s.cells;
        row(s,0,1);row(s,Math.round(x*.25),Math.ceil(y/2));row(s,Math.round(.58*x),y-1);
        if(s.mode===3)curves.push({s,indices:Array.from({length:y+1},(_,j)=>ring(s,j))});
      }
    }
    const read=gpu.rows(scene.id,"p",rows);
    need(read.length===rows.length,"incomplete GPU rows");
    read.forEach((p,j)=>check(dist(vector(p as V,labels[j]),expected[j]),labels[j]));
    const center=(indices:number[])=>mul(indices.reduce((sum,i)=>add(sum,read[i] as V),O),1/indices.length);
    probesRead.forEach((indices,k)=>{
      const {shape:s,end}=probes[k],link=nodes[s.owner].link!;
      check(dist(center(indices),mul(sample.point(end?link.to:link.from),unitScale)),s.label+" socket "+end);
    });
    for(const {s,indices} of curves){
      const target=nodes[s.owner].link!.length;
      if(!target)continue;
      const p=indices.map(center);
      let total=0;
      for(let j=1;j<p.length;j++)total+=dist(p[j-1],p[j]);
      check(Math.abs(total-target*unitScale),s.label+" rendered cable length");
    }
    return result;
  }
  return {pose,locations,surfaceOf,vertex,audit,gpuAudit,surface,vertices:vertexCount,bytes:rows*16};
}

function encode(values:Float32Array) {
  const bytes=new Uint8Array(values.buffer),chars="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const chunks:string[]=[];
  let out="";
  for(let i=0;i<bytes.length;i+=3) {
    const n=(bytes[i]<<16)|((bytes[i+1]??0)<<8)|(bytes[i+2]??0);
    out+=chars[n>>18]+chars[(n>>12)&63]+(i+1<bytes.length?chars[(n>>6)&63]:"=")+(i+2<bytes.length?chars[n&63]:"=");
    if(out.length>=8192){chunks.push(out);out="";}
  }
  return chunks.join("")+out;
}

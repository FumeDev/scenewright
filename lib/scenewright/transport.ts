/** Deterministic secondary rays for deforming GPU surfaces.
 * Primary visibility remains rasterized. Each frame a hierarchy is refit to
 * the actual drawn triangles. Mirrors see objects outside the camera view.
 * Optical solids bend light on entry and exit, including total reflection.
 * Shadow caustics, diffuse interreflection and rough multiple scattering
 * are outside this model. Use the native path tracer for those effects. */
import {buffer,compute,derive,type Buf} from "scenewright";
import type {Patch} from "scenewright/surfaces";

export interface GlassSpec {
  kind:"glass";
  /** Material index relative to air. Defaults to 1.5. */
  ior?:number;
  /** Tint is the transmitted linear RGB at this distance in metres (.1). */
  distance?:number;
  /** For an open skin, approximate parallel sides separated by this many
   * metres. Omit for a closed volume with distinct entry and exit. */
  wall?:number;
  /** Name multiple patches with this string to build one closed volume.
   * Leave unset for individually closed copies. */
  medium?:string;
}
export interface MirrorSpec {
  kind:"mirror";
  /** Fraction of the local reflection replaced by a sharp traced image. */
  amount?:number;
}
export type OpticalSurface=GlassSpec|MirrorSpec;
type Look={tint?:string;roughness?:number};
type Coating=Pick<Patch,"color"|"roughness"|"metal">&{optical:OpticalSurface};
const pos=(x:number)=>Number.isFinite(x)&&x>0;
const num=(x:number)=>x.toExponential(8);

function validate(o:OpticalSurface,name:string){
  if(o.kind==="glass"){
    if(!Number.isFinite(o.ior??1.5)||(o.ior??1.5)<1||!pos(o.distance??.1)
      ||o.wall!==undefined&&!pos(o.wall)||o.medium!==undefined&&!o.medium.trim())
      throw Error("Use ior >= 1, positive distance and wall, and a nonempty medium on "+name);
  }else if(o.kind!=="mirror"||!((o.amount??1)>=0&&(o.amount??1)<=1))
    throw Error("Use glass or mirror with amount in [0,1] on "+name);
}
/** Use ...glass() on a closed surface. Supply ...glass({wall:.002}) for a
 * single layer representing a 2 mm pane. Tint is transmittance at distance. */
export function glass({tint="#ffffff",roughness=.09,...opts}:Look&Omit<GlassSpec,"kind">={}):Coating{
  const optical:GlassSpec={...opts,kind:"glass"};
  validate(optical,"glass");
  return {color:tint,roughness,metal:0,optical};
}
/** An exact reflection from the current moving surface. Use amount to
 * mix an image of the scene with softer local metal highlights. */
export function reflector({tint="#f9fafb",roughness=.12,...opts}:Look&Omit<MirrorSpec,"kind">={}):Coating{
  const optical:MirrorSpec={...opts,kind:"mirror"};
  validate(optical,"reflector");
  return {color:tint,roughness,metal:1,optical};
}

type Part=Patch&{name:string;index:number;offset:number;copies:number;quads:number};
type Row={order:number[]};
/** Order faces in compact patches before building a balanced hierarchy.
 * A leaf stores four quad IDs. Zero encodes padding. Addresses in the
 * rasterizer and in the readback buffer never change. */
function packets(parts:Part[]){
  const order:Row[]=[];
  let row:number[]=[];
  const add=(j:number)=>{
    row.push(j+1);
    if(row.length===4){order.push({order:row});row=[];}
  };
  function visit(start:number,stride:number,w:number,h:number){
    if(w*h<=4){
      for(let v=0;v<h;v++)for(let u=0;u<w;u++)add(start+v*stride+u);
    }else if(w>h){
      const a=w>>1;visit(start,stride,a,h);visit(start+a,stride,w-a,h);
    }else{
      const a=h>>1;visit(start,stride,w,a);visit(start+a*stride,stride,w,h-a);
    }
  }
  for(const p of parts){
    if(p.inRays===false)continue;
    for(let copy=0;copy<p.copies;copy++){
      const start=p.offset+copy*p.quads;
      if(start+p.quads>16777216)throw Error("Too many addressed faces for secondary rays");
      if(p.mesh)for(let j=0;j<p.quads;j++)add(start+j);
      else visit(start,p.cells[0],...p.cells);
    }
  }
  if(row.length)order.push({order:[...row,...Array(4-row.length).fill(0)]});
  return order;
}
const face=`struct SwRayFace {a:vec3f,cell:u32,ab:vec3f,halfId:u32,ac:vec3f}`;
const box=`struct SwRayBox {low:vec3f,high:vec3f}`;
const faceRef=face+"\nvar<storage,read> swFaces:array<SwRayFace>;";
const boxRef=box+"\nvar<storage,read_write> swTree:array<SwRayBox>;";

/** @internal Build the secondary visibility buffers after the vertex pass. */
export function surfaceRays(parts:Part[],lookup:string,id:string,depth:number,inputs:Record<string,Buf>){
  if(!Number.isInteger(depth)||depth<1||depth>24)throw Error("Use rayDepth 1–24");
  const glassIds:string[]=[],cases:string[]=[];
  const media=new Map<string,{id:number,ior:number}>();
  let count=0;
  for(const p of parts){
    const o=p.optical;
    if(o){
      validate(o,p.name);
      if(p.mirror||p.inRays===false)throw Error("Optical patch "+p.name+" must be in rays and cannot also use mirrorY");
      const fields=[p.index+"u"];
      if(o.kind==="mirror"){
        fields.push("return SwInterface(0u,0.,0.,0.,"+num(o.amount??1)+");");
      }else{
        glassIds.push("c.mat=="+p.index+"u");
        let index:string;
        if(o.medium!==undefined){
          const item=media.get(o.medium)??{id:++count,ior:o.ior??1.5};
          if(item.ior!==(o.ior??1.5))throw Error("Inconsistent refractive index for medium "+o.medium);
          media.set(o.medium,item);
          index=item.id+"u";
        }else{
          index=(count+1)+"u+copy";
          count+=p.copies;
        }
        fields.push("return SwInterface("+index+","+num(o.ior??1.5)+","+num(o.distance??.1)+","+num(o.wall??0)+",1.);");
      }
      cases.push("case "+fields[0]+":{"+fields[1]+"}");
    }
  }
  const active=parts.reduce((n,p)=>n+(p.inRays===false?0:p.quads*p.copies),0);
  if(!active||active>1048576)throw Error("Secondary rays require 1 to 1048576 quads. Use inRays:false on distant detail or reduce tessellation");
  const order=packets(parts);
  const n=order.length,leaf=2**Math.ceil(Math.log2(n));
  const swOrder=buffer(n,{id:id+".rays.order",data:order});
  const swFaces=buffer(8*n,{id:id+".rays.faces"});
  const swTree=buffer(leaf*2,{id:id+".rays.tree"});
  derive(()=>{
    compute(lookup+`
      struct SwRayOrder {order:vec4f}
      var<storage,read> swOrder:array<SwRayOrder>;
      ${face}
      var<storage,read_write> swFaces:array<SwRayFace>;
      fn step(i:u32,t:f32){
        let item=u32(swOrder[i/8u].order[(i%8u)/2u]);
        if(item==0u){swFaces[i]=SwRayFace();return;}
        let j=item-1u; let h=(i&1u)*3u;
        let c=swCell(j,h);let b=swCell(j,h+1u);let d=swCell(j,h+2u);
        let p=swAt(c,c.xy);
        swFaces[i]=SwRayFace(p,j,swAt(b,b.xy)-p,h,swAt(d,d.xy)-p);
      }`,{count:8*n,bind:{swOrder,swFaces,...inputs}});
    compute(faceRef+boxRef+`
      fn step(i:u32,t:f32){
        var lo=vec3f(1.e27);var hi=-lo;
        if(i<${n}u){
          for(var j=0u;j<8u;j++){
            let f=swFaces[i*8u+j];
            if(all(f.ab==vec3f(0.))||all(f.ac==vec3f(0.))){continue;}
            lo=min(lo,min(f.a,min(f.a+f.ab,f.a+f.ac)));
            hi=max(hi,max(f.a,max(f.a+f.ab,f.a+f.ac)));
          }
        }
        let pad=2.e-6*(1.+max(abs(lo),abs(hi)));
        swTree[i+${leaf}u]=SwRayBox(lo-pad,hi+pad);
      }`,{count:leaf,bind:{swFaces,swTree}});
    for(let base=leaf>>1;base>=1;base>>=1){
      compute(boxRef+`
        fn step(i:u32,t:f32){
          let j=i+${base}u;
          let l=swTree[2u*j];let r=swTree[2u*j+1u];
          swTree[j]=SwRayBox(min(l.low,r.low),max(l.high,r.high));
        }`,{count:base,bind:{swTree}});
    }
  });
  return {bind:{swTree,swFaces},noShadow:glassIds.join("||"),code:shader(leaf,depth,cases.join("\n"))};
}


function shader(leaf:number,depth:number,cases:string){
  return faceRef+box+`
    var<storage,read> swTree:array<SwRayBox>;
    struct SwInterface {medium:u32,ior:f32,distance:f32,wall:f32,amount:f32}
    fn swOptic(mat:u32,copy:u32)->SwInterface{
      switch mat {
        ${cases}
        default:{return SwInterface();}
      }
    }
    struct SwRayHit {travel:f32,id:u32,bc:vec2f}
    fn swNear(idx:u32,o:vec3f,inv:vec3f,far:f32)->f32{
      let b=swTree[idx];
      let a=(b.low-o)*inv;let c=(b.high-o)*inv;
      let lo=min(a,c);let hi=max(a,c);
      let near=max(max(lo.x,lo.y),max(lo.z,0.));
      let last=min(min(hi.x,hi.y),min(hi.z,far));
      return select(1.e25,near,near<=last&&b.low.x<=b.high.x);
    }
    fn swNearest(o:vec3f,d:vec3f,bias:f32)->SwRayHit{
      var hit=SwRayHit(1.e24,4294967295u,vec2f(0.));
      let inv=select(vec3f(-1.),vec3f(1.),d>=vec3f(0.))/max(abs(d),vec3f(1.e-15));
      var pending:array<u32,24>;
      var top=0u;var k=1u;
      for(var guard=0u;guard<${2*leaf}u;guard++){
        if(k<${leaf}u){
          let a=swNear(2u*k,o,inv,hit.travel);let b=swNear(2u*k+1u,o,inv,hit.travel);
          if(min(a,b)<hit.travel){
            if(max(a,b)<hit.travel){pending[top]=select(2u*k,2u*k+1u,a<=b);top++;}
            k=select(2u*k+1u,2u*k,a<=b);
            continue;
          }
        }else{
          let start=(k-${leaf}u)*8u;
          for(var m=0u;m<8u;m++){
            let tri=swFaces[start+m];
            let p=cross(d,tri.ac);let det=dot(p,tri.ab);
            if(abs(det)<1.e-18){continue;}
            let q=o-tri.a;
            let u=dot(p,q)/det;
            if(u< -1.e-6||u>1.000001){continue;}
            let r=cross(q,tri.ab);
            let v=dot(d,r)/det;
            if(v< -1.e-6||u+v>1.000001){continue;}
            let distance=dot(tri.ac,r)/det;
            if(distance>bias&&distance<hit.travel){hit=SwRayHit(distance,start+m,vec2f(u,v));}
          }
        }
        if(top==0u){break;}
        top--;k=pending[top];
      }
      return hit;
    }
    fn swReconstruct(hit:SwRayHit)->SwV{
      let face=swFaces[hit.id];
      let a=swSurfaceAt(swCell(face.cell,face.halfId));
      let b=swSurfaceAt(swCell(face.cell,face.halfId+1u));
      let c=swSurfaceAt(swCell(face.cell,face.halfId+2u));
      let x=1.-hit.bc.x-hit.bc.y;let y=hit.bc.x;let z=hit.bc.y;
      let shade=x*a.normal+y*b.normal+z*c.normal;
      let n=select(swSafe(cross(face.ab,face.ac)),shade,dot(shade,shade)>1.e-8);
      return SwV(vec4f(0.),face.a+y*face.ab+z*face.ac,n,x*a.uv+y*b.uv+z*c.uv,a.part,
                 x*a.weft+y*b.weft+z*c.weft,x*a.rest+y*b.rest+z*c.rest);
    }
    fn swAbsorption(rgb:vec3f,dist:f32)->vec3f{
      return -log(clamp(rgb,vec3f(.00001),vec3f(1.)))/dist;
    }
    fn swFresnel(cosA:f32,n1:f32,n2:f32)->f32{
      let a=clamp(cosA,0.,1.);
      let sin2=(1.-a*a)*n1*n1/(n2*n2);
      if(sin2>=1.){return 1.;}
      let b=sqrt(max(0.,1.-sin2));
      let s=(n1*a-n2*b)/max(1.e-10,n1*a+n2*b);
      let p=(n2*a-n1*b)/max(1.e-10,n2*a+n1*b);
      return .5*(s*s+p*p);
    }
    // A chain follows a single refracted or reflected direction. At the
    // first glass interface evaluate both branches deterministically.
    fn swChain(incoming:vec3f,start:SwV,pigment:SwPigment,t:f32,reflectFirst:bool,foot:f32)->vec3f{
      var d=incoming;
      var o=start.world;
      var spec=swOptic(start.part.x,start.part.y);
      var light=pigment;
      var gain=vec3f(1.);var sum=vec3f(0.);
      var inside=0u;
      var ids:array<u32,8>;var indices:array<f32,8>;var absorb:array<vec3f,8>;
      indices[0]=1.;
      for(var depth=0u;depth<${depth}u;depth++){
        let n=light.n;
        let reflection=reflect(d,n);
        if(spec.medium==0u){
          sum+=gain*(1.-spec.amount)*light.radiance;
          gain*=spec.amount*min(light.base,vec3f(1.));
          d=reflection;
        }else{
          let leaving=inside!=0u&&ids[inside]==spec.medium;
          let next=select(min(7u,inside+1u),max(1u,inside)-1u,leaving);
          let n1=indices[inside];
          let n2=select(spec.ior,indices[next],leaving);
          let f=swFresnel(-dot(d,n),n1,n2);
          let refracted=refract(d,n,n1/n2);
          let tir=dot(refracted,refracted)<.5;
          let att=swAbsorption(light.base,spec.distance);
          if(tir||depth==0u&&reflectFirst){
            d=reflection;
          }else{
            if(depth>0u){
              // Untraced secondary Fresnel branches see the light rig.
              sum+=gain*f*swRoom(reflection,light.rough);
              gain*=1.-f;
            }
            if(spec.wall>0.){
              // Put the exit on a parallel plane, not on the first face.
              let walk=spec.wall/max(.0001,-dot(n,refracted));
              o+=refracted*walk;
              gain*=exp(-att*walk)*(1.-f);
            }else{
              if(!leaving){
                if(inside==7u){break;}
                ids[next]=spec.medium;indices[next]=spec.ior;absorb[next]=att;
              }
              inside=next;
              d=refracted;
            }
          }
        }
        let bias=1.5e-6*max(.2,max(abs(o.x),max(abs(o.y),abs(o.z))));
        let hit=swNearest(o,d,bias);
        if(hit.id==4294967295u){return sum+gain*swRoom(d,light.rough);}
        gain*=exp(-absorb[inside]*hit.travel);
        let surface=swReconstruct(hit);
        let pad=foot*(1.+hit.travel);
        light=swShade(surface,t,-d,vec3f(pad,0.,0.),vec3f(0.,pad,0.),vec3f(pad,0.,0.),vec3f(0.,pad,0.),
                      vec2f(pad,0.),vec2f(0.,pad));
        spec=swOptic(surface.part.x,surface.part.y);
        if(spec.amount==0.){return sum+gain*light.radiance;}
        o=surface.world;
      }
      return sum+gain*swRoom(d,light.rough);
    }
    fn swTransport(V:vec3f,pin:SwV,light:SwPigment,t:f32,foot:f32)->vec3f{
      let s=swOptic(pin.part.x,pin.part.y);
      if(s.amount==0.){return light.radiance;}
      let scene=swChain(-V,pin,light,t,false,foot);
      if(s.medium==0u){return scene;}
      let fresnel=swFresnel(dot(light.n,V),1.,s.ior);
      let reflected=swChain(-V,pin,light,t,true,foot);
      return mix(scene,reflected,fresnel);
    }
  `;
}

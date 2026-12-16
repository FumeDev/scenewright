/** Positional relationships in metres. Each solve starts from its supplied
 * pose, so sampling a film out of order gives the same answer. */
import type {Mesh} from "scenewright/stage";
import {strain,remesh} from "scenewright/sculpt";
import {reach as twoLink} from "scenewright/contact";
import type {Surface} from "scenewright/solid";
import type {MotionRule} from "scenewright/rehearse";
import type {Vec3 as V} from "scenewright/character";
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,k:number):V=>[a[0]*k,a[1]*k,a[2]*k];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const len=(p:V)=>Math.hypot(...p);
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function vec(p:V):V{
  if(p?.length!==3||!p.every(Number.isFinite))throw Error("Expected finite XYZ");
  return [...p];
}
function unit(v:V){
  const n=len(vec(v));
  if(n<1e-12)throw Error("Direction needs nonzero length");
  return mul(v,1/n);
}
function size(n:number){
  if(!(n>=0&&Number.isFinite(n)))throw Error("Expected a finite nonnegative distance or weight");
  return n;
}
type Points=Record<string,V>;
export interface Field {
  /** Positive in free space, unit normal toward free space. */
  measure:(p:V)=>{gap:number;normal:V};
}
export interface Rail {origin:V; direction:V}
export function rail(origin:V,direction:V):Rail{return {origin:vec(origin),direction:unit(direction)};}
export function plane(origin:V,normal:V=[0,1,0]):Field {
  const {origin:o,direction:n}=rail(origin,normal);
  return {measure:p=>({gap:dot(sub(p,o),n),normal:n})};
}
export function sphere(center:V,radius:number):Field {
  const o=vec(center);size(radius);
  return {measure:p=>{
    const d=sub(p,o),l=len(d);
    return {gap:l-radius,normal:l>1e-12?mul(d,1/l):[1,0,0]};
  }};
}
function across(n:V){return unit(cross(n,Math.abs(n[1])<.9?[0,1,0]:[1,0,0]));}
/** Infinite cylindrical support. Use rail limits separately for its ends. */
export function cylinder(axis:Rail,radius:number):Field {
  const {origin:o,direction:n}=rail(axis.origin,axis.direction);
  size(radius);
  return {measure:p=>{
    const v=sub(p,o),d=sub(v,mul(n,dot(v,n))),l=len(d);
    return {gap:l-radius,normal:l>1e-12?mul(d,1/l):across(n)};
  }};
}
/** Native closest triangle + inside tests. Use only a closed solid. */
export function boundary(surface:Surface):Field {
  return {measure:p=>{
    const hit=surface.closest(p);
    if(!hit)throw Error("Missing closest surface");
    const sign=surface.inside(p)?-1:1;
    return {gap:sign*hit.distance,normal:hit.distance>1e-12?mul(unit(sub(p,hit.point)),sign):unit(hit.normal)};
  }};
}
function probe(field:Field,p:V){
  const {gap,normal}=field.measure(p);
  if(!Number.isFinite(gap))throw Error("Invalid field distance");
  return {gap,normal:unit(normal)};
}
export interface Site {
  at:V; radius?:number; fixed?:boolean; weight?:number;
  /** Adds a fixed rest-length link to the named parent. */
  parent?:string;
}
export interface SolveOptions {
  iterations?:number;tolerance?:number;
  /** Starting coordinates including any moving fixed anchors. */
  pose?:Points;
}
type Rule={label:string;hint:string;project:(points:Points,apply:boolean)=>number};
const pointMap=():Points=>Object.create(null);

/** Build relationships on named landmarks. Weight is inverse mass. Fixed
 * sites never move. Link projection is bidirectional, including branched chains. */
export function assembly(sites:Record<string,Site>){
  const names=Object.keys(sites),rest=pointMap(),rules:Rule[]=[];
  const mass=new Map<string,number>(),radius=new Map<string,number>();
  const load=pointMap();
  const seed:((p:Points)=>void)[]=[];
  if(!names.length)throw Error("Provide at least one site");
  for(const id of names){
    if(!id.trim())throw Error("Name each site");
    const s=sites[id];
    rest[id]=vec(s.at);mass.set(id,s.fixed?0:size(s.weight??1));radius.set(id,size(s.radius??0));
  }
  function check(id:string){
    if(!mass.has(id))throw Error("Unknown site "+id+". Available: "+names.join(", "));
    return id;
  }
  function group(ids:string[]){
    if(!ids.length||new Set(ids).size!==ids.length)throw Error("Use distinct site names");
    return ids.map(check);
  }
  function project(id:string,label:string,hint:string,delta:(p:Points)=>V){
    check(id);
    rules.push({label,hint,project:(p,apply)=>{
      const d=vec(delta(p));
      if(apply&&mass.get(id))p[id]=add(p[id],d);
      return len(d);
    }});
  }
  function pair(a:string,b:string,length:number,avoid=false){
    group([a,b]);size(length);
    const x=mass.get(a)!,y=mass.get(b)!,total=x+y;
    const init=sub(rest[b],rest[a]);
    const fallback:V=len(init)>1e-12?unit(init):[1,0,0];
    rules.push({label:(avoid?"clear ":"link ")+a+" / "+b,
      hint:avoid?"Increase spacing or free a locked site.":"Check rest length, target reach and locked endpoints.",
      project:(p,apply)=>{
        const d=sub(p[b],p[a]),l=len(d),error=avoid?Math.min(0,l-length):l-length;
        if(apply&&total&&error){
          const step=mul(l>1e-12?mul(d,1/l):fallback,error/total);
          p[a]=add(p[a],mul(step,x));p[b]=sub(p[b],mul(step,y));
        }
        return Math.abs(error);
      }});
  }
  for(const id of names){
    const parent=sites[id].parent;
    if(parent===undefined)continue;
    const seen=new Set([id]);
    for(let j:string|undefined=parent;j!==undefined;j=sites[j].parent){
      if(seen.has(check(j)))throw Error("Parent cycle at "+j);
      seen.add(j);
    }
    const length=len(sub(rest[id],rest[parent]));
    if(length<1e-12)throw Error("Coincident parent and child: "+id);
    pair(parent,id,length);
  }
  function surfaceRule(id:string,field:Field,gap:number,contact:boolean){
    size(gap);
    project(id,(contact?"contact ":"support ")+id,
      "Check the surface normal, clearance and upstream joint limits.",p=>{
        const hit=probe(field,p[id]),d=radius.get(id)!+gap-hit.gap;
        return mul(hit.normal,contact?d:Math.max(0,d));
      });
  }
  function slide(id:string,axis:Rail,range?:[number,number]){
    const {origin:o,direction:n}=rail(axis.origin,axis.direction);
    if(range&&(range.length!==2||!range.every(Number.isFinite)||range[0]>range[1]))throw Error("Expected ordered slide limits");
    project(id,"slide "+id,"Check axis and travel limits.",p=>{
      const d=sub(p[id],o),h=dot(d,n);
      return sub(mul(n,range?Math.max(range[0],Math.min(range[1],h)):h),d);
    });
  }
  function initial(pose:Points={}){
    const p=pointMap();
    for(const id of names)p[id]=vec(rest[id]);
    for(const [id,v] of Object.entries(pose))p[check(id)]=vec(v);
    return p;
  }
  function report(p:Points,tolerance:number,iterations:number){
    size(tolerance);
    const residuals=rules.map(({label,hint,project})=>({label,hint,error:size(project(p,false))}));
    const worst=residuals.reduce((a,b)=>b.error>a.error?b:a,{error:0,label:"",hint:""});
    const detail=worst.error?worst.label+" misses by "+(worst.error*1000).toFixed(4)+" mm. "+worst.hint:"Satisfied";
    return {joints:p,iterations,residuals,error:worst.error,detail,passed:worst.error<=tolerance};
  }
  const api={
    get rest(){return initial();},
    link(a:string,b:string,length:number){pair(a,b,length);return api;},
    reach(id:string,to:V,pole?:V){
      check(id);
      const target=vec(to);
      const elbow=sites[id].parent,root=elbow===undefined?undefined:sites[elbow].parent;
      if(pole&&root===undefined)throw Error("A pole requires a two-link parent chain");
      if(elbow!==undefined&&root!==undefined&&mass.get(elbow)){
        const guide=pole&&vec(pole);
        const lengths:[number,number]=[len(sub(rest[elbow],rest[root])),len(sub(rest[id],rest[elbow]))];
        seed.push(p=>{
          const init=twoLink({root:p[root],lengths,target,pole:guide??p[elbow]});
          p[elbow]=init.elbow;
          if(mass.get(id))p[id]=init.end;
        });
      }
      project(id,"reach "+id,"Move the target or release a fixed site.",p=>sub(target,p[id]));
      return api;
    },
    /** Signed separation along an axis. Useful for layer order, joint
     * clearance or projecting the length of a telescopic assembly. */
    spacing(a:string,b:string,axis:V,range:[number,number]){
      group([a,b]);
      const [lo,hi]=range,n=unit(axis);
      if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>hi)throw Error("Expected ordered spacing limits");
      const x=mass.get(a)!,y=mass.get(b)!;
      rules.push({label:"spacing "+a+" / "+b,hint:"Check landmark order, axis direction and locked sites.",
        project:(p,apply)=>{
          const d=dot(sub(p[b],p[a]),n),delta=d-Math.max(lo,Math.min(hi,d));
          if(apply&&x+y>0&&delta!==0){
            p[a]=add(p[a],mul(n,delta*x/(x+y)));
            p[b]=sub(p[b],mul(n,delta*y/(x+y)));
          }
          return Math.abs(delta);
        }});
      return api;
    },
    /** Aim an existing segment, keeping its current length. */
    lookAt(root:string,tip:string,to:V|string){
      group([root,tip]);if(typeof to==="string")check(to);else vec(to);
      project(tip,"lookAt "+tip,"Check the aim point and tip lock.",p=>{
        const dir=unit(sub(typeof to==="string"?p[to]:to,p[root]));
        const d=sub(p[tip],p[root]);
        if(len(d)<1e-12)throw Error("Cannot aim a collapsed segment");
        return sub(mul(dir,len(d)),d);
      });return api;
    },
    slide(id:string,axis:Rail,range?:[number,number]){slide(id,axis,range);return api;},
    coaxial(a:string,b:string,axis:Rail){
      group([a,b]);const d=len(sub(rest[a],rest[b]));
      if(!d)throw Error("Coaxial markers need distinct rest positions");
      const {origin:o,direction:n}=rail(axis.origin,axis.direction);
      const dir=mul(n,d*(dot(sub(rest[b],rest[a]),n)<0?-1:1));
      const x=mass.get(a)!,y=mass.get(b)!;
      rules.push({label:"coaxial "+a+" / "+b,hint:"Move fixed ends onto the rail or rotate their rest axis.",
        project:(p,apply)=>{
          const start=sub(p[a],o),end=sub(sub(p[b],o),dir);
          const center=x+y>0?add(mul(start,y/(x+y)),mul(end,x/(x+y))):start;
          const u=add(o,mul(n,dot(center,n))),v=add(u,dir);
          const error=Math.max(len(sub(p[a],u)),len(sub(p[b],v)));
          if(apply){if(x)p[a]=u;if(y)p[b]=v;}
          return error;
        }});
      return api;
    },
    contact(id:string,field:Field,gap=0){surfaceRule(id,field,gap,true);return api;},
    support(id:string,field:Field,gap=0){surfaceRule(id,field,gap,false);return api;},
    separate(ids:string[],gap=0){
      size(gap);group(ids);
      ids.forEach((a,i)=>ids.slice(i+1).forEach(b=>pair(a,b,radius.get(a)!+radius.get(b)!+gap,true)));
      return api;
    },
    /** Prescribed arc or helix, in degrees and metres. Multiple sites can
     * also carry length constraints. Incompatible pitches leave residuals. */
    wrap(ids:string[],axis:Rail,r:number,{start=0,turns=1,rise=0}:{start?:number;turns?:number;rise?:number}={}){
      group(ids);size(r);
      if(ids.length<2||!r||![start,turns,rise].every(Number.isFinite))throw Error("Invalid wrap");
      const {origin:o,direction:n}=rail(axis.origin,axis.direction),x=across(n),y=cross(n,x);
      ids.forEach((id,i)=>{
        const f=i/(ids.length-1),a=(start/360+turns*f)*2*Math.PI;
        const d=add(mul(x,Math.cos(a)),mul(y,Math.sin(a)));
        api.reach(id,add(add(o,mul(n,f*rise)),mul(d,r+radius.get(id)!)));
      });return api;
    },
    /** Static relaxation. Link adjacent sites with parent or link first. */
    drape(ids:string[],field:Field,drop:V){
      vec(drop);
      for(const id of group(ids)){load[id]=vec(drop);surfaceRule(id,field,0,false);}
      return api;
    },
    inspect(pose:Points={},tolerance=.0001){return report(initial(pose),tolerance,0);},
    solve({iterations=96,tolerance=.0001,pose}:SolveOptions={}){
      if(!Number.isInteger(iterations)||iterations<1||iterations>10000)throw Error("Use 1–10000 iterations");
      const p=initial(pose),loaded=Object.keys(load),steps=Math.ceil(iterations*.6);
      size(tolerance);
      for(const initialize of seed)initialize(p);
      for(let k=0;k<iterations;k++){
        if(k<steps)for(const id of loaded)if(mass.get(id))p[id]=add(p[id],mul(load[id],1/steps));
        for(const r of rules)r.project(p,true);
        if((!loaded.length||k>=steps-1)&&rules.every(r=>r.project(p,false)<=tolerance))
          return report(p,tolerance,k+1);
      }
      return report(p,tolerance,iterations);
    },
    /** Measure the actual supplied pose, without re-solving or filling missing sites. */
    verify(at:(t:number)=>Points,during:[number,number],tolerance=.0001):MotionRule{
      return {during,tolerance,unit:"m",sample:t=>{
        const p=at(t),q=pointMap();
        for(const id of names){if(!Object.hasOwn(p,id))throw Error("Missing measured site "+id);q[id]=vec(p[id]);}
        const {error,detail}=report(q,tolerance,0);
        return {error,detail};
      }};
    }
  };
  return api;
}


export interface ClearOptions {
  clearance?:number;
  /** Zero locks the vertex. Nonzero permits up to maxMove metres. */
  movable?:(p:V,index:number)=>boolean;
  maxMove?:number;
  passes?:number;
  tolerance?:number;
}
/** Project actual mesh vertices out of obstacles. No topology edits. For thin
 * obstacles a triangle may cross between vertices. Check rendered intersections too. */
export function repair(mesh:Mesh,fields:Field[],options:ClearOptions={}){
  const {clearance=0,movable=()=>true,maxMove=.02,passes=8,tolerance=.00001}=options;
  size(clearance);size(maxMove);size(tolerance);
  if(!fields.length||!Number.isInteger(passes)||passes<1||passes>1000)
    throw Error("Expected one or more obstacles and 1–1000 passes");
  const vertices=mesh.vertices,positions:V[]=[];
  let before=0,error=0,moved=0,peak=0,worst=-1;
  function miss(p:V){
    let value=0;
    for(const field of fields)value=Math.max(value,clearance-probe(field,p).gap);
    return value;
  }
  for(let i=0;i<vertices.length;i+=8){
    const start=vec(vertices.slice(i,i+3) as V);
    const initial=miss(start);
    let p=start;
    if(initial>tolerance&&maxMove>0&&movable(start,i/8)){
      for(let pass=0;pass<passes;pass++){
        let changed=false;
        for(const field of fields){
          const {gap,normal}=probe(field,p);
          if(gap>=clearance-tolerance)continue;
          const delta=sub(add(p,mul(normal,clearance-gap)),start);
          p=add(start,len(delta)>maxMove?mul(unit(delta),maxMove):delta);
          changed=true;
        }
        if(!changed)break;
      }
    }
    const after=miss(p),d=len(sub(p,start));
    if(d>0)moved++;
    peak=Math.max(peak,d);before=Math.max(before,initial);
    if(after>error){error=after;worst=i/8;}
    positions.push(p);
  }
  const result=remesh(mesh,positions);
  const stretch=strain(mesh,result);
  let collapsed=0,flipped=0;
  for(let k=0;k<mesh.indices.length;k+=3){
    const [a,b,c]=mesh.indices.slice(k,k+3);
    const normal=(read:(i:number)=>V)=>cross(sub(read(b),read(a)),sub(read(c),read(a)));
    const n=normal(i=>positions[i]),prior=normal(i=>vertices.slice(i*8,i*8+3) as V);
    if(len(n)<=1e-12*len(prior))collapsed++;
    else if(dot(prior,n)<=0)flipped++;
  }
  return {mesh:result,before,error,worst,moved,peak,stretch,collapsed,flipped,
    passed:error<=tolerance&&!collapsed&&!flipped};
}


/** Seat the lowest point of a posed mesh on a plane. Rigid translation
 * preserves joint angles and topology. A non-contacting requested region
 * produces a failed report rather than pushing other parts through the plane. */
export function seat(mesh:Mesh,origin:V,normal:V=[0,1,0],options:{
  pads?:Record<string,(vertex:number)=>boolean>;clearance?:number;tolerance?:number;maxMove?:number
}={}){
  const {pads={},clearance=0,tolerance=.0005}=options;
  size(clearance);size(tolerance);
  const n=unit(normal),o=vec(origin),data=mesh.vertices;
  if(!data.length)throw Error("Empty mesh");
  const groups=Object.entries(pads).map(([id,test])=>({id,test,min:Infinity,vertex:-1}));
  let min=Infinity,vertex=-1;
  for(let j=0;j<data.length;j+=8){
    const gap=dot(sub(vec(data.slice(j,j+3) as V),o),n)-clearance;
    if(gap<min){min=gap;vertex=j/8;}
    for(const g of groups)if(gap<g.min&&g.test(j/8)){g.min=gap;g.vertex=j/8;}
  }
  const limit=size(options.maxMove??Math.abs(min));
  const step=Math.max(-limit,Math.min(limit,-min));
  const offset=mul(n,step);
  let error=Math.abs(min+step),worst="surface";
  const contacts=groups.map(g=>{
    if(g.vertex<0)throw Error("No mesh vertices in pad "+g.id);
    const gap=g.min+step;
    if(Math.abs(gap)>error){error=Math.abs(gap);worst=g.id;}
    return {id:g.id,vertex:g.vertex,gap};
  });
  const vertices=data.slice();
  for(let j=0;j<data.length;j+=8)for(let k=0;k<3;k++)vertices[j+k]+=offset[k];
  const result:Mesh={vertices,indices:mesh.indices.slice(),bounds:[add(mesh.bounds[0],offset),add(mesh.bounds[1],offset)]};
  return {mesh:result,offset,vertex,contacts,error,passed:error<=tolerance,
    detail:worst+" clearance error "+(error*1000).toFixed(3)+" mm"};
}

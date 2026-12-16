/** Named position channels shared by TypeScript choreography and GPU surfaces. */
import {buffer,videoInfo} from "scenewright";
import type {SurfacePart} from "scenewright/surfaces";
type V=[number,number,number];
export type Markers=Record<string,V>;
const isId=(s:string)=>/^[A-Za-z][A-Za-z0-9_]*$/.test(s)&&!s.includes("__");

/** Supply e.g. puppet("lead", t=>({wrist:[x,y,z],finger:[...]})). Include the
 * result in surfaces({parts:[lead]}). Shader expressions can reference
 * lead(t).wrist or lead(t).finger by name. Call lead.at(t) from CPU code.
 * Each marker is baked once per film frame, including camera and check times
 * rounded to an output frame by the GPU. No implicit interpolation. */
export function puppet<M extends Markers>(name:string,pose:(time:number)=>M):SurfacePart & {
  at:(time:number)=>M;names:(keyof M)[];
} {
  if(!isId(name))throw Error("Name the puppet with letters, digits and single underscores, starting with a letter.");
  let lastTime=-Infinity,cache:M;
  const first=pose(0),fields=Object.keys(first);
  if(!fields.length||fields.some(k=>!isId(k)||k==="swRate"))throw Error("Give each marker a WGSL field name. swRate is reserved.");
  function at(time:number){
    if(!Number.isFinite(time))throw Error("Expected finite pose time");
    if(lastTime===time)return cache;
    const p=time===0?first:pose(time);
    for(const k of fields)if(p[k]?.length!==3||!p[k].every(Number.isFinite))
      throw Error(name+"."+k+" must be a finite XYZ at "+time+"s");
    lastTime=time;cache=p;
    return p;
  }
  const type=name+"Pose",data=name+"Frames";
  const code=`
    struct ${type} { ${fields.map(k=>k+":vec3f").join(", ")},swRate:f32 }
    var<storage,read> ${data}:array<${type}>;
    fn ${name}(t:f32)->${type}{
      let n=arrayLength(&${data});
      let i=min(n-1u,u32(max(t,0.)*${data}[0].swRate+.5));
      return ${data}[i];
    }
  `;
  // The frame rate is stored alongside the data to keep code usable before video().
  const result:SurfacePart & {at:typeof at;names:(keyof M)[]}={
    at,names:fields,patches:{},code,bindings:()=>{
      const {fps,duration}=videoInfo();
      const frames=Math.max(1,Math.round(fps*duration));
      if(fields.length*frames*16>128*1024*1024)throw Error("Too many markers. Use fewer joints or a rig per group.");
      const rows=Array.from({length:frames},(_,i)=>({...at(i/fps),swRate:fps}));
      return {[data]:buffer(frames,{data:rows})};
    }
  };
  return result;
}

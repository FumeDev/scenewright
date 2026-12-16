// sw verify fold.ts. A hinged panel approaches a second panel.
// Change the stop angle from 70 to 105 degrees to test for an interior crossing.
import { video } from "scenewright";
import { studio, type V3 } from "scenewright/author";
import { sheetPiercing } from "scenewright/strand";
import { rehearse } from "scenewright/rehearse";

const fps=24, stop=70;
const faces:V3[]=[[0,1,2],[3,4,5]];
const frames=Array.from({length:fps+1},(_,i):V3[]=>{
  const a=stop*Math.PI/180*i/fps;
  return [[-.16,0,-.06],[-.16,0,.06],[-.16+.26*Math.cos(a),.26*Math.sin(a),0],
          [-.18,.04,-.16],[-.18,.28,0],[-.18,.04,.16]];
});
export default video({size:[320,180],fps,duration:1},()=>{
  const s=studio({world:{lighting:"studio"}});
  s.mesh("panels",{positions:frames[0],triangles:faces,deform:{kind:"cache",rate:fps,frames},color:"#d39552"});
  s.camera("main",{target:[-.09,.12,0],distance:.95,fov:30,azimuth:40,elevation:29});
  return s.render();
});
export const checks = rehearse({
  "no piercing":{tolerance:0,unit:"count",sample:t=>sheetPiercing(frames[Math.round(t*fps)],faces),
    hint:"Change the hinge travel or the layer order. Proper edge/face crossings only."}
});

// Geometry only. A hand, a linkage and a climbing stem share contact tools.
// sw verify relations.ts --json   |   sw study relations.ts --at 0,.5,1 --json
import {video} from "scenewright";
import {handRig} from "scenewright/anatomy";
import {assembly,plane,rail,cylinder,seat,type Site} from "scenewright/relations";
import {form,near,region,sweep} from "scenewright/sculpt";
import {modelPart} from "scenewright/models";
import {puppet} from "scenewright/puppet";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";
const duration=2,rate=24;
// Seat the skinned mesh, not the wrist joint. A full arm would also need
// its IK target moved by this offset. Here the wrist is free.
const hand=handRig({forearm:.076}).skin(t=>({
  wrist:[-.185,.04,-.04],turn:[90,4+5*Math.sin(Math.PI*t),0],spread:5,
  curl:{thumb:.12,index:.133,middle:.138,ring:.1355,little:.1485}
}),{duration,rate,cell:.0021});
// Calibrated at this spread and mesh resolution. Retest after changing either.
const pads={thumb:hand.pad("thumb"),index:hand.pad("index"),middle:hand.pad("middle"),
  ring:hand.pad("ring"),little:hand.pad("little")};
function fit(t:number){return seat(hand.at(t),[0,0,0],[0,1,0],{clearance:.0001,pads});}
const lift=puppet("supportPose",t=>({offset:fit(t).offset}));
const palm=hand.part("hand",{place:"p+supportPose(t).offset"});
// Same named points feed the solver and rendered linkage.
const floor=plane([0,0,0]);
function linkage(t:number){
  const frame=assembly({
    base:{at:[-.04,.154,0],fixed:true},
    elbow:{at:[.06,.154,0],parent:"base"},
    foot:{at:[.06,.032,0],parent:"elbow",radius:.018}
  });
  return frame.reach("foot",[.048+.042*Math.sin(t*Math.PI),.018,0],[.19,.21,0])
    .contact("foot",floor);
}
const rig=puppet("machine",t=>linkage(t).solve().joints);
// Wrap a tapered mesh about a vertical support. Leave a small allowance
// for inward chord deviation between successive section centres.
const axis=rail([.214,0,0],[0,1,0]),post=cylinder(axis,.016);
const buds:Record<string,Site>={};
for(let i=0;i<=80;i++)buds["bud"+i]={at:[.214,0,0],radius:.006-.003*i/80};
const names=Object.keys(buds);
const plant=assembly(buds).wrap(names,axis,.0165,{turns:2.3,rise:.211});
for(const id of names)plant.support(id,post);
const vine=plant.solve();
const path=names.map(id=>vine.joints[id]);
const stem=form(sweep(path,v=>.006-.003*v,20)).mark("tip",path[80])
  .broaden(region("upper"),1.008).inflate(near(path[75],.013),.00027)
  .relief((_,u,v)=>.000067*Math.sin(12*Math.PI*u+v*7));
const scene=surfaces({parts:[lift,palm,rig,modelPart("stem",stem.mesh,{color:"#80bc62",roughness:.55})],
  patches:{
    floor:{position:"swPlane(u,v,vec3f(0.),vec3f(3.,0.,0.),vec3f(0.,0.,3.))",cells:[2,2],color:"#203039"},
    pillar:{position:"swRod(u,v,vec3f(-.04,0.,0.),machine(t).base,.016)",cells:[24,6],color:"#537082",metal:.6},
    hinge:{position:"swBall(u,v,machine(t).elbow,vec3f(.015,.015,.019))",cells:[28,16],color:"#f3ba65",metal:.7},
    cap:{position:"swBall(u,v,vec3f(.214,.23,0.),vec3f(.016,.004,.016))",cells:[32,12],color:"#edbf73",metal:.76},
    pipe:{position:"swRod(u,v,vec3f(.214,0.,0.),vec3f(.214,.23,0.),.016)",cells:[48,8],color:"#bd9256",metal:.75},
    link:{position:"swCapsule(u,v,machine(t).base,machine(t).elbow,.012)",cells:[32,24],color:"#2883a1",metal:.52},
    piston:{position:"swCapsule(u,v,machine(t).elbow,machine(t).foot,.009)",cells:[32,24],color:"#ebae41",metal:.75},
    shoe:{position:"swBall(u,v,machine(t).foot,vec3f(.018))",cells:[32,24],color:"#df7741"}
  }});
export default video({size:[960,480],fps:rate,duration},()=>scene.render({
  camera:t=>({eye:[.066*Math.sin(t*2),.33,.71],aim:[-.014,.078,0],fov:26}),
  center:[0,.08,0],radius:.44,key:"#fff2e2",fill:.76,intensity:2.65,softness:.16,ao:16,
  mapSize:1536,haze:0,rim:{from:[.82,.62,-.55],power:1.35}
}));
export const study=(t:number)=>({pads:fit(t).contacts,offset:fit(t).offset,links:linkage(t).solve().residuals,
  tip:stem.at("tip").point,stemStrain:stem.inspect().error});
export const checks=rehearse({
  hand:{at:[0,.5,1,1.5],unit:"m",tolerance:.00001,sample:t=>{
    const placed=fit(t);
    return Math.abs(scene.vertex(t,"hand",placed.vertex)[1]-.0001);
  }},
  fingers:{at:[0,.5,1,1.5],unit:"m",tolerance:.0005,sample:t=>{
    const gaps=fit(t).contacts.map(c=>({name:c.id,error:Math.abs(scene.vertex(t,"hand",c.vertex)[1]-.0001)}));
    const worst=gaps.reduce((a,b)=>b.error>a.error?b:a);
    return {error:worst.error,detail:worst.name+" pad"};
  }},
  table:{at:[0,.5,1,1.5],unit:"count",tolerance:0,sample:t=>scene.intersections(t,"hand","floor")},
  shoe:{during:[0,duration],unit:"m",tolerance:.00001,sample:t=>Math.abs(scene.point(t,"shoe",0,0)[1])},
  mechanism:{during:[0,duration],unit:"m",tolerance:.00001,sample:t=>linkage(t).inspect(rig.at(t))},
  vine:{at:[0],unit:"count",tolerance:0,sample:t=>scene.intersections(t,"stem","pipe")},
  post:{at:[0],unit:"m",tolerance:.00001,sample:()=>vine.error}
});

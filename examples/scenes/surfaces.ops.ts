import {add, material, program} from "scenewright/scene";

// Two rows, ordered as in the material library. Local dimensions in metres.
export default program(
  Object.entries(material).map(([name,finish],i)=>add("sample/"+name,{
    shape:{kind:"box",size:[.19,.04,.19],radius:.006},
    position:[(i%4-1.5)*.21,.02,(Math.floor(i/4)-.5)*.21],material:finish({weathering:.55}),
  })),
  {op:"world",lighting:"soft",ground:{color:"#505357"},sun:{elevation:32,azimuth:60}},
  {op:"camera",name:"main",target:[0,0,0],distance:1.1,azimuth:12,elevation:54,fov:34},
  {op:"render",camera:"main",size:[960,540],samples:16},
);

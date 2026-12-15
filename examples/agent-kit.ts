// Preview a damped mass and a moving marker with a shared annotation.
import {video, fixedStep, alongPath, spring, counter, linearGradient, pixelShader, vector, ellipse, over} from "scenewright/std";

export default video({size:[640,360],fps:30,duration:3}, () => {
  const mass = fixedStep({x:80,v:0}, ({x,v},dt) => {
    const next = v + (50*(320-x)-6*v)*dt;
    return {x:x+next*dt,v:next};
  }, {rate:120});
  const background = linearGradient("#091526","#274068",{end:[1,1]});
  const wash = pixelShader("sample(src, uv) * vec4f(vec3f(p.gain),1.0)", {
    textures:{src:background}, params:{gain:spring(0.6,1)},
  });
  return over(wash, vector([
    ellipse({size:[60,60], anchor:"center",offset:mass.signal(s=>[s.x,160]),color:"#74e6c5"}),
    ellipse({size:[14,14], anchor:"center",offset:alongPath([[80,220],[560,220],[560,250]],{duration:2}),color:"#ffd984"}),
    counter(0,100,{at:[320,275],anchor:"center",size:30,format:v=>Math.round(v)+"%"}),
  ]));
});

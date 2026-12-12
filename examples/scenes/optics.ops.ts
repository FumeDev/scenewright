/** Optical glass on turned brass seats. Lens dimensions in millimeters. */
import { add, program, type Operation } from "scenewright/scene";

const mm = (n: number) => n / 1000;
type Profile = [number, number][];
const windows = `
fn radiance(d: vec3f, t: f32) -> vec3f {
    let uv = d.xy / max(0.001, abs(d.z));
    let blue = vec3f(0.42,0.57,0.76) * (0.16 + 0.32 * max(0., d.y));
    let frame = 1.0-smoothstep(0.98,1.0,max(abs((uv.x+0.78)*0.95),abs((uv.y-0.83)*0.91)));
    let rail = smoothstep(0.018,0.04,abs(fract((uv.x+0.71)*1.42)-0.5));
    let fill = 1.0-smoothstep(0.97,1.0,max(abs((uv.x-1.16)*1.55),abs((uv.y-0.78)*0.7)));
    return blue + step(0.,d.z)*frame*rail*vec3f(4.8,5.1,5.5)
                + step(d.z,0.)*fill*vec3f(3.4,2.7,1.8);
}`;
const stone = `
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var m = base;
    let w = sw_filter_width(pt.worldDx,pt.worldDy);
    let p = pt.world + vec3f(0.26,0.14,0.83);
    let pattern = filtered_fbm3(p * vec3f(45.,25.,95.),w*95.,5);
    let pores = filtered_noise3(p * 980., w*980.);
    let thread = abs(sin((p.z + p.x * 0.51) * 63. + pattern * 1.1));
    let edge = 1.-smoothstep(0.,0.032 + 65.*w,thread);
    let grain = filtered_noise3(p * 3150.,w*3150.);
    m.color = mix(vec3f(0.258,0.218,0.183),vec3f(0.49,0.43,0.35),pattern);
    m.color *= (0.8 + 0.18*pores + 0.22*grain) * (1.0 - 0.18*edge - 0.26*smoothstep(0.76,0.86,pores));
    m.roughness = 0.48 + 0.18 * grain;
    let dx = filtered_noise3(p*980.+vec3f(0.12,0.,0.),w*980.)-pores;
    let dz = filtered_noise3(p*980.+vec3f(0.,0.,0.12),w*980.)-pores;
    m.normal = normalize(m.normal - vec3f(dx,0.,dz)*0.62);
    return m;
}`;

function optic(name: string, x: number, z: number, r: number, lens: string): Operation[] {
  // Clear lower aperture. A rounded bearing surface supports the sphere.
  const inner = r * 0.46;
  const height = 0.195*r;
  const lip = 0.019*r;
  const outer = inner + 0.091*r;
  const wall: Profile = [
    [inner,0],[outer-lip,0],[outer,lip],[outer,0.31*height],[outer-lip,0.37*height],
    [outer-lip,0.43*height],[outer,0.47*height],[outer,0.78*height],
    [outer-0.032*r,height-lip],[inner+lip,height],[inner,height-lip],[inner,0],
  ];
  const center = Math.sqrt(r*r - inner*inner) + height;
  return [
    add(name,{position:[mm(x),0,mm(z)],check:false}),
    add(name+"/seat", {material:"turned",position:[0,mm(height*0.5),0],
      shape:{kind:"lathe",profile:wall.map(([rad,y])=>[mm(rad),mm(y)])}}),
    add(name+"/inlay", {material:"oxide",position:[0,mm(height*0.4),0],
      shape:{kind:"torus",radius:mm(outer-lip),tube:mm(0.006*r)}}),
    add(name+"/lens",{shape:{kind:"sphere",radius:mm(r)},position:[0,mm(center),0],material:lens}),
  ];
}
export default program(
  {op:"world",ground:false,sun:{azimuth:-123,elevation:35,size:0.62,intensity:1.16,color:"#ffe2b4"},
    environment:{shader:windows,width:1024,intensity:0.56}},
  {op:"material",name:"turned",base:"metal",color:"#c7965b",roughness:0.23,
    channels:{conductorEta:[0.43,0.85,1.53],conductorK:[3.32,2.72,1.91],anisotropy:0.53,tangent:[0,1,0]}},
  {op:"material",name:"oxide",base:"metal",color:"#352414",roughness:0.42},
  {op:"material",name:"lagoon",base:"glass",color:"#ffffff",ior:1.514,roughness:0.009,
    channels:{abbe:54,absorption:[23,6.3,7.1]}},
  {op:"material",name:"honey",base:"glass",color:"#ffffff",ior:1.63,roughness:0.014,
    channels:{abbe:38,absorption:[3.4,19,58]}},
  {op:"material",name:"clear",base:"glass",color:"#ffffff",ior:1.674,roughness:0.011,
    channels:{abbe:25,absorption:[2.4,1.5,1.3]}},
  add("limestone",{shape:{kind:"box",size:[2.4,0.08,2.4],radius:0.006},position:[0,-0.04,0],
    material:{color:"#b2a388",roughness:0.58,shader:stone}}),
  optic("large",-49,-16,45,"lagoon"),
  optic("medium",35,26,29,"honey"),
  optic("small",48,-65,19,"clear"),
  {op:"camera",name:"main",position:[0.127,0.256,0.445],lookAt:[0.005,0.034,0],
    sensorMm:[36,24],focalLengthMm:71,aperture:8,apertureBlades:9,focus:0.51},
  {op:"render",engine:"pathtrace",size:[960,540],samples:64,bounces:16,indirectClamp:5,
    caustics:{radius:0.00135,photons:262144},adaptiveThreshold:0.023,
    lens:{grain:0.018,vignette:0.12,bloom:0.045}},
);

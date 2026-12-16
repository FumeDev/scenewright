/** Procedural finishes for surfaces() and modelPart(). Spread the result
 * into a patch. Paint is evaluated once per shaded fragment. No assets,
 * GPU bindings or film required at construction. */
import type {Patch} from "scenewright/surfaces";

type V=[number,number,number];
type Color=string|V;
export interface FinishOptions {
  /** sRGB #rgb / #rrggbb, linear RGB, or a WGSL vec3f expression.
   * Patches expose rest p, world w, normal n, copy i, u, v and t. */
  color?:Color;
  /** Secondary grain, oxide, vein, fibre or fleck color. */
  accent?:Color;
  /** Pattern size multiplier. 2 doubles the width of all details.
   * Defaults assume positions in metres. */
  scale?:number;
  /** Width and height of the unrolled UV chart, in metres. Use for
   * moving parametric surfaces without rest data and for fabric. */
  uv?:[number,number];
  /** Map axes to the brush direction, cross-grain and depth, in that
   * order. Defaults to xy (xz for turned metal). Ignored with uv. */
  plane?:"xy"|"xz"|"yz"|"yx"|"zx"|"zy";
  /** Center and orient a pattern in rest coordinates. For UV mapping
   * the chart center is the origin. Angle in degrees. */
  origin?:V;
  angle?:number;
  /** Independent grain by object. Use "f32(i)" for per-copy variation. */
  seed?:number|string;
  /** Relative color contrast and relief. Zero relief disables normal
   * perturbation. A contrast of zero leaves a solid tint before wear. */
  contrast?:number;
  relief?:number;
  /** Age in [0,1] or a WGSL f32. Drives copper oxidation and ivory cracks. */
  age?:number|string;
  /** Edge wear mask in [0,1] or WGSL f32. Use for rubbed ridges, seams,
   * handles or contact patches. No automatic wear at texture seams. */
  wear?:number|string;
  /** Also rub the perimeter of a rectangular uv chart by this many metres. */
  edgeWidth?:number;
  /** Appearance of exposed substrate. */
  under?:Color;
  roughness?:number;
  metal?:number;
  sheen?:number;
  scatter?:number;
  coat?:number;
  anisotropy?:number;
}

export type Finish=Pick<Patch,"color"|"roughness"|"metal"|"sheen"|"scatter"|"coat"|"bump"|"fiber"|
  "anisotropy"|"anisotropyAngle"|"paintCode"|"paintSetup">;

// Differential triples (value, d/dscreenX, d/dscreenY). The caller
// supplies derivatives taken before branching by material. This makes
// filtering legal even on heterogeneous meshes with many patch types.
// Internal distances and height amplitudes are expressed in mm.
const library=`
fn swFinMul(a:vec3f,b:vec3f)->vec3f{return vec3f(a.x*b.x,a.yz*b.x+b.yz*a.x);}
fn swFinAdd(a:vec3f,b:f32)->vec3f{return vec3f(a.x+b,a.yz);}
fn swFinAbs(a:vec3f)->vec3f{return a*sign(a.x);}
fn swFinRad(x:vec3f,y:vec3f)->vec3f{
  let r=max(1e-6,length(vec2f(x.x,y.x)));
  return vec3f(r,(x.x*x.yz+y.x*y.yz)/r);
}
fn swFinRamp(a:f32,b:f32,d:vec3f)->vec3f{
  let mid=.5*(a+b);
  let span=max(abs(b-a),length(d.yz)*1.38);
  let x=clamp(.5+(d.x-mid)/span,0.,1.);
  return vec3f(x*x*(3.-2.*x),d.yz*(6.*x*(1.-x)/span));
}
fn swFinWave(x:vec3f)->vec3f{
  let phase=x.x*6.283185307;
  let width=dot(x.yz,x.yz);
  return vec3f(sin(phase),x.yz*(6.283185307*cos(phase)))*exp(-4.*width)*(1.-smoothstep(.075,.38,width));
}
fn swFinMix32(seed:vec4u)->vec4f{
  var h=(seed^(seed>>vec4u(16u)))*vec4u(0x7feb352du);
  h=(h^(h>>vec4u(15u)))*vec4u(0x846ca68bu);
  return vec4f(h^(h>>vec4u(16u)))*(1./4294967296.);
}
fn swFinHash(k:vec3i)->u32{
  let p=bitcast<vec3u>(k);
  return p.x*0x08937a99u+p.y*0x527b1f35u+p.z*0x68bc21ebu;
}
fn swFinWidth(x:vec3f,y:vec3f,z:vec3f)->f32{
  return sqrt(max(dot(vec3f(x.y,y.y,z.y),vec3f(x.y,y.y,z.y)),dot(vec3f(x.z,y.z,z.z),vec3f(x.z,y.z,z.z))));
}
// Analytic gradient of a smooth 3D lattice field. Arithmetic hashes
// avoid the drifting phase of sin(dot(largeWorldPosition,...)) noise.
fn swFinN(x:vec3f,y:vec3f,z:vec3f)->vec3f{
  let width=swFinWidth(x,y,z);
  if(width>=1.3){return vec3f(0.);}
  // Oblique lattice avoids a constant slice through a cell face on UV charts.
  let rot=mat3x3f(vec3f(.36,.80,-.48),vec3f(-.48,.60,.64),vec3f(.80,0.,.60));
  let p=rot*vec3f(x.x,y.x,z.x)+vec3f(.13,.32,.7);
  let f=fract(p);
  let t=f*f*(3.-2.*f);
  let first=vec4u(swFinHash(vec3i(floor(p))))+vec4u(0u,0x08937a99u,0x527b1f35u,0x5b0e99ceu);
  let a=swFinMix32(first);
  let b=swFinMix32(first+vec4u(0x68bc21ebu));
  let c=mix(a,b,t.z);
  let d=mix(c.xz,c.yw,t.x);
  let g=b-a;
  let grad=6.*f*(1.-f)*vec3f(mix(c.y-c.x,c.w-c.z,t.y),d.y-d.x,
    mix(mix(g.x,g.y,t.x),mix(g.z,g.w,t.x),t.y));
  return 2.*(1.-smoothstep(.28,1.3,width))*vec3f(mix(d.x,d.y,t.y)-.5,
    dot(grad,rot*vec3f(x.y,y.y,z.y)),dot(grad,rot*vec3f(x.z,y.z,z.z)));
}
struct SwFinCell {radius:vec3f, seam:vec3f, tint:f32, fade:f32}
fn swFinCell(x:vec3f,y:vec3f,z:vec3f)->SwFinCell{
  let fade=1.-smoothstep(.19,.93,swFinWidth(x,y,z));
  if(fade<.0001){return SwFinCell(vec3f(.5,0,0),vec3f(.28,0,0),.5,0.);}
  // Oblique lattice avoids a constant slice through a cell face on UV charts.
  let rot=mat3x3f(vec3f(.36,.80,-.48),vec3f(-.48,.60,.64),vec3f(.80,0.,.60));
  let p=rot*vec3f(x.x,y.x,z.x)+vec3f(.13,.32,.7);
  let k=vec3i(floor(p));
  var first=vec3f(9.,0.,0.);var second=first;var tint=.5;
  for(var j=0;j<27;j++){
    let o=vec3i(j%3,(j/3)%3,j/9)-vec3i(1);
    let h=swFinMix32(vec4u(swFinHash(k+o))+vec4u(0u,11u,71u,317u));
    let delta=fract(p)-vec3f(o)-.12-.76*h.xyz;
    let r=max(length(delta),.0001);
    if(r<second.x){
      let v=vec3f(r,dot(delta,rot*vec3f(x.y,y.y,z.y))/r,dot(delta,rot*vec3f(x.z,y.z,z.z))/r);
      if(r<first.x){second=first;first=v;tint=h.w;}else{second=v;}
    }
  }
  return SwFinCell(first,second-first,tint,fade);
}
// Resolve screen-space height differentials along the actual surface,
// including oblique, mirrored and stretched charts.
fn swFinSlope(d:vec3f,wx:vec3f,wy:vec3f,n:vec3f,weft:vec3f)->vec2f{
  let a=cross(wy,n);let b=cross(n,wx);let det=dot(wx,a);
  let g=(a*d.y+b*d.z)*sign(det)/max(abs(det),1e-18);
  return vec2f(dot(g,weft),dot(g,cross(n,weft)));
}
fn swFinBearing(g:vec2f)->f32{
  if(dot(g,g)<1e-10){return 0.;}
  return atan2(g.y,g.x);
}
`;

interface Recipe {
  base:string;
  accent:string;
  rough:number;
  metal?:number;
  scatter?:number;
  sheen?:number;
  coat?:number;
  anisotropy?:number;
  age?:number;
  under?:string;
  shader:string;
}

const brushed=`
  let lay=swFinN(x/22.,y/.45,z/.45);
  let fine=swFinN(x/7.,y/.11,z/.11);
  let streak=swFinN(x/64.,y/2.2,z/2.2);
  let score=swFinRamp(.54,.83,swFinN(x/19.,y/.18,z/.22));
  pigment*=1.+.12*lay.x+.11*fine.x+.044*streak.x-.25*score.x;
  micro+=.095*lay.x+.14*fine.x+.045*streak.x+.12*score.x;
  relief=.012*lay+.005*fine+.019*streak-.008*score;
  bearing=y;`;
const turned=`
  let radius=swFinRad(x,y);
  let drifting=swFinN(radius/5.,z/5.,salt);
  let rings=swFinWave(radius/.41+.13*drifting);
  let lathe=swFinWave(radius/.115+.06*drifting);
  let groove=swFinWave(radius/2.7);
  let variation=swFinN(radius/.34,z/2.,salt);
  pigment*=1.+.09*rings.x+.078*variation.x+.039*groove.x;
  micro+=.065*rings.x+.045*groove.x+.1*lathe.x+.042*variation.x;
  relief=.0055*rings+.002*lathe+.012*groove;
  bearing=radius;`;
const patina=`
  let ox=swFinN(x/23.,y/23.,z/23.)+.58*swFinN(x/6.,y/6.,z/6.)+.33*swFinN(x/1.2,y/1.2,z/1.2);
  let bloom=swFinRamp(.02,.38,swFinAdd(ox,2.4*age-1.2));
  let pits=swFinRamp(.5,.86,swFinN(x/.63,y/.63,z/.63));
  let coverage=clamp(bloom.x*(.88+.16*ox.x)+pits.x*.48*age,0.,1.);
  pigment=mix(pigment*(1.-.21*age),accent*clamp(.62+.49*ox.x,.21,1.2),coverage);
  conductive*=1.-.96*coverage;
  micro=mix(micro,.69+.09*ox.x,coverage);
  relief+=.058*bloom-.066*age*pits;`;
const hammer=`
  let dent=swFinCell(x/7.2,y/7.2,z/7.2);
  let bowl=swFinRamp(.05,.78,dent.radius);
  let beat=swFinN(x/4.8,y/4.8,z/4.8);
  pigment*=1.+.085*beat.x+.095*(dent.tint-.5)*dent.fade;
  micro+=.065*beat.x;
  relief=.39*dent.fade*bowl+.085*beat;`;

function timber(oak:boolean) {
  return `
  let curl=swFinN(x/61.,y/21.,z/21.);
  let drift=swFinN(x/118.,y/41.,z/41.);
  let ripple=swFinN(x/23.,y/11.,z/12.);
  let poreY=y+2.04*curl+5.6*drift+.37*ripple;
  let poreZ=z+.72*drift+.39*ripple;
  let ring=swFinRad(swFinAdd(poreY,25.),swFinAdd(poreZ,47.));
  let line=swFinN(x/19.,poreY/.71,z/.87);
  let ph=ring/${oak?"3.9":"2.45"}+.16*curl+.058*line+.038*ripple;
  let growth=swFinWave(ph);
  let late=swFinRamp(.28,.98,growth);
  let fine=swFinN(x/6.,poreY/.22,z/.27);
  let pores=swFinRamp(.41,.8,fine);
  let fibre=swFinN(x/47.,poreY/2.2,z/2.25);
  let amount=clamp(.24+.18*fibre.x+.10*curl.x+.08*growth.x+.39*late.x+.39*pores.x+.19*line.x,0.,1.);
  pigment=mix(pigment,accent,amount)*(.97+.12*drift.x+.057*fine.x);
  micro+=.064*late.x+.17*pores.x+.068*line.x;
  relief=.045*line-.035*late+${oak?".029":".013"}*fine-.044*pores;
  bearing=poreY;`;
}
const marble=`
  let fold=swFinN(x/96.,y/96.,z/96.);
  let cloud=swFinN(x/33.,y/33.,z/33.);
  let broken=swFinN(x/8.,y/8.,z/8.);
  let dust=swFinN(x/1.9,y/1.9,z/1.9);
  let warp=fold*.92+cloud*.23+broken*.058+dust*.017;
  let phaseA=x/145.+y/253.+z/211.+warp;
  let phaseB=x/99.+z/178.+warp*1.79;
  let seam=swFinAbs(swFinWave(phaseA));
  // A filtered-out wave tends to zero, which would turn all stone to vein.
  let vein=mix(swFinRamp(.025,.22,seam),vec3f(.92,0.,0.),smoothstep(.09,.33,length(phaseA.yz)));
  let line=mix(swFinRamp(.01,.075,swFinAbs(swFinWave(phaseB))),vec3f(.97,0.,0.),smoothstep(.09,.33,length(phaseB.yz)));
  let ink=clamp(.16+.16*cloud.x+.093*broken.x+.42*(1.-vein.x)+.26*(1.-line.x)+.038*dust.x,0.,.9);
  pigment=mix(pigment,accent,ink)*(.98+.12*fold.x);
  micro+=.11*ink+.047*dust.x;
  relief=.009*vein+.008*line+.006*dust;`;
const aggregate=`
  let chalk=swFinN(x/22.,y/22.,z/22.);
  let sand=swFinN(x/.86,y/.86,z/.86);
  let fleck=swFinN(x/3.6,y/3.6,z/3.6);
  let chips=swFinCell(x/4.8,y/4.8,z/4.8);
  let stone=swFinRamp(.07,.24,chips.seam);
  let holes=swFinRamp(.56,.8,swFinN(x/1.53,y/1.53,z/1.53));
  let mottled=chips.fade*stone.x*(chips.tint-.5);
  pigment=mix(pigment,accent,clamp(.27+.25*chalk.x+.27*fleck.x+.4*sand.x+.59*holes.x+.62*mottled,0.,1.));
  micro+=.13*fleck.x+.15*sand.x+.12*holes.x;
  relief=.056*fleck+.046*sand-.19*holes+.044*stone*chips.fade;`;
const granite=`
  let rock=swFinCell(x/6.,y/6.,z/6.);
  let grain=swFinCell(x/1.68,y/1.68,z/1.68);
  let dust=swFinN(x/.89,y/.89,z/.89);
  let stone=swFinRamp(.035,.15,rock.seam);
  let tone=mix(.42,rock.tint,rock.fade*stone.x);
  let crystals=grain.fade*(grain.tint-.5)*swFinRamp(.02,.13,grain.seam).x;
  let mica=clamp((crystals-.27)*5.,0.,1.);
  pigment=mix(pigment,accent,clamp(.8*tone+.13+.7*crystals+.18*dust.x,.0,1.));
  pigment+=vec3f(.32,.25,.17)*mica;
  conductive+=.41*mica;
  micro+=.13*dust.x-.12*mica;
  relief=.012*stone*rock.fade+.01*dust;`;

const hide=`
  let crease=swFinN(x/11.,y/15.,z/12.);
  let crinkle=swFinN(x/2.7,y/3.1,z/2.8);
  let foldX=x+.86*crease+.16*crinkle;
  let grain=swFinCell(foldX/1.57,y/1.1,z/1.3);
  let rim=swFinRamp(.025,.3,grain.seam);
  let pores=swFinN(x/.26,y/.26,z/.26);
  let dark=grain.fade*(1.-rim.x);
  pigment=mix(pigment,accent,clamp(.21+.13*crease.x+.15*crinkle.x+.4*dark+.16*pores.x,0.,1.));
  micro+=.092*crease.x+.074*crinkle.x+.12*dark+.076*pores.x;
  relief=.041*grain.fade*rim+.014*pores+.092*crinkle+.19*crease;`;
function cloth(silk:boolean) {
  return `
  let dye=swFinN(x/17.,y/17.,z/17.);
  let slub=swFinN(x/11.,y/.81,z/2.2);
  let weaveX=x/${silk?".37":".83"}+.15*dye;
  let weaveY=y/${silk?".32":".69"}+.047*slub;
  let warp=swFinWave(weaveX);
  let weftYarn=swFinWave(weaveY);
  let bias=swFinWave((weaveX${silk?"-":"+ "}weaveY)*.5);
  let overUnder=swFinMul(warp-weftYarn,bias);
  let fuzz=swFinN(x/2.3,y/.127,z/.19);
  let fabric=warp+weftYarn+.86*overUnder;
  pigment=mix(pigment,accent,clamp(.22+.14*dye.x+.16*slub.x+.16*bias.x+.21*fuzz.x,0.,1.));
  pigment*=max(.46,1.+.11*fabric.x);
  micro+=.064*slub.x+.12*fuzz.x-.037*fabric.x;
  relief=${silk?".006":".022"}*fabric+.007*fuzz+.008*slub;
  bearing=weaveY+.06*warp;`;
}
const braid=`
  let twist=swFinN(x/19.,y/17.,z/23.);
  let axial=x/3.8+.16*twist;
  let across=y/4.2;
  let plait=swFinWave(across*.5);
  let pitch=axial+swFinAbs(plait)*.53;
  let ridge=swFinWave(pitch);
  let lock=swFinWave(swFinAdd(across,.25));
  let fibres=swFinWave(8.*pitch-2.*across+.08*ridge);
  let fuzz=swFinN(pitch*19.,across*2.,z/.18);
  let strand=.68*ridge+.64*lock+.035*fibres+.046*fuzz;
  pigment=mix(pigment,accent,clamp(.24-.22*plait.x+.21*twist.x+.13*fibres.x+.16*fuzz.x,0.,1.));
  pigment*=max(.36,.93+.29*strand.x);
  micro+=.05*fuzz.x-.09*strand.x;
  relief=.27*strand;
  bearing=pitch;`;
const clay=`
  let cloud=swFinN(x/24.,y/24.,z/24.);
  let orange=swFinN(x/1.53,y/1.53,z/1.53);
  let speck=swFinCell(x/4.,y/4.,z/4.);
  let fleck=swFinRamp(.045,.2,speck.radius);
  let iron=(1.-fleck.x)*speck.fade*smoothstep(.2,.45,speck.tint);
  let powder=swFinRamp(.54,.81,swFinN(x/.48,y/.48,z/.48));
  pigment=mix(pigment,accent,clamp(.07+.078*cloud.x+.94*iron+.21*powder.x,0.,1.));
  micro+=.034*orange.x+.021*cloud.x+.16*iron;
  relief=.018*orange+.01*powder+.017*fleck*speck.fade;`;
const enamel=`
  let orange=swFinN(x/1.17,y/1.17,z/1.17);
  let flakes=swFinN(x/.25,y/.25,z/.25);
  let mica=swFinRamp(.33,.86,flakes);
  let swFinCast=swFinN(x/31.,y/31.,z/31.);
  pigment=mix(pigment,accent,.05+.17*mica.x)*(.97+.062*swFinCast.x+.058*flakes.x);
  micro+=.039*orange.x-.045*mica.x;
  conductive+=.24*mica.x;
  relief=.012*orange+.004*flakes;`;
const ivory=`
  let whorl=swFinN(x/47.,y/32.,z/38.);
  let grain=swFinN(x/22.,y/.6,z/1.3);
  let bands=swFinWave(y/2.6+1.1*whorl+.064*grain);
  let grainY=swFinN(x/3.6,y/.14,z/.25);
  let swFinCheck=swFinRamp(.54,.78,swFinN(x/7.,y/.29,z/.42));
  pigment=mix(pigment,accent,clamp(.12+.095*whorl.x+.038*bands.x+.08*grain.x+.049*grainY.x+age*.45*swFinCheck.x,0.,1.));
  micro+=.037*grain.x+.04*grainY.x+.12*age*swFinCheck.x;
  relief=.009*grain+.004*grainY+.003*bands-.025*age*swFinCheck;
  bearing=y;`;
const skin=`
  let blush=swFinN(x/23.,y/23.,z/23.);
  let tone=swFinN(x/5.,y/5.,z/5.);
  let pores=swFinCell(x/.8,y/.66,z/.73);
  let pore=swFinRamp(.04,.32,pores.radius);
  let grain=swFinN(x/.19,y/.23,z/.21);
  let freckle=swFinRamp(.59,.86,swFinN(x/1.1,y/1.1,z/1.1));
  let line=swFinN(x/4.7,y/.82,z/1.2);
  let holes=(1.-pore.x)*pores.fade;
  pigment=mix(pigment,accent,clamp(.117+.087*blush.x+.085*tone.x+.093*holes+.49*freckle.x,0.,.87));
  pigment*=vec3f(1.+.036*blush.x,1.+.044*tone.x,1.+.061*tone.x);
  micro+=.061*grain.x+.042*blush.x+.085*holes;
  relief=.026*pore*pores.fade+.007*grain+.016*line;`;

const recipes:Record<string,Recipe>={
  brushed:{base:"#c8ced2",accent:"#4d565c",rough:.34,metal:.97,anisotropy:.68,shader:brushed},
  turned:{base:"#efba71",accent:"#765035",rough:.29,metal:.96,anisotropy:.73,shader:turned},
  copper:{base:"#ed915a",accent:"#419c8c",under:"#ffb36d",rough:.34,metal:.93,age:.46,anisotropy:.18,shader:brushed+patina},
  hammered:{base:"#f0b962",accent:"#78593a",rough:.32,metal:.96,shader:hammer},
  walnut:{base:"#975a37",accent:"#381813",rough:.41,coat:.25,anisotropy:.17,shader:timber(false)},
  oak:{base:"#d3a26d",accent:"#6e3d20",rough:.56,anisotropy:.12,shader:timber(true)},
  marble:{base:"#f3ede4",accent:"#3b454d",rough:.24,coat:.19,scatter:.095,shader:marble},
  granite:{base:"#c6bba7",accent:"#252932",rough:.32,coat:.14,shader:granite},
  concrete:{base:"#aea89c",accent:"#4e4e4d",rough:.83,shader:aggregate},
  leather:{base:"#8c4327",accent:"#32110c",under:"#db9b60",rough:.5,sheen:.16,coat:.09,shader:hide},
  cotton:{base:"#e7d7b6",accent:"#aa8659",rough:.83,sheen:.46,scatter:.08,shader:cloth(false)},
  silk:{base:"#16687b",accent:"#143749",rough:.44,sheen:.8,scatter:.24,anisotropy:.74,shader:cloth(true)},
  braid:{base:"#e0bc7e",accent:"#96512b",rough:.74,sheen:.38,anisotropy:.33,shader:braid},
  ceramic:{base:"#cbd9d0",accent:"#5e3823",under:"#c09778",rough:.23,scatter:.065,coat:.51,shader:clay},
  enamel:{base:"#bc321a",accent:"#fdaf56",under:"#88898a",rough:.19,coat:.74,metal:.21,shader:enamel},
  ivory:{base:"#f3e6c8",accent:"#81552d",rough:.36,scatter:.16,age:.4,shader:ivory},
  skin:{base:"#cf8c64",accent:"#922f25",rough:.52,scatter:.61,sheen:.11,shader:skin},
};
function scalar(n:number){
  if(!Number.isFinite(Math.fround(n)))throw Error("finish: value outside finite f32 range");
  return n.toExponential(9);
}
function expression(x:number|string) {
  if(typeof x==="number")return scalar(x);
  if(!x.trim())throw Error("finish: empty expression");
  return "("+x+")";
}
const vector=(v:V)=>"vec3f("+v.map(scalar).join(",")+")";
function rgb(c:Color):string {
  if(typeof c!=="string"){
    if(c.length!==3||!c.every(n=>Number.isFinite(n)&&n>=0))throw Error("finish expects nonnegative linear RGB");
    return vector(c);
  }
  if(!c.trim())throw Error("finish expects a color or WGSL expression");
  if(!c.startsWith("#"))return "("+c+")";
  if(!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c))throw Error("finish expects #rgb or #rrggbb");
  const hex=c.length===4?c.slice(1).split("").map(s=>s+s).join(""):c.slice(1);
  return vector([0,2,4].map(i=>{
    const n=parseInt(hex.slice(i,i+2),16)/255;
    return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;
  }) as V);
}

function make(name:string,{color,accent,scale=1,uv,plane=name==="turned"?"xz":"xy",
    origin=[0,0,0],angle=0,seed=0,contrast=1,relief=1,age,wear=0,edgeWidth=0,under,
    roughness,metal,sheen,scatter,coat,anisotropy}:FinishOptions={}):Finish {
  const r=recipes[name];
  if(!["xy","xz","yz","yx","zx","zy"].includes(plane))throw Error("finish: choose two different axes");
  if(![scale,angle,contrast,relief,edgeWidth,...origin].every(Number.isFinite)||origin.length!==3||
      scale<=0||contrast<0||relief<0||edgeWidth<0||uv&&(uv.length!==2||!uv.every(n=>n>0&&Number.isFinite(n))))
    throw Error("finish: invalid size, orientation or relief");
  if(edgeWidth>0&&!uv)throw Error("finish: edgeWidth requires physical uv dimensions");
  for(const v of [typeof age==="number"?age:0,roughness,metal,sheen,scatter,coat,typeof wear==="number"?wear:0])
    if(v!==undefined&&!(Number.isFinite(v)&&v>=0&&v<=1))throw Error("finish: age, wear and material weights must lie in [0,1]");
  if(anisotropy!==undefined&&!(Math.abs(anisotropy)<=1))throw Error("finish: anisotropy must lie in [-1,1]");

  const swizzle=plane+Array.from("xyz").find(a=>!plane.includes(a));
  const chart=uv?"vec2f("+uv.map(scalar).join(",")+")":"";
  const pos=uv?`vec3f((vec2f(u,v)-.5)*${chart},0.)`:"p";
  const slope=(axis:string)=>uv?`vec3f(uv${axis}*${chart},0.)`:"p"+axis;
  const c=scalar(Math.cos(angle*Math.PI/180)),s=scalar(Math.sin(angle*Math.PI/180));
  const border=edgeWidth>0?`let swFinBorder=min(vec2f(u,v),1.-vec2f(u,v))*${chart};
    let swFinEdge=1.-smoothstep(0.,${scalar(edgeWidth)},min(swFinBorder.x,swFinBorder.y));`:"let swFinEdge=0.;";
  const worn=!!edgeWidth||wear!==0;
  const pattern=name==="turned"?"vec3f(0.,0.,swFinSeed)":"vec3f(swFinSeed*.631,swFinSeed*.273,swFinSeed)";
  return {
    paintCode:library,
    paintSetup:`
    let swFinBase=${rgb(color??r.base)};
    let swFinAccent=${rgb(accent??r.accent)};
    let swFinUnder=${rgb(under??r.under??r.accent)};
    let swFinSeed=${expression(seed)}*19.179;
    let swFinLocus=(${pos}-${vector(origin)})*${scalar(1000/scale)};
    let swFinAxes=transpose(mat3x3f(swFinLocus.${uv?"xyz":swizzle}+${pattern},
      ${slope("x")}.${uv?"xyz":swizzle}*${scalar(1000/scale)},
      ${slope("y")}.${uv?"xyz":swizzle}*${scalar(1000/scale)}));
    let swFinRub=clamp(${expression(wear)},0.,1.);
    ${border}
    var swFinRGB=swFinBase;
    var swFinRough=${scalar(roughness??r.rough)};
    var swFinMetal=${scalar(metal??r.metal??0)};
    var swFinBump=vec2f(0.);
    var swFinAngle=0.;
    var swFinDamage=0.;
    {
      let x=swFinAxes[0]*${c}+swFinAxes[1]*${s};
      let y=swFinAxes[1]*${c}-swFinAxes[0]*${s};
      let z=swFinAxes[2];
      let salt=vec3f(swFinSeed,0.,0.);
      let age=clamp(${expression(age??r.age??0)},0.,1.);
      let accent=swFinAccent;
      var pigment=swFinBase;
      var micro=swFinRough;
      var conductive=swFinMetal;
      var relief=vec3f(0.);
      var bearing=y;
      ${r.shader}
      ${worn?`let scratch=swFinN(x/.73,y/.56,z/.62);
      let abrasion=swFinN(x/8.,y/8.,z/8.);
      swFinDamage=clamp(max(swFinRub,swFinEdge)*(1.+.35*scratch.x+.29*abrasion.x),0.,1.);
      relief+=.018*scratch*swFinDamage;`:""}
      swFinRGB=max(vec3f(0.),mix(mix(swFinBase,pigment,${scalar(contrast)}),swFinUnder,swFinDamage));
      swFinRough=clamp(mix(micro+.04*age,.49,swFinDamage),.085,1.);
      swFinMetal=clamp(mix(conductive,${name==="enamel"?".85":"conductive"},swFinDamage),0.,1.);
      swFinBump=clamp(-swFinSlope(relief*${scalar(.001*scale*relief)},wx,wy,n,weft),vec2f(-.72),vec2f(.72));
      swFinAngle=swFinBearing(swFinSlope(bearing,wx,wy,n,weft));
    }`,
    color:"swFinRGB",roughness:"swFinRough",metal:"swFinMetal",bump:"swFinBump",
    sheen:sheen??r.sheen??0,scatter:scatter??r.scatter??0,
    ...(name==="silk"||name==="cotton"||name==="braid"?{fiber:1}:{}),
    coat:worn?`${scalar(coat??r.coat??0)}*(1.-swFinDamage)`:coat??r.coat??0,
    anisotropy:anisotropy??r.anisotropy??0,anisotropyAngle:"swFinAngle",
  };
}

/** Use e.g. {...finish.walnut({plane:"xz"}),cells:[8,8],position:...}
 * or modelPart("drum",mesh,finish.turned()). Default coordinates are
 * rest metres p. Parametric patches without rest use world positions,
 * so give moving pieces physical uv:[width,height] or a rest grid. */
export const finish={
  /** Linear brushed metal. The lay runs along the first chart axis. */
  brushed:(o?:FinishOptions)=>make("brushed",o),
  /** Concentric lathe marks around origin in the XZ plane by default. */
  turned:(o?:FinishOptions)=>make("turned",o),
  /** Oxidation, pitting and patches of verdigris. Adjust age. */
  copper:(o?:FinishOptions)=>make("copper",o),
  hammered:(o?:FinishOptions)=>make("hammered",o),
  walnut:(o?:FinishOptions)=>make("walnut",o),
  oak:(o?:FinishOptions)=>make("oak",o),
  marble:(o?:FinishOptions)=>make("marble",o),
  granite:(o?:FinishOptions)=>make("granite",o),
  concrete:(o?:FinishOptions)=>make("concrete",o),
  leather:(o?:FinishOptions)=>make("leather",o),
  cotton:(o?:FinishOptions)=>make("cotton",o),
  braid:(o?:FinishOptions)=>make("braid",o),
  silk:(o?:FinishOptions)=>make("silk",o),
  ceramic:(o?:FinishOptions)=>make("ceramic",o),
  enamel:(o?:FinishOptions)=>make("enamel",o),
  ivory:(o?:FinishOptions)=>make("ivory",o),
  skin:(o?:FinishOptions)=>make("skin",o),
};

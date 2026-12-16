// node --experimental-strip-types --test tools/test-finishes.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {finish,type FinishOptions} from "../lib/scenewright/finishes.ts";

test("all finishes share one helper block and leave patch topology untouched",()=>{
  const code=new Set<string>();
  for(const f of Object.values(finish)){
    const a=f(),b=f({uv:[.08,.12],angle:27,seed:"f32(i)",age:"t",edgeWidth:.001});
    assert.deepEqual(a,f());
    for(const m of [a,b]){
      assert.ok(m.paintCode&&m.paintSetup&&m.color);
      code.add(m.paintCode);
      assert.doesNotMatch(m.paintSetup+m.paintCode,/NaN|Infinity|undefined|\bdpd[xy]\(/);
      for(const k of ["mesh","cells","rest","copies","position","wrapU","wrapV"])assert.ok(!(k in m));
    }
  }
  assert.equal(code.size,1);
});

test("sRGB is decoded before shading, linear values and expressions pass through",()=>{
  assert.deepEqual(finish.enamel({color:"#ABC"}),finish.enamel({color:"#aabbcc"}));
  assert.deepEqual(finish.silk({accent:"#f00"}),finish.silk({accent:[1,0,0]}));
  const m=finish.skin({color:"#808080",accent:"mix(vec3f(.2),vec3f(.4),u)"});
  const values=m.paintSetup!.match(/swFinBase=vec3f\(([^)]+)\)/)![1].split(",").map(Number);
  assert.ok(values.length===3&&values.every(x=>Math.abs(x-.215860500114)<1e-9));
  assert.ok(m.paintSetup!.includes("mix(vec3f(.2),vec3f(.4),u)"));
});

test("projected axes transform the rest point and both derivatives together",()=>{
  assert.deepEqual(finish.turned(),finish.turned({plane:"xz"}));
  for(const plane of ["xy","yx","xz","zx","yz","zy"] as const){
    const shader=finish.brushed({plane,origin:[1,2,3],scale:2}).paintSetup!;
    const axes=plane+[..."xyz"].find(c=>!plane.includes(c));
    for(const name of ["swFinLocus","px","py"])assert.ok(shader.includes(name+"."+axes));
    assert.equal(shader.split((500).toExponential(9)).length-1,3);
  }
});

test("UV charts stay independent of the world projection, including edge wear",()=>{
  const o:FinishOptions={uv:[.15,.07],angle:31,wear:"1.-u",edgeWidth:.002,under:"#fed"};
  assert.deepEqual(finish.leather(o),finish.leather({...o,plane:"zy"}));
  const m=finish.leather(o);
  assert.match(m.paintSetup!,/uvx\*/);
  assert.match(m.paintSetup!,/uvy\*/);
  assert.match(m.paintSetup!,/1\.-u/);
  assert.match(String(m.coat),/1\.-swFinDamage/);
  assert.notDeepEqual(finish.leather({...o,angle:0}),m);
});

test("per-copy seed and animated patina share static shader declarations",()=>{
  const a=finish.copper({seed:"f32(i)",age:"t/5.",wear:"u"});
  const b=finish.copper({seed:12,age:.5,wear:.3});
  assert.equal(a.paintCode,b.paintCode);
  assert.match(a.paintSetup!,/f32\(i\)/);
  assert.match(a.paintSetup!,/t\/5\./);
  assert.notEqual(a.paintSetup,b.paintSetup);
  const flat=finish.cotton({coat:0,sheen:0,scatter:0,anisotropy:0,relief:0});
  assert.equal(flat.sheen,0);
  assert.equal(flat.scatter,0);
  assert.equal(flat.coat,0);
});

test("invalid dimensions and materials fail before shader compilation",()=>{
  const invalid:FinishOptions[]=[{scale:0},{scale:NaN},{uv:[.1,0]},{origin:[0,0,Infinity]},
    {seed:Infinity},{age:-.01},{angle:NaN},{relief:-1},{edgeWidth:.01},{wear:2},{wear:" "},
    {color:"#fg0"},{under:"#1234"},{accent:[1,-.1,.9]},
    {roughness:1.01},{scatter:-1},{anisotropy:-2},{seed:""},{coat:NaN}];
  for(const opt of invalid)assert.throws(()=>finish.ceramic(opt),/finish/);
});

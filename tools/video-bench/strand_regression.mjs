// node --experimental-strip-types tools/video-bench/strand_regression.mjs
// Source-level witnesses only. No rendering or network access. Read the archived
// pose numbers directly and evaluate the exact reviewed crane pose builder.
import {strict as assert} from "node:assert";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {stripTypeScriptTypes} from "node:module";
import {fileURLToPath} from "node:url";
import {runInNewContext} from "node:vm";
import {lengthError, sheetPiercing, strandPose, strandCrossing} from "../../lib/scenewright/strand.ts";

function archived(job, file, expected) {
  const path = fileURLToPath(new URL("../../out/video-bench/"+job+"/source.tar.gz", import.meta.url));
  const text = execFileSync("tar", ["-xOf", path, "source/"+file], {encoding:"utf8", maxBuffer:8_000_000});
  assert.equal(createHash("sha256").update(text).digest("hex"), expected, "Unrecognized archive member "+file);
  return text;
}

const poses = archived("knot-005/11-scenewright","poses.ts",
  "752d1590ddd3d819b8f2a86f55e2e5160d84888268c7252da9e2f930a8bfb7c8");
const cords = JSON.parse(poses.slice(poses.indexOf("=")+1));
assert.deepEqual(cords.map(p=>p.length),[181,181]);
const linear = (a,b,u) => a.map((p,i) => p.map((x,j)=>x*(1-u)+b[i][j]*u));
const target = 20;
function knot(sample) {
  // At each nominal frame evaluate the actual sampled keys. Include endpoint
  // 900 only as the right boundary for the last interval's swept test.
  const result = {badFrames:0, maxErrorPercent:0, worstFrame:0, blueAt458:0,
    crossings:0, firstCrossing:Infinity, affectedKeyIntervals:0, maxEndDrift:0};
  let previous;
  const affected = new Set();
  for(let f=0; f<=900; f++){
    const i = Math.min(179,Math.floor(f/5)), u=(f-5*i)/5;
    const current = cords.map(c=>sample(c[i],c[i+1],u));
    if (f<900) {
      const errors = current.map(c=>lengthError(c,target));
      const worst = Math.max(...errors.map(m=>100*m.error/target));
      if(worst>5) result.badFrames++;
      if(worst>result.maxErrorPercent) {
        result.maxErrorPercent=worst;
        result.worstFrame=f;
      }
      if (f===458) result.blueAt458=errors[1].length;
      for (let j=0; j<2; j++) {
        const last = linear(cords[j][i],cords[j][i+1],u).at(-1);
        const drift = Math.hypot(...current[j].at(-1).map((v,k)=>v-last[k]));
        result.maxEndDrift=Math.max(result.maxEndDrift,drift);
      }
    }
    if (previous) {
      const [a,b]=previous, [x,y]=current;
      for(const hit of [strandCrossing(a,x),strandCrossing(b,y),strandCrossing(a,x,b,y)]) {
        if(hit.count) {
          result.crossings+=hit.count;
          affected.add(Math.floor((f-1)/5));
          result.firstCrossing=Math.min(result.firstCrossing,(f-1+hit.first.u)/30);
        }
      }
    }
    previous=current;
  }
  result.affectedKeyIntervals=affected.size;
  return result;
}
const original=knot(linear), resampled=knot(strandPose);
const pinned=knot((a,b,u)=>strandPose(a,b,u,{pinEnd:true}));
assert.equal(original.badFrames,38);
assert.equal(original.worstFrame,458);
assert.ok(Math.abs(original.blueAt458-15.191942168291076)<1e-8);
assert.equal(original.crossings,67);
assert.equal(original.affectedKeyIntervals,11);
assert.ok(Math.abs(original.firstCrossing-5.62170418229)<1e-8);
assert.equal(resampled.badFrames,0);
assert.ok(Math.abs(resampled.blueAt458-19.93740538739)<1e-8);
assert.equal(resampled.crossings,19);
assert.ok(Math.abs(resampled.maxEndDrift-2.53510621919)<1e-8);
assert.equal(pinned.badFrames,0);
assert.equal(pinned.maxEndDrift,0);
assert.equal(pinned.crossings,46);

const film = archived("frontier-005/13-scenewright","film.ts",
  "fac68f285e955a0fd098239f2f5185351d2fa61773dcc642ac5c62fd62ca1619");
const setup = stripTypeScriptTypes(film.split("export default video")[0].replace(/^import .*$/m,""));
const [faces, ...samples] = runInNewContext(setup+`
const samples=[]
for(let i=0;i<900;i++){
  pose(i/30)
  if(!i){
    const indices=[]
    for(let j=0;j<verts.length&&verts[j].info[1]===1;j+=3)
      indices.push(verts.slice(j,j+3).map(v=>v.info[0]))
    samples.push(indices)
  }
  samples.push(rows.slice(i*stride,(i+1)*stride).map(v=>v.p))
}
samples`, {}, {timeout:10_000,contextCodeGeneration:{strings:false,wasm:false}});

// The archived audit compares all distinct triangles even with a shared point.
// Expand indices to reproduce that convention, then test disjoint pairs only.
const indices=faces.flat(), triples=faces.map((_,i)=>[3*i,3*i+1,3*i+2]);
function crane(expanded) {
  const hits=[];
  for (const [frame,p] of samples.entries()) {
    const report=expanded ? sheetPiercing(indices.map(j=>p[j]),triples) : sheetPiercing(p,faces);
    if(report.error) hits.push({frame,...report.first});
  }
  return {framesWithPiercing:hits.length, first:hits[0]};
}
const allDistinct=crane(true), disjoint=crane(false);
assert.equal(allDistinct.framesWithPiercing,339);
assert.equal(disjoint.framesWithPiercing,336);
assert.equal(allDistinct.first.frame,373);
assert.equal(disjoint.first.frame,373);
console.log(JSON.stringify({
  knot:{target, original, resampled, pinned,
    scope:"900 nominal frames. Sweep tests cover strict centreline interior crossings in 900 linear steps. Free ends can drift. Pins enforce tip positions only. Both alternatives still exhibit crossings."},
  crane:{allDistinct, disjoint,
    scope:"Strict edge-through-face witnesses in sampled poses. Coplanar stacking, continuous motion and layer order are untested."},
},null,2));

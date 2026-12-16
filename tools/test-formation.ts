// node --experimental-strip-types --test tools/test-formation.ts
import {test} from "node:test";
import assert from "node:assert/strict";
import {alongPath,formation,formationPlayback,formationSweep,fromMask,marchers,plantedFoot} from "../lib/scenewright/formation.ts";
const near=(a:number,b:number,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+" vs "+b);
const dist=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]));
test("arclength, open and closed paths, exact occupancy and deterministic mask subset",()=>{
  assert.deepEqual(alongPath([[0,0],[2,0],[2,1]],4),[[0,0],[1,0],[2,0],[2,1]]);
  assert.deepEqual(alongPath([[0,0],[1,0],[1,1],[0,1]],4,true),[[0,0],[1,0],[1,1],[0,1]]);
  const rows=["###","#.#","###"],p=fromMask(rows,1);
  assert.equal(p.length,8);assert.ok(!p.some(([x,z])=>x===0&&z===0));
  const q=fromMask(rows,1,4);assert.equal(new Set(q.map(String)).size,4);
  assert.deepEqual(q,fromMask(rows,1,4));
  assert.throws(()=>fromMask(rows,1,9),/occupied/);
});
test("analytic sweep detects off-frame contacts and degenerate motion",()=>{
  const hit=formationSweep([[-2,0],[0,.04]],[[5,0],[0,.04]]);
  near(hit.distance,.04);near(hit.progress,2/7);
  near(formationSweep([[0,0],[1,0]],[[1,0],[0,0]]).distance,0);
  near(formationSweep([[0,0],[1,0]],[[1,1],[2,1]]).distance,1);
});
test("1,024 walkers, silhouette change, exact matching, swept certificate and speed",()=>{
  const grid=fromMask(Array(32).fill("#".repeat(32)),1);
  const disk=fromMask(Array.from({length:45},(_,i)=>Array.from({length:45},(_,j)=>
    (i-22)**2+(j-22)**2<=21**2?"#":".").join("")),1,1024);
  const plan=formation({radius:.33,speed:1.7,keys:[{points:grid},{points:disk}]});
  const leg=plan.legs[0];
  assert.equal(new Set(leg.slots).size,1024);
  near(plan.report.peak,1.7);
  assert.ok(plan.report.minimum>=.66);
  for(let i=0;i<1024;i++){
    const [x,z]=disk[leg.slots[i]];
    near(dist([x,0,z],plan.sample(i,plan.duration).position),0);
  }
  // Independent exhaustive calculation on all 523,776 pairs for a direct leg.
  assert.equal(leg.rows.length,2);
  let minimum=Infinity;
  for(let i=0;i<1024;i++)for(let j=i+1;j<1024;j++){
    const a=grid[i][0]-grid[j][0],b=grid[i][1]-grid[j][1];
    const x=disk[leg.slots[i]][0]-disk[leg.slots[j]][0]-a,z=disk[leg.slots[i]][1]-disk[leg.slots[j]][1]-b;
    const u=Math.min(1,Math.max(0,-(a*x+b*z)/(x*x+z*z||1)));
    minimum=Math.min(minimum,Math.hypot(a+u*x,b+u*z));
  }
  near(minimum,plan.report.minimum);
});
test("forced passage through a dense crowd honors named marks and measured velocity",()=>{
  const p=fromMask(Array(9).fill("#########"),1);
  const plan=formation({radius:.39,gap:.03,speed:2,keys:[
    {points:p,marks:{captain:36},hold:1},{points:p,marks:{captain:44},hold:.7}]});
  assert.ok(plan.legs[0].rows.length>2);
  assert.equal(plan.id("captain"),36);
  assert.deepEqual(plan.person("captain"),plan.person(36));
  assert.deepEqual(plan.sample("captain",.5).position,[-4,0,0]);
  near(dist(plan.sample("captain",plan.duration).position,[4,0,0]),0);
  const {time,pair,minimum}=plan.report;
  near(dist(plan.sample(pair[0],time).position,plan.sample(pair[1],time).position),minimum);
  assert.ok(minimum>=.81-1e-8);
  let peak=0;
  for(let i=0;i<plan.count;i++){
    const dt=plan.duration/250;
    for(let f=1;f<=250;f++){
      const sample=plan.sample(i,dt*f),prev=plan.sample(i,dt*(f-1));
      peak=Math.max(peak,sample.speed);
      assert.ok(dist(sample.position,prev.position)<=2*dt+1e-9);
      assert.ok(sample.distance>=prev.distance);
    }
  }
  near(peak,2,.02);
});
test("ordered reversal rotates a 32 by 32 square without packing through its middle",()=>{
  const p=fromMask(Array(32).fill("#".repeat(32)),1);
  const plan=formation({radius:.47,keys:[{points:p},{points:[...p].reverse(),ordered:true}]});
  assert.ok(plan.report.minimum>=.94);
  assert.ok(plan.duration<64);
  near(dist(plan.sample(0,plan.duration).position,[15.5,0,15.5]),0);
});
test("each planted shoe is locked in world space, including holds and direction changes",()=>{
  const plan=formation({radius:.35,keys:[
    {points:[[0,0]],hold:.2},{points:[[0,5]],hold:.4},{points:[[-4,5]],hold:.3}]});
  for(const side of [-1,1] as const){
    let held=0;
    let before=plantedFoot(plan,0,0,side);
    for(let i=1;i<=1800;i++){
      const now=plantedFoot(plan,0,i*plan.duration/1800,side);
      if(before.planted&&now.planted){
        near(dist(before.position,now.position),0,1e-7);
        near(before.yaw,now.yaw,1e-7);held++;
      }
      assert.ok(now.position[1]>=0);
      before=now;
    }
    assert.ok(held>700);
  }
});
test("timing, marks and spacing errors are actionable",()=>{
  const base={radius:.4,keys:[{points:[[0,0],[1,0]]},{points:[[0,3],[1,3]],time:1}]};
  assert.throws(()=>formation({...base,speed:1.5}),/Arrive at or after 3/);
  near(formation(base).report.peak,4.5);
  assert.throws(()=>formation({...base,radius:.6}),/slots/);
  assert.throws(()=>formation({...base,keys:[...base.keys,{points:[[0,0]]}]}),/exactly 2/);
  assert.throws(()=>formation({...base,keys:[base.keys[0],{...base.keys[1],marks:{lead:0}}]}),/first key/);
});
test("offline bake reproduces named paths, appearance and foot anchors on random seeks",()=>{
  const a=formation({radius:.31,keys:[{points:[[-1,0],[1,0]],marks:{lead:0}},{points:[[-1,0],[1,0]],marks:{lead:1}}]});
  const b=formationPlayback(JSON.parse(JSON.stringify(a.bake)));
  assert.deepEqual(a.report,b.report);
  assert.deepEqual(a.person("lead"),b.person("lead"));
  for(const u of [1,.43,0,.67,.19]){
    const t=a.duration*u;
    assert.deepEqual(a.sample("lead",t),b.sample("lead",t));
    assert.deepEqual(plantedFoot(a,1,t,1),plantedFoot(b,1,t,1));
  }
});
test("substituting hero figures preserves the slots and material IDs of everyone else",()=>{
  const points=alongPath([[0,0],[5,0]],6);
  const plan=formation({radius:.4,keys:[{points,marks:{guide:1,drum:2}},{points}]});
  const part=marchers(plan,()=>{throw Error("No GPU required to assemble")},{omit:["drum",4,"guide"]});
  assert.equal(part.patches.marchCoat.copies,3);
  assert.equal(part.patches.marchBoot.copies,6);
  assert.equal(part.copy(3),1);
  assert.equal(part.copy(5),2);
  assert.throws(()=>part.copy("guide"),/no background mesh/);
  assert.equal(plan.sample("guide",0).position[0],1);
});

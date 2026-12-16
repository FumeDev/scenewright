// node --experimental-strip-types --test tools/test-contact.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {contactError, pinPoint, pointAt, reach} from "../lib/scenewright/contact.ts";

const near = (a,b,eps = 1e-11) => assert.ok(Math.abs(a-b) <= eps, `${a} vs ${b}`);
const distance = (a,b) => Math.hypot(...a.map((x,i) => x-b[i]));
const same = (a,b) => near(distance(a,b), 0);
const origin = [0,0,0];

test("world points follow Y·X·Z Euler and quaternion rotations about the pose origin", () => {
  const position = [2,-1,.5];
  same(pointAt({position}, [1,2,3]), [3,1,3.5]);
  // Z maps [1,2,3] to [-2,1,3], X to [-2,-3,1], then Y to [1,-3,2].
  same(pointAt({position, rotation:[90,90,90]}, [1,2,3]), [3,-4,2.5]);
  same(pointAt({position, rotation:[0,1,0,1]}, [0,0,1]), [3,-1,.5]);
  same(pointAt({position, rotation:[0,-1,0,-1]}, [0,0,1]), [3,-1,.5]);
});

test("a planted ankle can still slide its sole, pinning the toe allows heel lift", () => {
  const local = [0,-.05,.12], target = [0,0,.12];
  const pose = {position:[0,.05,0], rotation:[30,0,0]};
  const broken = contactError(pointAt(pose,local), target);
  assert.ok(broken.slip > .04 && broken.penetration > .05);
  const pinned = pinPoint({time:1, hold:[0,1], pose, local, target});
  same(pointAt(pinned,local), target);
  assert.ok(pointAt(pinned,[0,-.05,-.08])[1] > .09);
  same(pose.position,[0,.05,0]);
  near(contactError([.01604,0,.12],target).slip,.01604);
});

test("the pin follows a moving key throughout a closed hold and blends only outside", () => {
  const pose = {position:[0,1,0], rotation:[0,0,90]}, local = [0,-.02,0];
  const key = time => pointAt({position:[.02,1,-.15], rotation:[10*time,0,0]}, [0,0,.15]);
  const finger = (time, blend = .25) => pinPoint({pose, time, hold:[1,2], blend, local, target:key(time)});
  for (let i=0; i<=120; i++) {
    const t = 1+i/120;
    const p = finger(t);
    same(p.rotation,pose.rotation);
    near(contactError(pointAt(p,local),key(t)).error,0);
  }
  for (const t of [.75,2.25]) same(finger(t).position,pose.position);
  for (const t of [.875,2.125]) near(distance(pointAt(finger(t),local),key(t)),distance(pointAt(pose,local),key(t))/2);
  same(finger(.999,0).position,pose.position);
  same(pointAt(finger(1,0),local),key(1));
  same(pointAt(finger(2,0),local),key(2));
  same(finger(2.001,0).position,pose.position);
});

test("a tilted receiver separates normal gap, penetration and tangential displacement", () => {
  // Normal [3,4,0]/5 and tangent [-4,3,0]/5, offset = 3*normal + 4*tangent.
  const p = [-1.4,4.8,0];
  const above = contactError(p, origin, [3,4,0]);
  near(above.error,5);
  near(above.gap,3);
  near(above.penetration,0);
  near(above.slip,4);
  const below = contactError(p, origin, [-3,-4,0]);
  near(below.gap,0);
  near(below.penetration,3);
  near(below.slip,4);
  assert.match(below.detail,/penetration/);
});

test("two-link reach keeps both lengths and bends toward a world pole at arbitrary roots", () => {
  const root = [1,3,-2], target = [1,3,-1.5];
  for (const sign of [1,-1]) {
    const limb = reach({root, lengths:[.3,.4], target, pole:[1+sign,3,-2]});
    same(limb.end,target);
    same(limb.elbow,[1+.24*sign,3,-1.82]);
    near(limb.error,0);
  }
  for (const lengths of [[.15,.2],[.1,.1],[.4,.02]]) {
    for (const d of [0,1e-13,.05,.15,.2,.3,.35,1]) {
      const target = [1,3+d,-2];
      for (const pole of [undefined,root,target,[1.4,2.8,-1.9]]) {
        const {elbow,end,error} = reach({root, lengths, target, pole});
        near(distance(root,elbow),lengths[0]);
        near(distance(elbow,end),lengths[1]);
        near(distance(end,target),error);
        near(error,Math.max(0,d-lengths[0]-lengths[1],Math.abs(lengths[0]-lengths[1])-d));
      }
    }
  }
});

test("measure the solved pad after clamping an unreachable pin", () => {
  const local = [0,-.01,0], root = [0,.1,0], pose = {position:[0,.08,0]};
  for (const y of [.02,0,.09]) {
    const key = [0,y,0];
    const pinned = pinPoint({time:0, hold:[0,0], pose, local, target:key});
    const limb = reach({root, lengths:[.04,.03], target:pinned.position});
    const actual = pointAt({...pinned, position:limb.end},local);
    near(limb.error,contactError(actual,key).error);
    near(limb.error,y===.02 ? 0 : y===0 ? .02 : .01);
    if (y===0) assert.match(limb.detail,/too far/);
    if (y===.09) assert.match(limb.detail,/too close/);
  }
});

test("correct key poses can still miss the anchor at a rendered in-between sample", () => {
  const local = [0,-.1,0];
  const at = angle => pinPoint({time:0, hold:[0,1], local, target:origin, pose:{position:origin, rotation:[0,0,angle]}});
  const a = at(-60), b = at(60);
  for (const p of [a,b,at(0)]) same(pointAt(p,local), origin);
  const linear = {position:a.position.map((x,i) => (x+b.position[i])/2), rotation:origin};
  near(contactError(pointAt(linear,local),origin).penetration,.05);
});

test("invalid inputs fail with the offending property", () => {
  const pose = {position:origin};
  const options = {pose, time:0, hold:[1,2], local:origin, target:origin};
  assert.throws(() => pinPoint({...options, hold:[1,0]}), /hold/);
  assert.throws(() => pinPoint({...options, blend:-.1}), /blend/);
  assert.throws(() => pinPoint({...options, time:NaN}), /time/);
  assert.throws(() => pointAt({position:origin,rotation:[0,0,0,0]},origin), /quaternion/);
  assert.throws(() => pointAt({position:origin,rotation:[Infinity,0,0]},origin), /rotation/);
  assert.throws(() => pointAt(pose,[1,NaN,2]), /local/);
  assert.throws(() => contactError(origin,origin,origin), /normal/);
  assert.throws(() => contactError(origin,[0,1]), /target/);
  assert.throws(() => reach({root:origin,target:origin,lengths:[.1,0]}), /lengths/);
  assert.throws(() => reach({root:origin,target:origin,lengths:[1,1],pole:[0,0,NaN]}), /pole/);
});

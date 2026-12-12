// Generate registered test maps using only Node 22's standard library.
// Run this in an empty output directory, or pass the directory as argument 1.
import { crc32, deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? ".";
mkdirSync(dir, {recursive:true});
const side = 512, tau = 2*Math.PI;
const clip = v => Math.max(0,Math.min(1,v));
const blend = (a,b,x) => a + (b-a)*x;
const smooth = t => clip(t)**2 * (3-2*clip(t));
const wave = (u,v) => 0.5 + 0.5*Math.cos(2*tau*u)*Math.cos(2*tau*v);
const height = (u,v) => {
  const mask = wave(u,v);
  return 0.32 + 0.38*smooth((mask-0.52)/0.05)
    - 0.29*Math.exp(-((mask-0.47)**2)/0.0009) + 0.055*Math.sin(tau*(23*u+7*v));
};
const pixel = (u,v) => {
  const step = 1/side;
  const h = height(u,v);
  const nx = (height(u-step,v)-height(u+step,v))*3.4;
  const ny = (height(u,v-step)-height(u,v+step))*3.4;
  const norm = Math.hypot(nx,ny,1);
  const carved = smooth((wave(u,v)-0.50)/0.04);
  const grain = 0.5+0.33*Math.sin(tau*(123*v+u)+Math.sin(7*tau*u))
    +0.17*Math.sin(tau*(71*v-u*3));
  const shade = 0.87+0.13*grain;
  return {
    surface:[blend(0.30,0.96,carved)*shade,blend(0.27,0.74,carved)*shade,blend(0.24,0.43,carved)*shade,1],
    normal:[0.5+0.5*nx/norm,0.5+0.5*ny/norm,0.5+0.5/norm,1],
    orm:[0.5+0.5*smooth(h/0.31),blend(0.54,0.16,carved)+grain*0.16,0.2+carved*0.77,h],
  };
};
function integer(x) {
  const out=Buffer.alloc(4);
  out.writeUInt32BE(x);
  return out;
}
function chunk(type,bytes) {
  const packet=Buffer.concat([Buffer.from(type),bytes]);
  return Buffer.concat([integer(bytes.length),packet,integer(crc32(packet))]);
}
const header = Buffer.concat([integer(side),integer(side),Buffer.from([8,6,0,0,0])]);
const row = side*4+1;
const maps = Object.fromEntries(["surface","normal","orm"].map(name=>[name,Buffer.alloc(side*row)]));
for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
  const values=pixel((x+0.5)/side,(y+0.5)/side);
  for (const name of Object.keys(maps)) for (let c=0;c<4;c++) {
    maps[name][y*row+1+x*4+c]=Math.round(255*clip(values[name][c]));
  }
}
for (const [name,bytes] of Object.entries(maps)) {
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),
    chunk("IDAT",deflateSync(bytes)),chunk("IEND",Buffer.alloc(0))]);
  writeFileSync(join(dir,name+".png"),png,{flag:"wx"});
}

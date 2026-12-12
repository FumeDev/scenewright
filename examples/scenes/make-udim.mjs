// Forty independent UDIM tiles. The first is a 4096 x 4096 source, the others
// intentionally have odd dimensions. Run with a fresh directory as argument.
import { crc32, deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir=process.argv[2]??".";
// Optional 8192 source for the full-resolution upload stress test.
const first=Number(process.argv[3]??4096);
if (first!==4096 && first!==8192) throw new Error("first tile size must be 4096 or 8192");
mkdirSync(dir,{recursive:true});
function word(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(name,data){
  const src=Buffer.concat([Buffer.from(name),data]);
  return Buffer.concat([word(data.length),src,word(crc32(src))]);
}
const a=[23,57,65],b=[68,151,149],gold=[227,176,100];
const mix=(a,b,t)=>a+(b-a)*t;
for(let j=0;j<5;j++) for(let i=0;i<8;i++){
  const id=1001+i+j*10;
  const w=id===1001?first:251+2*i, h=id===1001?first:177+4*j;
  const scan=Buffer.alloc(h*(3*w+1));
  for(let y=0;y<h;y++){
    let k=y*(3*w+1)+1;
    for(let x=0;x<w;x++){
      const u=(x+.5)/w,v=1-(y+.5)/h;
      const X=i+u,Y=j+v;
      const ink=Math.sin(X*.92+Math.cos(Y*1.63))+Math.cos(Y*1.7+X*1.08)+Math.sin(X*1.51-Y*.43);
      const level=.5+ink/6;
      const d=Math.abs(ink*5-Math.round(ink*5));
      const line=Math.max(0,1-d/.055);
      const seam=Math.min(u,v,1-u,1-v)<.013;
      const mark=Math.abs(Math.hypot(u-.51,v-.5)-.31)<.004;
      const shade=.95+.04*Math.cos(3*i+j*5)+.016*Math.sin(197*X+101*Y);
      for(let c=0;c<3;c++)
        scan[k++]=seam?18:mark?gold[c]:mix(mix(a[c],b[c],level),gold[c],line)*shade;
    }
  }
  const png=Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),
    chunk("IHDR", Buffer.concat([word(w),word(h),Buffer.from([8,2,0,0,0])])),
    chunk("IDAT",deflateSync(scan,{level:3})),chunk("IEND",Buffer.alloc(0))]);
  writeFileSync(join(dir,"inlay."+id+".png"),png,{flag:"wx"});
}

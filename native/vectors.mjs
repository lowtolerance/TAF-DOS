import {surface1} from '../src/surface.js';
import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';
const width=640,height=480,palette=Buffer.from(Array.from({length:768},(_,i)=>i%256));
const indices=Buffer.alloc(width*height),bgra=Buffer.alloc(width*height*4);
for(let i=0;i<indices.length;i++)indices[i]=(i*17^(i>>7))%251;
let pcm;
const surface=surface1({width,height},{pcm:()=>pcm});
for(const [i,scrollY] of [0,4,10,32,-3,-32,0,1].entries()){
  indices.copyWithin(Math.max(0,scrollY*width),Math.max(0,-scrollY*width));
  pcm=Buffer.alloc(2*[0,441,882,1323,2646,1,2,0][i]);
  for(let j=0;j<pcm.length;j+=2)pcm.writeInt16LE(j*3-8000,j);
  palette[i]++;
  const {packet,snapshot}=surface.encode({width,height,palette,indices,scrollY});
  if(scrollY)assert.equal(snapshot.dy,scrollY);
  indices.forEach((v,n)=>{
    bgra[4*n]=palette[3*v+2];bgra[4*n+1]=palette[3*v+1];bgra[4*n+2]=palette[3*v];bgra[4*n+3]=255;
  });
  const h=Buffer.alloc(12);
  h.writeUInt32LE(packet.length);h.writeUInt32LE(crc32(bgra),4);h.writeUInt32LE(pcm.length/2,8);
  process.stdout.write(Buffer.concat([h,packet]));
}

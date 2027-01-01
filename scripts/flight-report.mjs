import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const rows=name=>readFileSync(name+'.csv','utf8').trim().split(/\r?\n/).slice(1).map(line=>line.split(','));
const frames=rows('frames').map(row=>{
  const head=Buffer.from(row[10],'hex').toString();
  const [,crc,x,scroll]=head.match(/^\{"crc":(\d+),"title":"(-?\d+),(\d+)"/)??[];
  assert.equal(+crc,+row[5],'RBI image mismatch');
  return {ms:+row[0],seq:+row[2],bytes:+row[7],x:+x,scroll:+scroll,copy:!!Number(head.match(/"dy":(-?[0-9]+)/)?.[1])};
});
assert.ok(frames.length>1,"No measurable session");
const start=frames[0],end=frames.at(-1),duration=(end.ms-start.ms)/1000;
const keys=rows('keys').filter(k=>+k[2]===0);
const wing=process.argv[2]==='WING';
const times=[];
for(const [i,k] of keys.entries()){
  const t=+k[0],before=frames.findLast(f=>f.ms<=t),right=+k[1]===50;
  assert.ok(before && [49,50].includes(+k[1]));
  const next=frames.find(f=>f.ms>t && f.ms<+(keys[i+1]?.[0]??Infinity) &&
    (wing ? before.x>=0 && f.x>=0 && (f.x-before.x)*(right?1:-1)>=8 :
     before.x!==f.x));
  // A respawn cannot confirm a movement command.
  const hidden=wing && next && frames.some(f=>f.ms>t && f.ms<next.ms && f.x<0);
  times.push(next && !hidden?Math.round(next.ms-t):null);
}
const pcm=readFileSync('pcm.csv','utf8').trim().split(/\r?\n/).map(line=>line.split(',').map(Number));
const sorted=times.filter(x=>x!==null).sort((a,b)=>a-b),n=sorted.length;
console.log(JSON.stringify({frames:frames.length,duration,paintFPS:(frames.length-1)/duration,
 bytesPerSecond:(end.bytes-start.bytes)/duration,setupBytes:start.bytes,
 copied:frames.filter(f=>f.copy).length,scrolling:frames.filter(f=>f.scroll).length,missing:end.seq-start.seq+1-frames.length,
 nonzero:pcm.filter(r=>r[3]>0).length,audioSeconds:pcm.reduce((sum,[n,rate,c])=>sum+n/(rate*c),0),
 matched:n,median:n?(sorted[(n-1)>>1]+sorted[n>>1])/2:null,p95:sorted[Math.ceil(n*.95)-1],times}));

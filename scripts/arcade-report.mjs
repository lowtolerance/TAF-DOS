// General Relay rbi-internet CSV, with RBI_STATE=1 and RBI_CHECK=0.
// Only match a transition from the preceding painted player position.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const rows=name=>readFileSync(name+'.csv','utf8').trim().split(/\r?\n/).slice(1).map(line=>line.split(','));
const frames=rows('frames').map(row=>{
  const head=Buffer.from(row[10],'hex').toString();
  const [,crc,x]=head.match(/^\{"crc":(\d+),"title":"(\d+)"/)??[];
  assert.equal(+crc,+row[5],'RBI image mismatch');
  return {ms:+row[0],seq:+row[2],bytes:+row[7],x:+x};
});
const start=frames[0],end=frames.at(-1),duration=(end.ms-start.ms)/1000;
const keys=rows('keys').filter(k=>+k[2]===0);
const times=[];
for(const [i,k] of keys.entries()){
  const t=+k[0],before=frames.findLast(f=>f.ms<=t);
  assert.ok(before && [49,50].includes(+k[1]));
  const next=frames.find(f=>f.ms>t && f.ms<+(keys[i+1]?.[0]??Infinity) && f.x!==before.x);
  if(next && next.x===before.x+(+k[1]===49?-16:16)) times.push(next.ms-t);
}
times.sort((a,b)=>a-b);
const pcm=readFileSync('pcm.csv','utf8').trim().split(/\r?\n/).map(line=>line.split(',').map(Number));
const changes=frames.filter((f,i)=>i && f.x!==frames[i-1].x).length;
console.log(JSON.stringify({frames:frames.length,duration,paintFPS:(frames.length-1)/duration,
  bytesPerSecond:(end.bytes-start.bytes)/duration,setupBytes:start.bytes,changes,keys:keys.length,
  missing:end.seq-start.seq+1-frames.length,nonzero:pcm.filter(r=>r[3]>0).length,
  audioSeconds:pcm.reduce((sum,[n,rate,c])=>sum+n/(rate*c),0),times}));
assert.equal(times.length,keys.length);
assert.ok(keys.length && pcm.some(r=>r[3]>0));

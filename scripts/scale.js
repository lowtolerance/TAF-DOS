// No live board, caller data, games or listener. See docs/scale.md.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startTafDos } from '../src/index.js';

const count = Number(process.argv[2] ?? 50), width = Number(process.argv[3] ?? 2);
if (!Number.isInteger(count) || count < 1 || count > 200 ||
    !Number.isInteger(width) || width < 1 || width > 8) throw Error('Usage: node scripts/scale.js [1-200 callers] [1-8 launches at once]');
const rounds = 5;
const program = Buffer.from('fcba7a01b8003dcd21726a89c3ba9401b90800b43fcd21725c83f8087557b43ecd217251bafb03b003eebe9401b90800baf803aceee2fcbafe03eca880740d4aeca80174f2baf803eceeebebba870131c9b43ccd21721e89c3ba9401b90800b440cd21721083f808750bb43ecd217205b8004ccd21b8014ccd21443a5c4944454e542e42494e00433a5c53415645442e42494e000000000000000000','hex'); // scripts/scale.S
const now = () => performance.now();
const round = n => Math.round(n * 100) / 100;
const available = () => Math.floor(process.availableMemory() / 2**20);
let low = available();
const started = now(), free = low;
const sessions = [], delays = [];
const root = mkdtempSync(join(tmpdir(),'taf-scale-'));
const failed = Promise.withResolvers();
failed.promise.catch(()=>{});
const stop = reason => failed.reject(new Error(reason));
process.once('SIGINT',()=>stop('Interrupted'));
process.once('SIGTERM',()=>stop('Terminated'));
const watchdog = setInterval(() => {
  low = Math.min(low,available());
  if (low < 768) stop('Stopped below 768 MiB available');
}, 250);

async function within(promise,step) {
  const timer = setTimeout(()=>stop('Timeout waiting for ' + step),45000);
  try { return await Promise.race([promise,failed.promise]); }
  finally { clearTimeout(timer); }
}
function stats(values) {
  const sorted=values.toSorted((a,b)=>a-b);
  const at=p=>round(sorted[Math.ceil(sorted.length*p)-1]);
  return {n:sorted.length,p50:at(.50),p95:at(.95),p99:at(.99),max:at(1)};
}
async function rss() {
  const readings=await within(Promise.all(sessions.map(s=>s.vm.usage())),'memory samples');
  const seen=new Set();
  const values=readings.map((sample,i)=>{
    assert.equal(sample?.pid,sessions[i].vm.pid);
    assert.ok(sample.rss>0 && Number.isSafeInteger(sample.rss));
    seen.add(sample.pid);
    return sample.rss/2**20;
  });
  assert.equal(seen.size,count,'expected a different guest process for every session');
  return {sumMiB:round(values.reduce((a,b)=>a+b,0)),perGuestMiB:stats(values)};
}
function launch(i) {
  const directory = join(root,'seat'+i);
  mkdirSync(directory);
  writeFileSync(join(directory,'SCALE.COM'),program);
  const token = Buffer.from([0xdb,0xb2,0xb1,0xb0,i,255-i,0x80,0xff]);
  const guest = {i,directory,token,begin:now(),phases:[],received:0,expected:token,gate:Promise.withResolvers()};
  guest.vm = startTafDos({directory,drops:{'IDENT.BIN':token},command:'SCALE.COM',
    lowMemory:process.env.TAF_DOS_LOW_MEMORY==="1",warmBoot:true,paceSerial:true,onPhase:p=>guest.phases.push(p)},bytes=>{
    if (guest.first === undefined) guest.first = now()-guest.begin;
    for(const b of bytes) {
      if (guest.expected[guest.received++] !== b) {
        stop('Unexpected byte or crossed caller output at seat '+i);
        return;
      }
    }
    if (guest.received === guest.expected.length) guest.gate.resolve(now());
  });
  guest.done=guest.vm.done.then(reason=>{
    guest.exit=now();
    if (reason || !guest.drop) stop('Seat '+i+' stopped: '+(reason||'early exit'));
    return reason;
  });
  sessions.push(guest);
  return guest;
}
async function run() {
  for(let i=0;i<count;i+=width) {
    const next = Math.min(width,count-i);
    if (available() < 1024+next*256) throw Error('Insufficient RAM headroom to admit more guests');
    const seats=Array.from({length:next},(_,j)=>launch(i+j+1));
    await within(Promise.all(seats.map(s=>s.gate.promise)),'guest startup');
    for (const s of seats) assert.deepEqual(s.phases,['resumed','connected'],'run node scripts/preboot.js for the current guest build');
    console.error('Ready',sessions.length,'of',count,'available MiB',available());
  }
  const atCapacity=now();
  await within(sleep(1000),'all guests idle together');
  const memory=await rss();
  for(let r=0;r<rounds;r++) {
    await within(sleep(350),'idle before echo');
    const replies = sessions.map(s=>{
      s.expected=Buffer.from([(s.i+53*r)&255]);
      s.received=0;
      s.gate=Promise.withResolvers();
      const sent=now();
      s.vm.write(s.expected);
      return s.gate.promise.then(end=>delays.push(end-sent));
    });
    await within(Promise.all(replies),'all simultaneous echoes');
  }
  const overlap = now()-atCapacity;
  for(let i=0;i<count;i+=width) {
    const seats=sessions.slice(i,i+width);
    for (const s of seats) { s.drop=now(); s.vm.drop(); }
    await within(Promise.all(seats.map(s=>s.done)),'DCD loss and writeback');
    for (const s of seats) {
      assert.equal(await s.done,null);
      assert.deepEqual(readFileSync(join(s.directory,'SAVED.BIN')),s.token);
      assert.deepEqual(readdirSync(s.directory).sort(),['SAVED.BIN','SCALE.COM']);
      assert.ok(!existsSync(join(root,'.taf-dos-seat'+s.i)));
    }
  }
  // Surface any failure that raced with the final worker close.
  await within(sleep(5),'cleanup');
  assert.equal(delays.length,count*rounds);
  assert.equal(readdirSync(root).length,count);
  console.log(JSON.stringify({platform:process.platform,node:process.version,guests:count,ramMiB:16,lowMemory:process.env.TAF_DOS_LOW_MEMORY==='1',
    simultaneousWarmGuests:count,rampWidth:width,echoRounds:rounds,saves:count,
    firstByteMs:stats(sessions.map(s=>s.first)),echoMs:stats(delays),
    disconnectMs:stats(sessions.map(s=>s.exit-s.drop)),overlapMs:round(overlap),
    availableBeforeMiB:free,minimumSampledAvailableMiB:low,guestRSS:memory,
    elapsedMs:round(now()-started)},null,2));
}
try { await run(); }
finally {
  clearInterval(watchdog);
  for (const s of sessions) if (!s.exit) s.vm.kill();
  await Promise.allSettled(sessions.map(s=>s.done));
  rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}

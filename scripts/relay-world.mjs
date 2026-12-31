// Each room deliberately uses the same network and node IDs. Only the DOS
// guests pass the token. The host advances from the observed ANSI 16 screens.
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {startTafDos,createDosNetwork} from '../src/index.js';
import {relayD15} from '../test/relay-d15.js';
import {guestView,wireUpdate} from './catalog-ui.mjs';

const now=()=>performance.now();
const round=n=>Math.round(n*100)/100;
const hex=(n,width)=>n.toString(16).toUpperCase().padStart(width,'0');
const available=()=>Math.floor(process.availableMemory()/2**20);
function timings(values) {
  const sorted=values.toSorted((a,b)=>a-b);
  const at=q=>round(sorted[Math.ceil(q*sorted.length)-1]);
  return {samples:values.length,p50:at(.50),p95:at(.95),max:at(1)};
}
export function relaySettings({worlds=2,players=2,seconds=30,...extra}={}) {
  if (Object.keys(extra).length || !Number.isInteger(worlds) || worlds<1 || worlds>4 ||
      !Number.isInteger(players) || players<2 || players>8 || worlds*players>8 ||
      !Number.isInteger(seconds) || seconds<0 || seconds>3600)
    throw Error('Use 1–4 worlds with 2–8 players each, at most eight guests and 0–3600 seconds');
  return {worlds,players,seconds};
}

// Keep observer state small. No packet decoding, special guest APIs, or
// inference from a successful send. A lap needs every guest screen to agree.
export function beaconStatus(view,world,node,players) {
  const {cols,rows,data}=view;
  if (cols!==80 || rows!==25) return;
  const ascii=Buffer.alloc(2000);
  for (let i=0;i<ascii.length;i++) ascii[i]=data[i*2];
  const text=ascii.toString('latin1');
  const status=text.slice(12*80+36,12*80+44).trim();
  if (status.startsWith('FAIL')) throw Error('Beacon '+world+'/'+node+' '+status);
  if (status!=='READY' && !/^LAP [0-9A-F]{4}$/.test(status)) return;
  assert.ok(text.includes('WORLD '+hex(world,2)),'Wrong world on screen');
  assert.ok(text.includes('NODE '+node+' / '+players),'Wrong seat on screen');
  return status==='READY'?0:parseInt(status.slice(4),16);
}

export async function runRelayWorlds(options={}, {signal,onScreen,onProgress}={}) {
  const {worlds,players,seconds}=relaySettings(options);
  signal?.throwIfAborted();
  if (available()<768+worlds*players*320) throw Error('Insufficient free RAM for disposable guests');
  const rooms=[],seats=[],latencies=[],started=now();
  const root=mkdtempSync(join(tmpdir(),'taf-d15-'));
  let failed,closing=false,samples=0,peakMiB=0,firstMiB,lastMiB,low=available();
  function stop(error) {failed??=error;waiter?.reject(failed);}
  const abort=()=>stop(signal.reason);
  signal?.addEventListener('abort',abort,{once:true});
  const watch=setInterval(()=>{
    low=Math.min(low,available());
    if (low<768) stop(Error('Stopped below 768 MiB available'));
  },500);
  // Use a fresh deferred on every operation. Attaching one callback per
  // lap to an unresolved global promise would retain an entire long run.
  let waiter;
  async function within(work,label,ms=15000) {
    if (failed) throw failed;
    waiter=Promise.withResolvers();
    const timer=setTimeout(()=>stop(Error('Timed out waiting for '+label)),ms);
    try {return await Promise.race([work,waiter.promise]);}
    finally {clearTimeout(timer);waiter=undefined;}
  }
  function launch(directory,world,node,room) {
    const seat={world,node,pan:{},bytes:0,frames:0,expected:0,seen:-1,gate:Promise.withResolvers()};
    const guest=startTafDos({directory,command:'BEACON.COM',warmBoot:true,display:'vga',
      virtualDisk:{mode:'scratch'},network:room.port({node,ipx:true}),fps:30,
      onFrame(frame) {
        if (failed || closing) return;
        try {
          const view=guestView(frame,80,25,seat.pan);
          const delta=wireUpdate(view,seat.previous);
          assert.doesNotMatch(delta,/\x1b\[[0-9;]*(?:38|48);[25];/);
          seat.previous=view;
          seat.bytes+=Buffer.byteLength(delta);
          seat.frames++;
          if (frame.mode!=='text') return;
          const lap=beaconStatus(view,world,node,players);
          if (lap===undefined || lap===seat.seen) return;
          assert.equal(lap,seat.expected,'Guest skipped or replayed a lap');
          seat.seen=lap;
          seat.gate.resolve(now());
          onScreen?.({world,node,lap,view});
        } catch (e) {stop(e);}
      }});
    seat.guest=guest;
    seats.push(seat);
    guest.done.then(reason=>{
      if (!closing || reason) stop(Error('Seat '+world+'/'+node+' stopped: '+(reason??'early exit')));
    });
  }
  async function sample() {
    const data=await within(Promise.all(seats.map(s=>s.guest.usage())),'guest memory');
    const ids=new Set();
    let bytes=0;
    for (const [i,usage] of data.entries()) {
      assert.equal(usage?.pid,seats[i].guest.pid);
      assert.ok(usage.rss>0);
      ids.add(usage.pid);
      bytes+=usage.rss;
    }
    assert.equal(ids.size,seats.length);
    lastMiB=round(bytes/2**20);
    firstMiB??=lastMiB;
    peakMiB=Math.max(peakMiB,lastMiB);
    samples++;
  }
  try {
    for(let world=1;world<=worlds;world++) {
      const room=createDosNetwork({network:0x01020304,limit:players});
      rooms.push(room);
      const directory=join(root,'world'+world);
      mkdirSync(directory);
      writeFileSync(join(directory,'BEACON.COM'),relayD15({count:players,world}));
      for(let node=1;node<=players;node++) launch(directory,world,node,room);
    }
    await within(Promise.all(seats.map(s=>s.gate.promise)),'guest startup',45000);
    const readyMs=round(now()-started);
    await sample();
    const start=now();
    let lap=0,nextSample=start+10000;
    do {
      const sent=now();
      lap++;
      for (const s of seats) {
        s.expected=lap;
        s.gate=Promise.withResolvers();
      }
      for (const s of seats) if (s.node===1) s.guest.key('g');
      const seen=await within(Promise.all(seats.map(s=>s.gate.promise)),'lap '+lap);
      for (const [i,room] of rooms.entries()) {
        const expected=players*lap;
        assert.deepEqual(room.stats(),{nodes:players,packets:expected,delivered:expected,dropped:0,serialBytes:0});
        latencies.push(Math.max(...seen.slice(i*players,(i+1)*players))-sent);
      }
      if (now()>=nextSample) {
        await sample();
        onProgress?.({seconds:round((now()-start)/1000),lap,guestMiB:lastMiB});
        nextSample=now()+10000;
      }
      // Limit starting laps to ten per second. Even at the maximum
      // duration the 16-bit guest sequence number never wraps.
      const delay=Math.ceil(100-(now()-sent));
      if (delay>0) await within(sleep(delay),'inter-lap delay');
    } while (lap<3 || now()-start<seconds*1000);
    const activeSeconds=round((now()-start)/1000);
    await sample();
    closing=true;
    for (const s of seats) s.guest.key('q');
    const results=await within(Promise.all(seats.map(s=>s.guest.done)),'guest exit',30000);
    if (failed) throw failed;
    for(const [i,s] of seats.entries()) {
      assert.equal(results[i],null);
      assert.equal(s.guest.exitCode,0);
    }
    const networks=rooms.map(room=>room.stats());
    for(const stats of networks) assert.deepEqual(stats,{nodes:0,packets:lap*players,
      delivered:lap*players,dropped:0,serialBytes:0});
    return {worlds,playersPerWorld:players,requestedSeconds:seconds,activeSeconds,readyMs,
      lapsPerWorld:lap,lapToAllScreensMs:timings(latencies),networks,
      guestRssMiB:{samples,first:firstMiB,last:lastMiB,peak:peakMiB},lowestFreeMiB:low,
      ansi16:seats.map(({world,node,bytes,frames})=>({world,node,bytes,frames}))};
  } finally {
    closing=true;
    clearInterval(watch);
    signal?.removeEventListener('abort',abort);
    for (const room of rooms) room.close();
    for (const {guest} of seats) guest.kill();
    await Promise.all(seats.map(s=>s.guest.done));
    rmSync(root,{recursive:true,force:true,maxRetries:5});
  }
}

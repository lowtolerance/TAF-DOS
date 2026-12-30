import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startTafDos,createDosNetwork} from '../src/index.js';
import {ipxProbe} from './ipx-probe.js';

function fixture(t) {
  const directory=mkdtempSync(join(tmpdir(),'taf-ipx-'));
  const guests=[];
  const stop=()=>guests.forEach(guest=>guest.kill());
  const timer=setTimeout(stop,40000);
  t.after(async()=>{
    clearTimeout(timer);
    stop();
    await Promise.all(guests.map(guest=>guest.done));
    rmSync(directory,{recursive:true,force:true,maxRetries:5});
  });
  writeFileSync(join(directory,'PROBE.COM'),ipxProbe);
  return (network,onData)=>{
    const guest=startTafDos({directory,command:'PROBE.COM',warmBoot:true,
      virtualDisk:{mode:'scratch'},network},onData);
    guests.push(guest);
    return guest;
  };
}

test('IPX installation check reports absent on a regular FreeDOS serial door',async t=>{
  let output='';
  const guest=fixture(t)(undefined,bytes=>{output+=bytes.toString('latin1');});
  assert.equal(await guest.done,null);
  assert.equal(output,'N');
});

test('two FreeDOS guests exchange fragmented IPX broadcast and unicast packets with listen callbacks',async t=>{
  const start=fixture(t);
  const lan=createDosNetwork({network:0x01020304});
  t.after(()=>lan.close());
  const output=['',''];
  // Wait for both real listeners instead of relying on the relative boot
  // times. Keep the responder alive until its answer is checked in DOS.
  const guests=[1,2].map((node,i)=>start(lan.port({node,ipx:true}),bytes=>{
    output[i]+=bytes.toString('latin1');
    if (output.every(s=>s==='R')) guests[0].write(Buffer.from('G'));
    else if (i===0 && output[0]==='RK') guests[1].write(Buffer.from('G'));
  }));
  const results=await Promise.all(guests.map(async(guest,i)=>{
    const error=await guest.done;
    if (error || output[i]!=='RK') guests[1-i].kill();
    return error;
  }));
  const detail=JSON.stringify({results,output});
  assert.deepEqual(results,[null,null],detail);
  assert.deepEqual(output,['RK','RK'],detail);
  assert.deepEqual(lan.stats(),{nodes:0,packets:2,delivered:2,dropped:0,serialBytes:0});
});

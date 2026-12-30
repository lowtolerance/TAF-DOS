import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDosNetwork, startTafDos } from '../src/index.js';
import { serialProbe } from './network-serial.js';

for (const serial of ['cable','modem']) {
  const modem=serial==='modem';
  const link=modem ? 'Hayes dial, RING and answer' : 'null modem cable';
  test('FreeDOS COM1 '+link+' exchanges all 256 bytes both ways', {timeout:60000}, async t=>{
    const directory=mkdtempSync(join(tmpdir(),'taf-com1-'));
    const lan=createDosNetwork(), guests=[], screens=['',''];
    const stop=()=>guests.forEach(guest=>guest.kill());
    const timer=setTimeout(stop,45000);
    t.after(async()=>{
      clearTimeout(timer);
      stop();
      await Promise.all(guests.map(guest=>guest.done));
      lan.close();
      rmSync(directory,{recursive:true,force:true,maxRetries:5});
    });
    writeFileSync(join(directory,'TEST.COM'),serialProbe);

    // Only supply the role and final exit key through the VGA keyboard.
    // All dialing, carrier checks and binary I/O happen in the two guests.
    let started=false, verified=false, terminalBytes=0;
    function draw(i,frame) {
      if (!frame.bytes || verified) return;
      screens[i]=Buffer.from(frame.bytes).toString('latin1').replace(/\s+/g,' ').trim();
      if (!started && screens.every(s=>s.includes('COM1 READY'))) {
        started=true;
        guests[1].key(modem?'4':'2');
        guests[0].key(modem?'3':'1');
      }
      // Keep the line connected until both DOS programs have succeeded.
      if (screens[0].includes('RX FF-00 OK') && screens[1].includes('RX 00-FF OK')) {
        verified=true;
        for (const guest of guests) guest.key('enter');
      }
    }
    for (let i=0;i<2;i++) {
      const node=i+1;
      const network=lan.port(modem ? {node,serial,number:i?'2002':'1001'} : {node,serial,peer:3-node});
      const guest=startTafDos({
        directory,network,command:'TEST.COM',display:'vga',warmBoot:true,
        virtualDisk:{mode:'scratch'},onFrame:frame=>draw(i,frame)
      },bytes=>{terminalBytes+=bytes.length;});
      guests.push(guest);
      guest.done.then(error=>{if (error) stop();});
    }
    const results=await Promise.all(guests.map(guest=>guest.done));
    assert.deepEqual(results,[null,null],JSON.stringify({results,screens}));
    assert.ok(verified,screens.join('\n'));
    assert.equal(terminalBytes,0,'COM1 must not leak into the terminal');
    assert.equal(lan.stats().serialBytes,512+(modem?'ATDT2002\rATA\r'.length:0));
    assert.equal(lan.stats().nodes,0);
    for (const screen of screens) assert.match(screen,/DCD HIGH/);
    if (modem) {
      assert.match(screens[0],/DIAL 2002 CONNECT 38400 DCD HIGH/);
      assert.match(screens[1],/RING \/ ATA CONNECT 38400 DCD HIGH/);
    }
  });
}

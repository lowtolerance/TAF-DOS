import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createDosApi,createDosNetwork,startTafDos} from '../src/index.js';
import {lines} from '../src/machine.js';
import {sdkDemo} from '../examples/sdk/demo.js';
import {idleProgram} from './idle-program.js';

const skip=!existsSync(new URL('../assets/boot.img',import.meta.url)) && !process.env.TAF_DOS_REQUIRE_SOURCE
  ? 'Provision the FreeDOS assets to run the live probe' : false;

// The raw BIOS probes verify individual HLT decisions. Exercise the actual
// FreeCOM boot line and resident driver alongside TAF.SYS and the IPX TSR.
for (const enabled of [true,false]) {
  test('FreeDOS BIOS polling, wake, redraw and TAF.SYS/IPX with keyboard idle '+
    (enabled?'default':'disabled'),{skip,timeout:45000},async t=>{
    const directory=mkdtempSync(join(tmpdir(),'taf-idle-'));
    const room=createDosNetwork({network:8});
    let guest;
    t.after(async()=>{
      guest?.kill();
      await guest?.done;
      room.close();
      rmSync(directory,{recursive:true,force:true,maxRetries:4});
    });
    writeFileSync(join(directory,'POLL.COM'),idleProgram());
    writeFileSync(join(directory,'TAF.COM'),sdkDemo);
    writeFileSync(join(directory,'RUN.BAT'),lines('@echo off','POLL.COM','TAF.COM'));
    const ready=Promise.withResolvers(), first=Promise.withResolvers();
    const spinner=new Set();
    let report='';
    guest=startTafDos({directory,command:'RUN.BAT',display:'vga',fps:20,
      ...(enabled?{}:{idleKeys:false}),
      before:[enabled?'if not exist D:\\TAFIDLE.COM goto bad':'if exist D:\\TAFIDLE.COM goto bad'],
      apiDriver:'sys',doorApi:createDosApi({grants:['network','session']}),
      network:room.port({node:3,ipx:true}),
      onFrame({bytes}) {
        if (!bytes) return;
        const text=Buffer.from(bytes).toString('latin1');
        if (text.startsWith('READY ')) ready.resolve();
        if (text.startsWith('READY a')) first.resolve();
        if (text.startsWith('READY abc ACTIVE') && spinner.size<4) {
          spinner.add(bytes[79]);
          if (spinner.size===4) guest.key('enter');
        }
        if (text.includes('driver=sys')) report=text;
      }
    });
    const timer=setTimeout(()=>guest.kill(),30000);
    const wait=async (event,label)=>{
      await Promise.race([event.promise,guest.done.then(error=>{throw Error('Waiting for '+label+': '+error);})]);
    };
    try {
      await wait(ready,'BIOS poll');
      await delay(650); // Allow the 300 ms still-screen policy to engage.
      const start=performance.now(), before=await guest.usage();
      await delay(500);
      const after=await guest.usage();
      assert.ok(before && after);
      const cpu=after.cpu.user+after.cpu.system-before.cpu.user-before.cpu.system;
      t.diagnostic('quiet poll CPU '+Math.round(cpu/1000)+' ms over '+Math.round(performance.now()-start)+' ms');
      guest.key('a');
      await wait(first,'wake key');
      await delay(500); // Settle again with the enhanced BIOS status check.
      guest.key('b');
      guest.key('c');
      assert.equal(await guest.done,null);
      assert.equal(guest.exitCode,0);
      assert.equal(spinner.size,4);
      assert.match(report,/driver=sys display=vga sound=0 fossil=0/);
      assert.match(report,/net=8 node=3 ipx=1 serial=off/);
      assert.equal(room.stats().nodes,0);
    } finally {clearTimeout(timer);}
  });
}

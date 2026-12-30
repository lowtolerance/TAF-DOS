import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTafDos } from '../src/index.js';
import { mouseProbe } from './mouse.js';

test('VGA pointer reaches the guest PS/2 controller as signed motion, drag, clicks and release',
  {timeout:30000},async t=>{
    const directory=mkdtempSync(join(tmpdir(),'taf-ps2-'));
    t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:4}));
    writeFileSync(join(directory,'MOUSE.COM'),mouseProbe);
    let sent=false;
    const guest=startTafDos({directory,command:'MOUSE.COM',warmBoot:true,display:'vga',
      onFrame(frame) {
        if (sent || frame.mode!=='text' || !Buffer.from(frame.bytes).includes('PS2 READY')) return;
        sent=true;
        guest.pointer({dx:17,dy:9,left:true});
        guest.pointer({dx:-13,dy:-5,left:true});
        guest.pointer({middle:true});
        guest.pointer({right:true});
        guest.pointer({});
      },
    });
    t.after(()=>guest.kill());
    assert.equal(await guest.done,null);
    assert.equal(guest.exitCode,0);
    assert.ok(sent);
    assert.deepEqual([...readFileSync(join(directory,'MOUSE.BIN'))],[
      0x28,17,247, // PS/2 positive Y points up
      0x09,0,0,    // left down
      0x19,243,5,  // drag with negative X
      0x0c,0,0,    // middle only
      0x0a,0,0,    // right only
      0x08,0,0,    // release
    ]);
  });

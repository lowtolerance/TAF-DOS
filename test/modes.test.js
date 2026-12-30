import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTafDos } from '../src/index.js';
import { modesProbe } from './modes.js';

// A key gates each change. Ignore intermediate states while the BIOS clears
// the display or programs registers one at a time.
test('FreeDOS BIOS CGA, planar VGA, Mode X flips, DAC cycling, VBE and return to text',
  {timeout:45000},async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf-modes-'));
  writeFileSync(join(directory,'MODES.COM'),modesProbe);
  const expected=[
    ['cga',320,200,1,0x57ffff],
    ['planar',640,480,4,0xa80000],
    ['mode-x',320,200,1,0x0000a8],
    ['mode-x',320,200,2,0x00a800],
    ['mode-x',320,200,2,0xff00ff],
    ['svga',800,600,9,0x5757ff],
  ];
  let stage=0, prior;
  const guest=startTafDos({directory,command:'MODES.COM',display:'vga',warmBoot:true,onFrame(f){
    if (stage===expected.length && f.bytes?.[0]===0xc9) {
      stage++;
      guest.key('enter');
      return;
    }
    if (!f.indices || stage>=expected.length) return;
    const [layout,w,h,index,rgb]=expected[stage];
    if (f.layout!==layout || f.width!==w || f.height!==h ||
        f.indices[0]!==index || Buffer.from(f.rgba.subarray(0,3)).readUIntBE(0,3)!==rgb) return;
    assert.equal(f.indices.length,w*h);
    assert.equal(f.palette.length,768);
    assert.equal(Buffer.from(f.palette).readUIntBE(index*3,3),rgb);
    if (stage===3) prior=f.indices;
    if (stage===4) assert.deepEqual(f.indices,prior);
    stage++;
    guest.key('enter');
  }});
  const timer=setTimeout(()=>guest.kill(),35000);
  t.after(async()=>{
    clearTimeout(timer);
    guest.kill();
    await guest.done;
    rmSync(directory,{recursive:true,force:true,maxRetries:4});
  });
  const result=await guest.done;
  assert.equal(stage,expected.length+1,'stopped at guest stage '+stage);
  assert.equal(result,null);
});

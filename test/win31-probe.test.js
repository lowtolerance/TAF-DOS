import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startTafDos} from '../src/index.js';
import {guestView,wireUpdate} from '../scripts/catalog-ui.mjs';
import {win31Probe} from './win31-probe.js';

const build=process.platform==='linux' && process.arch==='x64' &&
  ['as','ld'].every(name=>spawnSync(name,['--version']).status===0);
test('D16 VGA and extended memory probe matches its assembly source',
  {skip:!build && 'requires GNU binutils for x86'},()=>{
    const script=fileURLToPath(new URL('../scripts/win31-probe-build.mjs',import.meta.url));
    execFileSync(process.execPath,[script,'--check']);
  });

const skip=!existsSync(new URL('../assets/boot.img',import.meta.url)) && !process.env.TAF_DOS_REQUIRE_SOURCE
  ? 'Provision the FreeDOS assets to run the D16 hardware checks' : false;
async function checkProbe(xms,inspect) {
  const directory=mkdtempSync(join(tmpdir(),'taf-d16-probe-'));
  let guest,timer,failure;
  try {
    writeFileSync(join(directory,'PROBE.COM'),win31Probe);
    guest=startTafDos({directory,command:'PROBE.COM',display:'vga',xms,memsize:16,
      virtualDisk:{mode:'scratch'},idleKeys:false,warmBoot:false,fps:30,
      onFrame(frame) {
        try {inspect(frame,guest);}
        catch (err) {failure??=err;guest.kill();}
      }
    });
    timer=setTimeout(()=>guest.kill(),35000);
    const error=await guest.done;
    if (failure) throw failure;
    return {error,exit:guest.exitCode};
  } finally {
    clearTimeout(timer);
    guest?.kill();
    await guest?.done;
    rmSync(directory,{recursive:true,force:true,maxRetries:5});
  }
}

test('D16 FreeDOS XMS copy, protected-mode round trip, VGA 12h and PS/2 input',
  {skip,timeout:45000},async()=>{
    let stage=0;
    const result=await checkProbe(true,(frame,guest)=>{
      if (stage===0 && frame.bytes?.includes('D16 XMS OK')) {
        stage++;
        guest.key('enter');
      } else if (stage===1 && frame.layout==='planar' && frame.indices?.at(-1)===15) {
        assert.deepEqual([frame.width,frame.height,frame.indices[0]],[640,480,1]);
        const strip=frame.indices.subarray(479*640);
        for (let x=0;x<640;x++) assert.equal(strip[x],Math.floor(x/40));
        const view=guestView(frame,80,25,{}), inks=new Set();
        for (let i=1;i<view.data.length;i+=2) {
          inks.add(view.data[i]&15);
          inks.add(view.data[i]>>4);
        }
        assert.equal(inks.size,16);
        assert.doesNotMatch(wireUpdate(view),/\x1b\[[0-9;]*(?:38|48);[25];/);
        stage++;
        guest.pointer({dx:12});
        guest.pointer({dy:12});
        guest.pointer({left:true});
        guest.pointer({});
      } else if (stage===2 && frame.indices?.[0]===10) {
        stage++;
        guest.key('enter');
      } else if (stage===3 && frame.bytes?.includes('D16 BACK IN DOS')) stage++;
    });
    assert.deepEqual(result,{error:null,exit:0});
    assert.equal(stage,4);
  });

test('D16 hardware check refuses to pass without the XMS manager',
  {skip,timeout:45000},async()=>{
    let failed=false;
    const result=await checkProbe(false,(frame,guest)=>{
      if (!failed && frame.bytes?.includes('D16 PROBE FAILED')) {
        failed=true;
        guest.key('enter');
      }
      assert.ok(!frame.bytes?.includes('D16 XMS OK'));
    });
    assert.equal(result.exit,1);
    assert.ok(failed);
    assert.ok(result.error);
  });

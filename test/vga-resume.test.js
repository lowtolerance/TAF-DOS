import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startTafDos} from '../src/index.js';
import {lines} from '../src/machine.js';
import {readDisk} from '../src/disk.js';
import {leaseDisk,openVirtualDisk} from '../src/virtual-disk.js';
import {slot} from '../src/session-state.js';
import {videoProbe} from './video.js';

// VIDEO.COM waits for an A in text mode, an up arrow in mode 13h, then
// Enter with its custom font installed. No program-side save or redraw.
test('FreeDOS resumes a private indexed screen and custom font in fresh VGA workers',
  {timeout:90000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'taf-vga-resume-'));
  const directory=join(root,'seed');
  const virtualDisk={mode:'private',root:join(root,'disks'),owner:1,generation:'a',door:'sample'};
  const checkpoint={root:join(root,'snapshots'),owner:'account-1'};
  const profile={directory,virtualDisk,checkpoint,display:'vga',command:'RUN.BAT',warmBoot:false};
  let current;
  t.after(async()=>{
    current?.kill();
    await current?.done;
    rmSync(root,{recursive:true,force:true,maxRetries:5});
  });
  mkdirSync(directory);
  writeFileSync(join(directory,'VIDEO.COM'),videoProbe);
  writeFileSync(join(directory,'RUN.BAT'),lines('@echo off','echo onC>OUT.TXT',
    'echo onD>D:\\TMP.TXT','VIDEO.COM','type D:\\TMP.TXT>>OUT.TXT','echo finished>>OUT.TXT'));
  const path=slot(profile);
  const seedFiles=['RUN.BAT','VIDEO.COM'];

  async function launch(handle,wantSuspend) {
    const phases=[];
    let failure;
    const guest=current=startTafDos({...profile,onPhase:p=>phases.push(p),onFrame(frame){
      // The host translates callback exceptions to terminal failures. Preserve
      // the specific assertion so diagnostics show the mismatched register.
      try { handle(guest,frame); }
      catch(error) { failure??=error; guest.kill(); }
    }});
    const timer=setTimeout(()=>guest.kill(),25000);
    try {
      const error=await guest.done;
      if(failure) throw failure;
      assert.equal(error,null);
      assert.equal(guest.suspended,wantSuspend);
      assert.equal(existsSync(path),wantSuspend);
      assert.deepEqual(readdirSync(directory).sort(),seedFiles);
      if(wantSuspend) assert.equal(readdirSync(virtualDisk.root).some(file=>file.endsWith('.td8')),false);
      return phases;
    } finally { clearTimeout(timer); }
  }

  let stage=0, image, font;
  const cold=await launch((guest,f)=>{
    if(stage===0 && f.bytes?.[0]===88 && f.bytes[1]===27) {
      stage++;
      guest.key('A');
    } else if(stage===1 && f.indices?.[0]===4 && f.indices.at(-1)===1) {
      assert.deepEqual([f.width,f.height],[320,200]);
      assert.deepEqual([...f.palette.subarray(12,15)],[168,0,0]);
      assert.deepEqual([...f.palette.subarray(3,6)],[0,0,168]);
      image=f;
      stage++;
      assert.equal(guest.suspend(),true);
      assert.equal(guest.suspend(),false);
    }
  },true);
  assert.equal(stage,2);
  assert.deepEqual(cold,['boot','connected']);

  const graphics=await launch((guest,f)=>{
    if(stage===2) {
      assert.equal(existsSync(path),false,'claim the checkpoint before the first frame');
      assert.equal(f.mode,'graphics');
      assert.deepEqual(f.palette,image.palette);
      assert.deepEqual(f.indices,image.indices);
      assert.deepEqual(f.rgba,image.rgba);
      stage++;
      guest.key('up');
    } else if(stage===3 && f.bytes?.[0]===88 && f.font?.a[88*32]===165) {
      font=f;
      stage++;
      assert.equal(guest.suspend(),true);
    }
  },true);
  assert.equal(stage,4);
  assert.deepEqual(graphics,['restored','connected']);

  const text=await launch((guest,f)=>{
    if(stage!==4) return;
    assert.equal(existsSync(path),false);
    assert.equal(f.mode,'text');
    assert.deepEqual(f.bytes,font.bytes);
    assert.deepEqual(f.fg,font.fg);
    assert.deepEqual(f.bg,font.bg);
    assert.deepEqual(f.font?.a,font.font.a);
    assert.equal(f.font.height,16);
    stage++;
    guest.key('enter');
  },false);
  assert.equal(stage,5);
  assert.deepEqual(text,['restored','connected']);

  // Reopen the durable disk through the normal lease and checksum path.
  // The only D: content that survives is what the resumed batch copied.
  const lease=leaseDisk(directory,virtualDisk);
  try {
    const files=readDisk(openVirtualDisk(directory,lease.profile).disk);
    assert.deepEqual(files.map(f=>f.path).sort(),['OUT.TXT',...seedFiles]);
    const output=files.find(f=>f.path==='OUT.TXT').data.toString('ascii');
    assert.match(output,/^onC\s+onD\s+finished\s*$/);
  } finally { lease.release(); }
});

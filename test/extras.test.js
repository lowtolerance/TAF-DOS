import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeDisk } from '../src/disk.js';
import { extraDisks, protectExtras } from '../src/extras.js';
import { DiskOverlay } from '../src/overlay.js';
import { startTafDos } from '../src/index.js';

test('logical E: and F: use the right LBA bases and reject writes spanning F:',()=>{
  const d=makeDisk([],{small:true});
  const entries=Array.from({length:75},(_,i)=>({path:'TEXT/MSG'+i+'.TXT',data:Buffer.from([i])}));
  const {disk,readOnlyStart}=extraDisks(d,entries);
  const table=446, sector=512;
  const logical=disk.readUInt32LE(table+16+8)*sector;
  assert.equal(logical,d.length);
  assert.equal(logical+disk.readUInt32LE(logical+table+16+8)*sector,readOnlyStart);
  for(const base of [logical,readOnlyStart]) {
    const boot=base+disk.readUInt32LE(base+table+8)*sector;
    assert.equal(disk.readUInt16LE(base+510),0xaa55);
    assert.equal(disk.readUInt32LE(boot+28),boot/sector);
    assert.equal(disk.readUInt16LE(boot+510),0xaa55);
  }
  // Attribute applied even to files in the second cluster of a subdirectory.
  for (const n of [0,74]) {
    const off=disk.indexOf(('MSG'+n).padEnd(8)+'TXT',readOnlyStart);
    assert.ok(off>readOnlyStart);
    assert.equal(disk[off+11],0x21);
  }
  const overlay=protectExtras(new DiskOverlay(disk),readOnlyStart);
  assert.throws(()=>overlay.set(readOnlyStart-sector,Buffer.alloc(1024),()=>{}),/Read-only/);
  assert.throws(()=>overlay.set(readOnlyStart+sector,Buffer.alloc(512),()=>{}),/Read-only/);
  assert.equal(overlay.dirty.size,0);
  overlay.set(readOnlyStart-sector,Buffer.alloc(512),()=>{});
  assert.equal(overlay.dirty.size,1);
  assert.throws(()=>extraDisks(d,[{path:'../X',data:Buffer.alloc(1)}]),/8.3/);
});

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'taf-vol-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const directory=join(root,'game'), resourceDir=join(root,'pack');
  mkdirSync(directory);
  mkdirSync(join(resourceDir,'TEXT'),{recursive:true});
  writeFileSync(join(resourceDir,'TEXT','MSG.TXT'),'ORIGINAL\r\n');
  return {directory,resourceDir};
}

async function guest(options,commands) {
  const phases=[];
  let text='';
  writeFileSync(join(options.directory,'RUNEXT.BAT'),['@echo off',...commands,'ver>nul',''].join('\r\n'));
  const instance=startTafDos({warmBoot:true,command:'RUNEXT.BAT',drops:{'NODE.TXT':Buffer.from('DROP\r\n')},
    ...options,onPhase:p=>phases.push(p)},b=>{text+=b.toString('latin1');});
  const timer=setTimeout(()=>instance.kill(),30000);
  try {
    const reason=await instance.done;
    assert.equal(reason,null,(reason??'')+' output: '+text);
    assert.ok(phases.includes('boot') && !phases.includes('resumed'));
    return text;
  } finally { clearTimeout(timer); }
}

test('FreeDOS keeps D: available, discards E: every time and protects F: resource files',async t=>{
  const {directory,resourceDir}=setup(t);
  const output=await guest({directory,resourceDir},[
    'type D:\\NODE.TXT>COM1',
    'echo %TEMP% %TMP%>COM1',
    'echo SESSION>E:\\SESSION.TMP',
    'type E:\\SESSION.TMP>COM1',
    'echo BAD>F:\\TEXT\\MSG.TXT',
    'echo BAD>F:\\NEW.TXT',
    'if exist F:\\NEW.TXT echo BAD>COM1',
    'md F:\\ADDED',
    'if exist F:\\ADDED\\NUL echo BAD>COM1',
    'F:',
    'echo BAD>NEW.TXT',
    'if exist NEW.TXT echo BAD>COM1',
    'type TEXT\\MSG.TXT>COM1',
    'C:',
  ]);
  assert.equal(output,'DROP\r\nE:\\ E:\\\r\nSESSION\r\nORIGINAL\r\n');
  assert.equal(readFileSync(join(resourceDir,'TEXT','MSG.TXT'),'ascii'),'ORIGINAL\r\n');
  assert.deepEqual(readdirSync(resourceDir),['TEXT']);
  assert.deepEqual(readdirSync(directory),['RUNEXT.BAT']);
  const temp=await guest({directory,tempDrive:true},[
    'if exist E:\\SESSION.TMP echo BAD>COM1',
    'echo FRESH>E:\\TEMP.TXT',
    'type E:\\TEMP.TXT>COM1',
  ]);
  assert.equal(temp,'FRESH\r\n');
});

test('shared DOS guests see large resource snapshots outside their game world',async t=>{
  const {directory,resourceDir}=setup(t);
  writeFileSync(join(resourceDir,'ASSETS.BIN'),Buffer.alloc(9*1024**2));
  const text=await guest({directory,resourceDir,shared:true},[
    'if exist F:\\ASSETS.BIN type F:\\TEXT\\MSG.TXT>COM1',
    'echo TEMP>E:\\WORK.DAT',
    'type E:\\WORK.DAT>COM1',
  ]);
  assert.equal(text,'ORIGINAL\r\nTEMP\r\n');
  assert.deepEqual(readdirSync(directory),['RUNEXT.BAT']);
});

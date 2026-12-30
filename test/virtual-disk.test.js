import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,existsSync,
  linkSync,symlinkSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { leaseDisk,openVirtualDisk,recoverVirtualDisk } from '../src/virtual-disk.js';
import { makeDisk,readDisk } from '../src/disk.js';
import { startTafDos } from '../src/index.js';
import { lines } from '../src/machine.js';

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'td8-')), game=join(dir,'seed');
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  mkdirSync(game);
  const seed=join(game,'PLAY.BAT');
  writeFileSync(seed,lines('@echo off','if exist SAVE.DAT type SAVE.DAT>COM1',
    'if not exist SAVE.DAT echo FRESH>COM1','copy D:\\USER.TXT SAVE.DAT >NUL'));
  return {game,seed,dir,profile:{mode:'private',door:'sample',owner:17,generation:'2026-01',root:join(dir,'store')}};
}
function open({game,profile},overrides={}) {
  const lease=leaseDisk(game,{...profile,...overrides});
  try {
    const guest=openVirtualDisk(game,lease.profile);
    return {...guest,release:lease.release};
  } catch (e) { lease.release(); throw e; }
}
const files=g=>readDisk(g.disk).map(e=>e.path);
function change(g,text='A') {
  g.disk.set(makeDisk([{path:'SAVE.DAT',data:Buffer.from(text)}]));
}

test('persistent FAT sectors, tombstones, scratch and independent caller namespaces',t=>{
  const f=fixture(t), a=open(f), b=open(f,{owner:18});
  assert.throws(()=>open(f),/locked/);
  change(a);
  a.commit();
  assert.deepEqual(files(b),['PLAY.BAT']);
  b.release(); a.release();
  const item=readdirSync(f.profile.root);
  assert.equal(item.length,1);
  assert.ok(readFileSync(join(f.profile.root,item[0])).length<8192);
  for (const opts of [{},{generation:'new'},{door:'other'}]) {
    const g=open(f,opts);
    assert.deepEqual(files(g),Object.keys(opts).length?['PLAY.BAT']:['SAVE.DAT']);
    g.release();
  }
  const scratch=openVirtualDisk(f.game,{mode:'scratch'});
  change(scratch);
  scratch.commit();
  assert.deepEqual(readdirSync(f.game),['PLAY.BAT']);
});

test('unsafe scopes, overlapping stores, unsafe trees and active hosts fail closed',t=>{
  const {game,profile,dir,seed}=fixture(t);
  for (const invalid of [{owner:0},{owner:'../caller'},{door:'../a'},{root:'relative'},
    {root:dir},{root:join(game,'new','root')},{quotaBytes:0},{generation:42}])
    assert.throws(()=>leaseDisk(game,{...profile,...invalid}),/Virtual disk/);
  assert.ok(!existsSync(join(game,'new')));
  for (const flags of [{shared:true},{checkpoint:{}},{maintenance:true},{nodeFiles:['DATA']},{resourceDir:dir}])
    assert.throws(()=>leaseDisk(game,profile,flags),/Virtual disk/);
  const alias=join(dir,'alias');
  symlinkSync(game,alias,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>leaseDisk(game,{...profile,root:join(alias,'store')}),/unsafe/);
  const l=leaseDisk(game,profile);
  assert.throws(()=>recoverVirtualDisk(game,profile),/live host/);
  const competing=spawnSync(process.execPath,['--input-type=module','-e',
    'import {leaseDisk} from "'+new URL('../src/virtual-disk.js',import.meta.url).href+'";'+
    'leaseDisk('+JSON.stringify(game)+','+JSON.stringify(profile)+')']);
  assert.equal(competing.status,1);
  assert.match(competing.stderr.toString(),/Virtual disk locked/);
  linkSync(seed,join(game,'OTHER.BAT'));
  assert.throws(()=>openVirtualDisk(game,l.profile),/ordinary/);
  l.release();
});

test('abandoned, malformed, over-quota and stale edits preserve the previous commit',t=>{
  const f=fixture(t), a=open(f);
  change(a); a.commit(); a.release();
  const save=join(f.profile.root,readdirSync(f.profile.root)[0]), committed=readFileSync(save);
  assert.throws(()=>open(f,{quotaBytes:100}),/oversized/);
  const b=open(f,{quotaBytes:committed.length});
  change(b,'b'.repeat(3000));
  assert.throws(()=>b.commit(),/quota/);
  b.disk.fill(0);
  assert.throws(()=>b.commit(),/geometry/);
  b.release();
  const c=open(f);
  change(c,'new');
  c.release();
  assert.throws(()=>c.commit(),/lease lost/);
  assert.deepEqual(readFileSync(save),committed);
  const edited=open(f);
  const other=Buffer.from(committed);
  other[other.length-1]^=1;
  writeFileSync(save,other);
  assert.throws(()=>edited.commit(),/save changed/);
  edited.release();
  assert.deepEqual(readFileSync(save),other);
  writeFileSync(save,committed);
  const d=open(f);
  writeFileSync(f.seed,'changed');
  assert.throws(()=>d.commit(),/seed changed/);
  d.release();
  assert.throws(()=>open(f),/seed or account/);
  assert.deepEqual(readFileSync(save),committed);
});

test('offline repair drops a dead host lease and incomplete stage, never a good delta',t=>{
  const f=fixture(t), a=open(f);
  change(a); a.commit(); a.release();
  const save=join(f.profile.root,readdirSync(f.profile.root)[0]);
  const worker=spawnSync(process.execPath,['--input-type=module','-e',
    'import {leaseDisk} from "'+new URL('../src/virtual-disk.js',import.meta.url).href+'";'+
    'leaseDisk('+JSON.stringify(f.game)+','+JSON.stringify(f.profile)+')']);
  assert.equal(worker.status,0,worker.stderr.toString());
  writeFileSync(save.replace(/\.td8$/,'.part'),'partial');
  assert.throws(()=>open(f),/locked/);
  assert.deepEqual(recoverVirtualDisk(f.game,f.profile),{saved:true,discarded:true,released:true});
  const b=open(f);
  assert.deepEqual(files(b),['SAVE.DAT']);
  b.release();
  const bytes=readFileSync(save);
  bytes[bytes.length-1]^=1;
  writeFileSync(save,bytes);
  assert.throws(()=>open(f),/damaged save/);
  linkSync(save,save+'.alias');
  assert.throws(()=>open(f),/unsafe/);
});

test('FreeDOS publishes only private success, isolates D: and discards scratch changes',{timeout:60000},async t=>{
  const {game,profile}=fixture(t);
  writeFileSync(join(game,'FAIL.COM'),Buffer.from('b8014ccd21','hex'));
  async function run(virtualDisk,name,want,fail=false) {
    let output='';
    const guest=startTafDos({directory:game,virtualDisk,command:fail?'FAIL.COM':'PLAY.BAT',
      before:fail?['echo REJECT>COM1','echo INVALID>SAVE.DAT']:[],
      drops:{'USER.TXT':lines(name)},warmBoot:true},bytes=>{output+=bytes.toString('latin1');});
    t.after(()=>guest.kill());
    const result=await guest.done;
    if (fail) assert.match(result,/exited with code|returned an error/);
    else assert.equal(result,null);
    assert.equal(output.trim(),want);
  }
  await run(profile,'FIRST','FRESH');
  await run({...profile,owner:18},'OTHER','FRESH');
  await run(profile,'ignored','REJECT',true);
  await run(profile,'NEXT','FIRST');
  await run({mode:'scratch'},'temp','FRESH');
  await run({mode:'scratch'},'temp','FRESH');
  assert.deepEqual(readdirSync(game).sort(),['FAIL.COM','PLAY.BAT']);
});

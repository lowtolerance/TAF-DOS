import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,linkSync,
  symlinkSync,readdirSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {slot,sessionState} from '../src/session-state.js';
import {leaseDisk,openVirtualDisk} from '../src/virtual-disk.js';
import {makeDisk} from '../src/disk.js';

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'d9-disk-')),directory=join(root,'seed');
  mkdirSync(directory);
  writeFileSync(join(directory,'USER.DAT'),'seed');
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  return {directory,command:'RUN.BAT',video:true,
    checkpoint:{root:join(root,'vm'),owner:'alice',policy:[1,'editor']},
    virtualDisk:{root:join(root,'disks'),mode:'private',owner:9,generation:'born',door:'editor'}};
}
const font=Buffer.alloc(8192,0xa5), memory=Buffer.from('memory');
const state=(p,c=Buffer.from('original'),d=Buffer.from('drop'))=>sessionState(p,{id:'machine'},c,d);

test('VGA and serial private disks bind separate modes, policy, seed and single-use claims',t=>{
  const p=setup(t), path=slot(p);
  const pending=state(p);
  assert.throws(()=>pending.save(memory,Buffer.alloc(5)),/lengths/);
  pending.save(memory,font);
  const valid=readFileSync(path);
  for (const patch of [{command:'NEW.COM'},{video:false},
    {checkpoint:{...p.checkpoint,policy:[2]}},
    {virtualDisk:{...p.virtualDisk,quotaBytes:123456}}])
    assert.throws(()=>state({...p,...patch}),/game changed/);
  assert.throws(()=>state(p,Buffer.from('modified')),/game changed/);
  assert.deepEqual(readFileSync(path),valid);
  const damaged=Buffer.from(valid);
  damaged[32]^=1;
  writeFileSync(path,damaged);
  assert.throws(()=>state(p),/damaged/);
  writeFileSync(path,valid);
  const {image}=state(p);
  assert.deepEqual(image.history,font);
  assert.deepEqual(image.bytes,memory);
  image.claim();
  assert.ok(!existsSync(path));
  const serial={...p,video:false};
  state(serial).save(memory,Buffer.from('prompt'));
  assert.throws(()=>image.claim(),/claimed/);
  assert.equal(state(serial).image.history.toString(),'prompt');
});

test('copied snapshots cannot be adopted by another account, generation, store or application',t=>{
  const p=setup(t);
  state(p).save(memory,font);
  for (const patch of [{owner:10},{generation:'reissued'},{root:p.virtualDisk.root+'-new'},{door:'other'}]) {
    const other={...p,virtualDisk:{...p.virtualDisk,...patch}};
    assert.notEqual(slot(p),slot(other));
    assert.equal(state(other).image,undefined);
    copyFileSync(slot(p),slot(other));
    assert.throws(()=>state(other),/game changed/);
  }
  assert.deepEqual(state(p).image.history,font);
});

test('reject incompatible guests, linked snapshots and overlapping checkpoint stores',t=>{
  const p=setup(t);
  for (const patch of [{shared:true},{maintenance:true},{nodeFiles:['X']},{apiEnabled:true},
    {sound:true},{doorApi:{}},{tempDrive:true},{resourceDir:'extra'},{virtualDisk:undefined},
    {virtualDisk:{mode:'scratch'},video:false}])
    assert.throws(()=>slot({...p,...patch}),/exclusive private/);
  const withRoot=root=>({...p,checkpoint:{...p.checkpoint,root}});
  for(const path of [p.directory,p.virtualDisk.root,join(p.virtualDisk.root,'sub')])
    assert.throws(()=>slot(withRoot(path)),/overlap/);
  const alias=p.checkpoint.root+'-link';
  symlinkSync(p.directory,alias,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>slot(withRoot(join(alias,'temp'))),/unsafe/);
  state(p).save(memory,font);
  linkSync(slot(p),slot(p)+'.alias');
  assert.throws(()=>state(p),/Invalid DOS session file/);
});

test('suspend and claim preserve committed TD8 and restore dirty C and D, then reject revised disk',t=>{
  const p=setup(t);
  const open=()=>{
    const lease=leaseDisk(p.directory,p.virtualDisk,p);
    t.after(()=>lease.release());
    return {game:openVirtualDisk(p.directory,lease.profile),release:lease.release};
  };
  const disk=value=>makeDisk([{path:'USER.DAT',data:Buffer.from(value),mtime:new Date(2026,0,1)}]);
  const first=open();
  first.game.disk.set(disk('committed'));
  first.game.commit();
  first.release();
  const save=join(p.virtualDisk.root,readdirSync(p.virtualDisk.root).find(f=>f.endsWith('.td8')));
  const committed=readFileSync(save), second=open(), drop=Buffer.from('drop');
  const live=state(p,second.game.disk,drop);
  second.game.disk.set(disk('dirty'));
  drop.write('data');
  live.save(memory,font);
  second.release();
  assert.deepEqual(readFileSync(save),committed);
  const third=open(), next=Buffer.from('drop');
  const resumed=state(p,third.game.disk,next);
  resumed.image.claim();
  assert.equal(next.toString(),'data');
  assert.ok(third.game.disk.equals(second.game.disk));
  assert.deepEqual(readFileSync(save),committed);
  resumed.save(memory,font);
  third.release();
  const replacement=open();
  replacement.game.disk.set(disk('different'));
  replacement.game.commit();
  replacement.release();
  const final=open();
  assert.throws(()=>state(p,final.game.disk),/game changed/);
  assert.ok(existsSync(slot(p)));
});

test('legacy resume validates all original fields, preserves a second suspend and pins new drivers',t=>{
  const p=setup(t), old={id:'old boot'}, current={id:'new boot'};
  const read=(profile,sys,legacy)=>sessionState(profile,sys,Buffer.from('seed'),Buffer.from('drop'),legacy);
  read(p,old).save(memory,font);
  const vga={...p,idleKeys:true};
  assert.throws(()=>read(vga,current),/game changed/);
  assert.throws(()=>read({...vga,command:'OTHER.EXE'},current,()=>old),/game changed/);
  assert.throws(()=>read({...vga,checkpoint:{...p.checkpoint,policy:['changed']}},current,()=>old),/game changed/);
  const restored=read(vga,current,()=>old);
  assert.equal(restored.legacySystem,old);
  restored.image.claim();
  restored.save(memory,font);
  read(vga,current,()=>old).image.claim();
  for (const idleKeys of [true,false]) {
    const profile={...p,idleKeys};
    read(profile,current,()=>old).save(memory,font);
    assert.throws(()=>read({...p,idleKeys:!idleKeys},current,()=>current),/game changed/);
    const same=read(profile,current,()=>old);
    assert.equal(same.legacySystem,undefined);
    same.image.claim();
  }
});

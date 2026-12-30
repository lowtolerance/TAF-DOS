import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { once } from 'node:events';
import { deserialize } from 'node:v8';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { world } from '../src/world.js';
import { connect, backupWorld } from '../src/pool.js';
import { recoverWorld } from '../src/shared-journal.js';
import { transactionPath } from '../src/storage.js';

const key='SAVE.DAT', range={start:0,length:4};
function setup(t) {
  const root=fs.mkdtempSync(join(tmpdir(),'taf-shared-')), game=join(root,'GAME');
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
  fs.mkdirSync(game);
  const file=join(game,key);
  fs.writeFileSync(file,'0123456789');
  const service=world(game);
  const call=n=>(op,args={})=>service(n,{op,id:100,psp:1,...args});
  return {a:call(1),b:call(2),game,root,file};
}

test('extended opens and duplicate handles preserve seek position, inheritance and locks across commit',t=>{
  const {a,b,file}=setup(t);
  assert.equal(a('open',{key,action:0x11}).status,1);
  b('open',{key});
  a('lock',range);
  a('dup',{newId:101});
  a('dup',{id:101,newId:101,child:2});
  a('write',{data:Buffer.from('xy'),length:2});
  a('commit');
  assert.throws(()=>b('lock',range),{dos:33});
  a('close');
  a('write',{psp:2,id:101,length:1,data:Buffer.from('z')});
  a('release',{psp:2});
  assert.throws(()=>b('lock',range),{dos:33});
  assert.equal(a('read',{id:101,length:2}).data.toString(),'34');
  a('close',{id:101});
  b('lock',range);
  assert.throws(()=>a('open',{key,action:0x12}),{dos:33});
  b('release');
  assert.equal(fs.readFileSync(file,'ascii'),'xyz3456789');
  assert.equal(a('open',{key,action:0x12,mode:0x82}).status,3);
  assert.throws(()=>a('dup',{child:2,newId:100}),{dos:6});
  assert.equal(fs.statSync(file).size,0);
});

test('C: directory and extended create actions are exclusive and preserve DOS error codes',t=>{
  const {a,b}=setup(t);
  const path='OLD/NEXT.DAT';
  a('mkdir',{key:'OLD'});
  assert.throws(()=>a('open',{key:path,action:1}),{dos:2});
  assert.equal(a('open',{key:path,action:0x10}).status,2);
  assert.throws(()=>b('open',{key:path,action:0x10}),{dos:80});
  assert.throws(()=>b('rmdir',{key:'OLD'}),{dos:5});
  assert.throws(()=>b('remove',{key:path}),{dos:5});
  a('close');
  assert.equal(b('list',{key:'OLD'})[0].name,'NEXT.DAT');
  b('rename',{key:path,data:'RENAMED.DAT'});
  b('rmdir',{key:'OLD'});
  assert.throws(()=>b('list',{key:'OLD'}),{dos:3});
  assert.throws(()=>a('mkdir',{key:'../BAD'}));
});

test('partial writes preserve the file identity and truncate or zero-extend at the cursor',t=>{
  const {a,file}=setup(t);
  const before=fs.statSync(file).ino;
  a('open',{key});
  a('seek',{start:2,origin:0});
  a('write',{length:1,data:Buffer.from('!')});
  assert.equal(fs.readFileSync(file,'ascii'),'01!3456789');
  a('write',{length:0,data:Buffer.alloc(0)});
  assert.equal(fs.readFileSync(file,'ascii'),'01!');
  a('seek',{start:5,origin:0});
  a('write',{length:1,data:Buffer.from('X')});
  assert.deepEqual(fs.readFileSync(file),Buffer.from([48,49,33,0,0,88]));
  assert.equal(fs.statSync(file).ino,before);
  a('seek',{start:32*1024**2-1,origin:0});
  assert.throws(()=>a('write',{length:1,data:Buffer.of(7)}),{dos:39});
});

function interruptWrite(t,call) {
  const real=fs.writeSync;
  const mock=t.mock.method(fs,'writeSync',(fd,bytes,start,length,position)=>{
    if (position===2 && length===3) {
      real(fd,bytes,start,1,position);
      throw Object.assign(Error('Simulated interruption'),{code:'EIO'});
    }
    return real(fd,bytes,start,length,position);
  });
  syncBuiltinESMExports();
  try { assert.throws(()=>call(),/Simulated interruption/); }
  finally { mock.mock.restore(); syncBuiltinESMExports(); }
}

test('interrupted write blocks new sessions until the original file is recovered offline',t=>{
  const {a,b,file,game}=setup(t);
  a('open',{key});
  a('seek',{origin:0,start:2});
  interruptWrite(t,()=>a('write',{length:3,data:Buffer.from('BBS')}));
  assert.equal(fs.readFileSync(file,'ascii'),'01B3456789');
  assert.throws(()=>b('open',{key}),{dos:5});
  a('release');
  assert.throws(()=>world(game),/Interrupted/);
  assert.equal(recoverWorld(game).length,3);
  assert.equal(fs.readFileSync(file,'ascii'),'01BBS56789');
  assert.equal(fs.existsSync(transactionPath(game)),false);
  assert.doesNotThrow(()=>world(game));
});

test('recovery refuses replaced files, incomplete journals and private transactions',t=>{
  const {a,file,game}=setup(t);
  a('open',{key});
  a('seek',{origin:0,start:2});
  interruptWrite(t,()=>a('write',{length:3,data:Buffer.from('BBS')}));
  a('release');
  fs.renameSync(file,file+'.old');
  fs.writeFileSync(file,'0123456789');
  assert.throws(()=>recoverWorld(game),/replaced/);
  assert.equal(fs.readFileSync(file,'ascii'),'0123456789');
  const pending=transactionPath(game);
  fs.writeFileSync(pending,'partial');
  assert.throws(()=>recoverWorld(game),/Incomplete/);
  fs.unlinkSync(pending);
  fs.mkdirSync(pending);
  assert.throws(()=>recoverWorld(game),/ordinary file/);
});

test('a live backup is a point-in-time copy, refuses nested and existing paths and leaves the owner connected',async t=>{
  const {game,root,file}=setup(t);
  const client=connect(game),{port}=client.channel,output=join(root,'backup');
  t.after(()=>client.release());
  await once(port,'message');
  async function call(op,args={}) {
    port.postMessage({psp:1,id:100,op,...args});
    const result=deserialize((await once(port,'message'))[0]);
    assert.equal(result.error,undefined);
  }
  await call('open',{key});
  await call('write',{length:1,data:Buffer.from('A')});
  await backupWorld(game,output);
  await call('write',{length:1,data:Buffer.from('B')});
  assert.equal(fs.readFileSync(join(output,key),'ascii'),'A123456789');
  assert.equal(fs.readFileSync(file,'ascii'),'AB23456789');
  await assert.rejects(backupWorld(game,game),/outside/);
  await assert.rejects(backupWorld(game,join(game,'backup')),/outside/);
  await assert.rejects(backupWorld(game,output),/exists/);
});

test('commit propagates host flush failure and rejects later operations until inspection',t=>{
  const {a,b}=setup(t);
  a('open',{key});
  const mock=t.mock.method(fs,'fsyncSync',()=>{throw Object.assign(Error('Flush unavailable'),{code:'EIO'});});
  syncBuiltinESMExports();
  try { assert.throws(()=>a('commit'),/Flush unavailable/); }
  finally { mock.mock.restore(); syncBuiltinESMExports(); }
  assert.throws(()=>b('open',{key}),{dos:5});
  a('release');
});

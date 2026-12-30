import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { world } from '../src/world.js';

function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'nl-world-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'Save.dat'),'01234567');
  const service=world(dir);
  const line=owner=>(op,args={})=>service(owner,{op,id:100,psp:1,...args});
  return {a:line(1),b:line(2),dir};
}
const key='SAVE.DAT';
test('locks are visible across owners, include high offsets and reject overlapping writes and truncation',t=>{
  const {a,b,dir}=setup(t);
  a('open',{key});
  b('open',{key});
  const range={start:2,length:3};
  a('lock',range);
  a('lock',{start:0x80000000,length:50});
  assert.throws(()=>b('lock',{start:0x80000001,length:1}),{dos:33});
  assert.throws(()=>b('unlock',range),{dos:33});
  assert.throws(()=>b('read',{length:3}),{dos:33});
  assert.throws(()=>b('write',{data:Buffer.alloc(0),length:0}),{dos:33});
  assert.throws(()=>b('open',{key,create:1,id:101}),{dos:33});
  assert.equal(b('read',{length:2}).data.toString(),'01');
  a('seek',{origin:0,start:2});
  a('write',{length:3,data:Buffer.from('abc')});
  a('unlock',range);
  assert.equal(b('read',{length:3}).data.toString(),'abc');
  assert.equal(readFileSync(join(dir,'Save.dat'),'ascii'),'01abc567');
  a('release');
  b('lock',{start:0x80000001,length:1});
});
test('deny-write, exclusive create, close, rename and path containment',t=>{
  const {a,b}=setup(t);
  a('open',{key,mode:0x20});
  assert.throws(()=>b('open',{key,mode:0x42}),{dos:32});
  b('open',{key,mode:0x40});
  assert.throws(()=>b('write',{length:1,data:Buffer.of(1)}),{dos:5});
  b('close');
  a('close');
  b('rename',{key,data:'NEW.DAT'});
  assert.throws(()=>a('open',{key:'NEW.DAT',create:2}),{dos:80});
  assert.throws(()=>a('open',{key:'../BAD.DAT',create:2}));
  assert.throws(()=>a('open',{key:'NUL',create:2}));
});

test('joining callers receive a consistent file list across replacement and deletion',t=>{
  const dir=mkdtempSync(join(tmpdir(),'nl-boot-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,key),'old');
  const broker=world(dir);
  const call=(op,args={})=>broker(1,{op,id:100,psp:1,...args});
  const first=structuredClone(broker.bootFiles());
  call('open',{key,create:1});
  call('write',{data:Buffer.from('new'),length:3});
  call('close');
  const second=structuredClone(broker.bootFiles());
  call('remove',{key});
  assert.equal(Buffer.from(first[0].data).toString(),'old');
  assert.equal(Buffer.from(second[0].data).toString(),'new');
  assert.deepEqual(broker.bootFiles(),[]);
});

test('positioned transfers see peer changes and locks including truncation',t=>{
  const {a,b,dir}=setup(t);
  a('open',{key});
  b('open',{key});
  const range={start:3,length:2};
  b('lock',range);
  assert.throws(()=>a('read',{offset:3,length:1}),{dos:33});
  assert.throws(()=>a('write',{offset:2,length:0,data:Buffer.alloc(0)}),{dos:33});
  assert.throws(()=>a('write',{offset:4,data:Buffer.from('!'),length:1}),{dos:33});
  b('unlock',range);
  b('write',{offset:3,length:2,data:Buffer.from('XY')});
  assert.equal(a('read',{offset:3,length:2}).data.toString(),'XY');
  a('write',{offset:5,length:0,data:Buffer.alloc(0)});
  assert.equal(b('seek',{origin:2,start:0}).pos,5);
  assert.equal(readFileSync(join(dir,'Save.dat'),'ascii'),'012XY');
  for(const offset of [-1,0x100000000,0.5])assert.throws(()=>a('read',{offset,length:1}),{dos:1});
});

test('literal searches return current metadata and never a stale entry',t=>{
  const {a,b}=setup(t);
  const find=name=>a('list',{key:'.',name});
  assert.deepEqual(find(key),find(undefined));
  assert.deepEqual(find('OTHER.DAT'),[]);
  b('open',{key});
  b('write',{offset:1,length:0,data:Buffer.alloc(0)});
  assert.equal(find(key)[0].size,1);
  b('close');
  b('remove',{key});
  assert.deepEqual(find(key),[]);
});

test('redirect folds SET/CUR into transfers and shares the cursor through dup and EXEC',async t=>{
  const {redirect}=await import('../src/redirect.js');
  const {serialize}=await import('node:v8');
  const {a,b}=setup(t);
  const mem8=Buffer.alloc(65536),signal=new Int32Array(new SharedArrayBuffer(4096));
  const calls=[];
  let dispatch;
  const io={register_write(...args){dispatch=args.at(-1);},register_read(){}};
  const vm={v86:{cpu:{mem8,io}},write_memory(data,at){mem8.set(data,at);}};
  const port={postMessage(m){
    calls.push(m.op);
    let bytes;
    try { bytes=serialize(a(m.op,m)); }
    catch(e){ if(!e.dos) throw e; bytes=serialize({error:e.dos}); }
    new Uint8Array(signal.buffer,4).set(bytes);
    Atomics.store(signal,0,bytes.length);
  }};
  redirect(vm,{port,signal},'');
  function dos(ax,bx=100,cx=0,dx=0,psp=32) {
    mem8.fill(0,0,44);
    for(const [i,v] of [[0,2],[3,psp],[8,bx],[9,dx],[10,cx],[11,ax]])mem8.writeUInt16LE(v,i*2);
    dispatch(0);
    return mem8.readUInt16LE(22)*(mem8[42]&1?-1:1);
  }
  mem8.write('SAVE.DAT\0',4096);
  assert.equal(dos(0x3d02,0,0,4096),100);
  assert.equal(dos(0x4500),101);
  assert.equal(dos(0x4200,100,0,3),3);
  assert.equal(dos(0x4201,101,0xffff,0xffff),2);
  assert.equal(dos(0x4201,100,0xffff,0xfffd),-1);
  assert.deepEqual(calls,['open','dup']);
  b('open',{key});
  b('lock',{start:2,length:1});
  assert.equal(dos(0x3f00,101,2,4096),-33);
  b('unlock',{start:2,length:1});
  mem8.writeUInt16LE(32,64*16+0x16);
  assert.equal(dos(0x3f00,101,2,4096,64),2);
  assert.equal(mem8.toString('ascii',4096,4098),'23');
  assert.equal(dos(0x4201),4);
  b('write',{offset:6,length:0,data:Buffer.alloc(0)});
  assert.equal(dos(0x4202),6);
  assert.equal(dos(0x4201,101),6);
  assert.equal(calls.filter(op=>op==='seek').length,1);
});

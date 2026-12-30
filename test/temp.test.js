import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serialize } from 'node:v8';
import { redirect } from '../src/redirect.js';
import { world } from '../src/world.js';
import { startTafDos } from '../src/index.js';
import { tempProbe } from './temp.js';

function game(t) {
  const root=mkdtempSync(join(tmpdir(),'taf-temp-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
// Drive the INT 21h adapter with saved registers, backed by a real broker.
function adapter(root) {
  const mem=Buffer.alloc(1024*1024), signal=new Int32Array(new SharedArrayBuffer(65536));
  const request=world(root), FRAME=0x8000, PSP=0x100, DS=0x2000;
  mem.writeUInt16LE(20,PSP*16+0x32);
  mem.writeUInt16LE(0x18,PSP*16+0x34);
  mem.writeUInt16LE(PSP,PSP*16+0x36);
  mem.fill(255,PSP*16+0x18,PSP*16+0x2c);
  mem.fill(1,PSP*16+0x18,PSP*16+0x1d); // Standard handles are in use
  let write, read;
  const port={postMessage(message) {
    let reply;
    try { reply=serialize(request('caller',message)); }
    catch (e) { reply=serialize({error:e.dos||5}); }
    new Uint8Array(signal.buffer,4).set(reply);
    Atomics.store(signal,0,reply.length);
  }};
  redirect({v86:{cpu:{mem8:mem,io:{register_write:(p,d,a,b,fn)=>{write=fn;},register_read:(p,d,fn)=>{read=fn;}}}},
    write_memory:(bytes,at)=>mem.set(bytes,at)},{port,signal},'');
  return (ax,{bx=0,cx=0,di=0,text,dx=0x100}={})=>{
    if (text!==undefined) mem.write(text+'\0',DS*16+dx,'latin1');
    [2,0,0x3000,PSP,di,0,0,0,bx,dx,cx,ax,DS,DS].forEach((v,i)=>mem.writeUInt16LE(v,FRAME+2*i));
    mem.writeUInt16LE(0x202,FRAME+42);
    write(FRAME);
    const end=mem.indexOf(0,DS*16+dx);
    return {handled:read(),carry:mem.readUInt16LE(FRAME+42)&1,ax:mem.readUInt16LE(FRAME+22),
      path:mem.toString('latin1',DS*16+dx,end)};
  };
}

test('temporary files are created in the shared folder and named in the caller buffer',t=>{
  const root=game(t);
  mkdirSync(join(root,'SUB'));
  const dos=adapter(root), names=new Set();
  for (const [text,pattern] of [['C:\\',/^C:\\[0-9A-F]{8}$/],['C:\\SUB\\',/^C:\\SUB\\[0-9A-F]{8}$/],
      ['C:\\SUB',/^C:\\SUB\\[0-9A-F]{8}$/],['',/^[0-9A-F]{8}$/]]) {
    const r=dos(0x5a00,{text});
    assert.equal(r.handled,1);
    assert.equal(r.carry,0);
    assert.ok(r.ax>=100);
    assert.match(r.path,pattern);
    assert.ok(existsSync(join(root,r.path.replace(/^C:\\/,'').replaceAll('\\','/'))));
    names.add(r.path);
  }
  assert.equal(names.size,4);
  assert.equal(readdirSync(join(root,'SUB')).length,2);
});

test('a temporary file can be written, closed and renamed over the shared drive',t=>{
  const root=game(t), dos=adapter(root);
  const {ax:bx,path}=dos(0x5a00,{text:'C:\\'});
  assert.equal(dos(0x4000,{bx,cx:3,dx:0x200,text:'NEW'}).carry,0);
  assert.equal(dos(0x3e00,{bx}).carry,0);
  dos(0x4000,{bx:1,dx:0x300,text:'SCORES.DAT'}); // Only places the new name in memory
  assert.equal(dos(0x5600,{di:0x300}).carry,0);
  assert.deepEqual(readdirSync(root),['SCORES.DAT']);
  assert.equal(readFileSync(join(root,'SCORES.DAT'),'ascii'),'NEW');
  assert.match(path,/^C:/);
});

test('temporary files report a missing folder and leave other drives to DOS',t=>{
  const root=game(t), dos=adapter(root);
  const missing=dos(0x5a00,{text:'C:\\NOPE\\'});
  assert.equal(missing.handled,1);
  assert.equal(missing.carry,1);
  assert.equal(missing.ax,3);
  assert.equal(dos(0x5a00,{text:'D:\\'}).handled,0);
  assert.deepEqual(readdirSync(root),[]);
});

const skip=!existsSync(new URL('../assets/boot.img',import.meta.url)) && !process.env.TAF_DOS_REQUIRE_SOURCE
  ? 'Provision the FreeDOS assets to run the live probe' : false;
test('FreeDOS writes a shared temporary file and renames it for other callers',{skip,timeout:45000},async t=>{
  const directory=game(t);
  writeFileSync(join(directory,'TEMP.COM'),tempProbe);
  let text='';
  const guest=startTafDos({directory,shared:true,command:'TEMP.COM'},b=>text+=b.toString());
  t.after(()=>guest.kill());
  assert.equal(await guest.done,null);
  assert.equal(text,'T');
  assert.deepEqual(readdirSync(directory).sort(),['SCORES.DAT','TEMP.COM']);
  assert.equal(readFileSync(join(directory,'SCORES.DAT'),'ascii'),'NEW');
});

test('shared temp creation only returns reusable paths and representable attributes',t=>{
  const root=game(t), dos=adapter(root);
  const prefix='C:\\'+'.\\'.repeat(58);
  for (const [request,code] of [
    [{text:prefix+'.\\'},3], [{text:'C:\\',dx:0xfff5},3],
    [{text:'C:\\',cx:1},5], [{text:'C:\\',cx:0x10},5]
  ]) {
    const result=dos(0x5a00,request);
    assert.deepEqual([result.handled,result.carry,result.ax],[1,1,code]);
    assert.deepEqual(readdirSync(root),[]);
  }
  const made=dos(0x5a00,{text:prefix,cx:0x20});
  assert.equal(made.carry,0);
  assert.equal(made.path.length,127);
  assert.equal(dos(0x3e00,{bx:made.ax}).carry,0);
  assert.equal(dos(0x3d00,{text:made.path}).carry,0);
});

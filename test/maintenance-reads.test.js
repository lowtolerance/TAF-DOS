import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {serialize,deserialize} from 'node:v8';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {connect} from '../src/pool.js';
import {world} from '../src/world.js';
import {redirect} from '../src/redirect.js';

const key='GAME.DAT';
function setup(t) {
  const game=mkdtempSync(join(tmpdir(),'taf-preview-'));
  t.after(()=>rmSync(game,{recursive:true,force:true}));
  writeFileSync(join(game,key),'abcdef');
  return game;
}
const open={op:'open',key,id:100,psp:1,mode:32,readAhead:true};

test('a joining client waits for revocation and both clients see current bytes',{timeout:15000},async t=>{
  const game=setup(t);
  const a=connect(game),p=a.channel.port;
  let b;
  async function call(port,message){
    port.postMessage(message);
    return deserialize((await once(port,'message'))[0]);
  }
  try {
    await once(p,'message');
    assert.equal((await call(p,open)).preview.toString(),'abcdef');
    const revoke=once(p,'message');
    b=connect(game);
    const q=b.channel.port;
    const ready=once(q,'message');
    assert.deepEqual((await revoke)[0],{revokeReads:true});
    // The broker still serves the first guest while a join is pending.
    await call(p,{op:'close',id:100,psp:1});
    assert.equal((await call(p,open)).preview,undefined);
    await call(p,{op:'close',id:100,psp:1});
    assert.equal(await Promise.race([ready.then(()=>true),new Promise(r=>setTimeout(()=>r(false),30))]),false);
    p.postMessage({readsRevoked:true});
    await ready;
    assert.equal((await call(q,{...open,mode:66})).preview,undefined);
    assert.equal((await call(q,{op:'write',id:100,psp:1,length:1,data:Buffer.from('Z')})).length,1);
    assert.equal((await call(p,{...open,mode:64})).preview,undefined);
    assert.equal((await call(p,{op:'read',id:100,psp:1,length:2})).data.toString(),'Zb');
  } finally { await a.release();await b?.release(); }
});

test('a disconnected reader releases pending admission',{timeout:15000},async t=>{
  const game=setup(t),a=connect(game),p=a.channel.port;
  await once(p,'message');
  p.postMessage(open);
  await once(p,'message');
  const b=connect(game),ready=once(b.channel.port,'message');
  await a.release();
  try { assert.ok((await ready)[0].files); } finally { await b.release(); }
});

test('no read ahead on a peer handle, write-only handle or large file',t=>{
  const game=setup(t);
  writeFileSync(join(game,'BIG.DAT'),Buffer.alloc(32769));
  const service=world(game);
  assert.equal(service(1,{...open,key:'BIG.DAT'}).preview,undefined);
  assert.equal(service(2,{...open,mode:65}).preview,undefined);
  assert.equal(service(1,{...open,id:101,mode:64}).preview,undefined);
});

test('read ahead preserves seek, invalidation, write, EOF and lock semantics',t=>{
  const service=world(setup(t)),mem8=Buffer.alloc(65536);
  const signal=new Int32Array(new SharedArrayBuffer(4096));
  const revoked=new Int32Array(new SharedArrayBuffer(4));
  let dispatch,reads=0;
  const io={register_write(...args){dispatch=args.at(-1);},register_read(){}};
  const vm={v86:{cpu:{mem8,io}},write_memory(data,at){mem8.set(data,at);}};
  const port={postMessage(m){
    if(m.op==='read') reads++;
    let bytes;
    try { bytes=serialize(service(1,m)); }
    catch(e){if(!e.dos) throw e;bytes=serialize({error:e.dos});}
    new Uint8Array(signal.buffer,4).set(bytes);
    Atomics.store(signal,0,bytes.length);
  }};
  redirect(vm,{port,signal,revoked},'');
  function dos(ax,cx=0,dx=0){
    mem8.fill(0,0,44);
    for(const [i,v] of [[0,2],[3,32],[8,100],[9,dx],[10,cx],[11,ax]])mem8.writeUInt16LE(v,i*2);
    dispatch(0);
    return mem8.readUInt16LE(22)*(mem8[42]&1?-1:1);
  }
  mem8.write(key+'\0',4096);
  assert.equal(dos(0x3d42,0,4096),100);
  assert.equal(dos(0x4202),6);
  assert.equal(dos(0x4200,0,2),2);
  assert.equal(dos(0x3f00,2,5000),2);
  assert.equal(mem8.toString('ascii',5000,5002),'cd');
  assert.equal(dos(0x3f00,5,5000),2);
  assert.equal(dos(0x3f00,5,5000),0);
  assert.equal(reads,0);
  assert.equal(dos(0x4200,0,1),1);
  assert.equal(dos(0x4000,1,5000),1);
  assert.equal(dos(0x4200,0,1),1);
  assert.equal(dos(0x3f00,1,5000),1);
  assert.equal(mem8[5000],101);
  assert.equal(reads,1);
  assert.equal(dos(0x3e00),0);
  assert.equal(dos(0x3d40,0,4096),100);
  assert.equal(dos(0x3f00,2,5000),2);
  Atomics.store(revoked,0,1);
  const peer=m=>service(2,{id:101,psp:2,...m});
  peer({op:'open',key,mode:66});
  peer({op:'write',offset:2,data:Buffer.from('Z'),length:1});
  peer({op:'lock',start:2,length:1});
  assert.equal(dos(0x3f00,1,5000),-33);
  peer({op:'unlock',start:2,length:1});
  assert.equal(dos(0x3f00,1,5000),1);
  assert.equal(mem8[5000],90);
});

test('a live FreeDOS guest sees a joining writer on its next read',{timeout:30000,
  skip:!existsSync(new URL('../assets/boot.img',import.meta.url)) && !process.env.TAF_DOS_REQUIRE_SOURCE
    ? 'Provision FreeDOS for the live handoff' : false},async t=>{
  const {startTafDos}=await import('../src/index.js');
  const directory=setup(t);
  // Open GAME.DAT deny-none, send byte one on COM1, wait for input, send byte two.
  writeFileSync(join(directory,'READ.COM'),Buffer.from('ba4001b8403dcd21723189c3e81c00baf803eebafd03eca80174fbbaf803ece80900baf803eeb8004ccd21ba4901b90100b43fcd217204a04901c3b8014ccd2147414d452e4441540000','hex'));
  const first=Promise.withResolvers();
  let text='';
  const job=startTafDos({directory,shared:true,maintenanceReads:true,command:'READ.COM'},bytes=>{
    text+=bytes.toString();
    first.resolve();
  });
  t.after(()=>job.kill());
  await Promise.race([first.promise,job.done.then(reason=>{throw Error(reason??'early exit');})]);
  assert.equal(text,'a');
  const peer=connect(directory),p=peer.channel.port;
  try {
    await once(p,'message');
    for(const m of [{...open,mode:66},{op:'write',psp:1,id:100,offset:1,data:Buffer.from('X'),length:1}]){
      p.postMessage(m);
      assert.equal(deserialize((await once(p,'message'))[0]).error,undefined);
    }
    job.write(Buffer.from('!'));
    assert.equal(await job.done,null);
    assert.equal(text,'aX');
  } finally {await peer.release();}
});

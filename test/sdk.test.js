import test from 'node:test';
import assert from 'node:assert/strict';
import {deserialize} from 'node:v8';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {createDosApi,createDosNetwork,startTafDos} from '../src/index.js';
import {createApiDispatcher} from '../src/door-api.js';
import {exportSdk} from '../scripts/sdk.mjs';
import {sdkDemo} from '../examples/sdk/demo.js';
import {tafSys} from '../src/taf-sys.js';
import {apiDriver} from '../src/door-api-driver.js';
import {sdkClip} from './sdk-clip.js';

function temp(t) {
  const path=mkdtempSync(join(tmpdir(),'taf-d12-'));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  return path;
}
function open(api) {
  const dispatch=createApiDispatcher(api,()=>({apiDriver:'sys',display:'vga',fossil:true,sound:false}));
  return (code,data='',capacity=1024)=>deserialize(dispatch({code,data:Buffer.from(data,'latin1'),capacity}));
}

test('DOS SDK exports exact binaries and CRLF 8.3 sources into a new directory only',t=>{
  const dir=join(temp(t),'KIT');
  const names=exportSdk(dir);
  const file=name=>readFileSync(join(dir,name));
  assert.equal(names.length,13);
  assert.deepEqual(file('TAF.SYS'),tafSys);
  assert.deepEqual(file('TAFAPI.COM'),apiDriver);
  assert.deepEqual(file('TAF.COM'),sdkDemo);
  for (const name of names) {
    assert.match(name,/^[A-Z]{1,8}\.[A-Z]{1,3}$/);
    if (!/\.(SYS|COM)$/.test(name)) assert.doesNotMatch(file(name).toString(),/(?<!\r)\n|\r(?!\n)|[^\x09\x0a\x0d\x20-\x7e]/);
  }
  writeFileSync(join(dir,'TAF.H'),'edited');
  assert.throws(()=>exportSdk(dir),/EEXIST/);
  assert.equal(file('TAF.H').toString(),'edited');
});

test('only declared capabilities reach the host and revocation covers every service',()=>{
  const grants=['identity','session','network'], controller=new AbortController();
  const calls=[];
  const token=createDosApi({grants,signal:controller.signal,handler:({op})=>{
    calls.push(op);
    controller.abort();
    return {status:0,data:Buffer.from('late')};
  }});
  grants.push('notify');
  const call=open(token);
  assert.deepEqual(Object.keys(token),[]);
  assert.equal(call(1).data.toString(),'identity,session,network');
  assert.equal(call(1,'x').status,3);
  assert.equal(call(9,'note').status,2);
  assert.equal(call(17).status,5);
  assert.equal(call(18,'x').status,3);
  assert.equal(call(18).data.toString(),'driver=sys display=vga sound=0 fossil=1');
  assert.deepEqual(call(2),{status:2});
  for (let code=1;code<=20;code++) assert.deepEqual(call(code),{status:2});
  assert.deepEqual(calls,['identity']);
  for (const args of [{grants:['admin']},{grants:['time','time']},{handler:{}},{clipboard:Buffer.from('\n')},{signal:{}}])
    assert.throws(()=>createDosApi(args));
  const legacy=open(assert.fail);
  for (let code=17;code<=21;code++) assert.equal(legacy(code).status,1);
});

test('clipboard is copied once per guest with independent read and write grants',()=>{
  const seed=Buffer.from('seed');
  const token=createDosApi({grants:['clipboard-read','clipboard-write'],clipboard:seed});
  seed.fill(0);
  const a=open(token),b=open(token);
  assert.equal(a(20,'Andr\x82').status,0);
  for (const invalid of ['\r','\x1b[0m','\x7f','a'.repeat(513)]) assert.equal(a(20,invalid).status,3);
  assert.deepEqual(a(19,'',2),{status:4});
  assert.equal(a(19).data.toString('latin1'),'Andr\x82');
  assert.equal(b(19).data.toString(),'seed');
  assert.equal(a(20).status,0);
  assert.equal(a(19).status,5);
  assert.equal(open(createDosApi({grants:['clipboard-read']}))(20,'test').status,2);
  assert.equal(open(createDosApi({grants:['clipboard-write']}))(19).status,2);
});

async function boot(t,options={},bytes=sdkDemo,command='TAF.COM /S') {
  const directory=temp(t),chunks=[];
  writeFileSync(join(directory,'TAF.COM'),bytes);
  const guest=startTafDos({directory,command,...options},chunk=>chunks.push(chunk));
  const timer=setTimeout(()=>guest.kill(),30000);
  try {
    assert.equal(await guest.done,null);
    assert.equal(guest.exitCode,0);
    return Buffer.concat(chunks).toString('latin1');
  } finally {clearTimeout(timer);}
}

test('FreeDOS TAF.COM reports absent drivers, denied grants and actual live network and session facts',async t=>{
  const offline=await boot(t);
  assert.match(offline,/Offline/);
  assert.match(offline,/Identity +Unavailable/);
  const denied=await boot(t,{doorApi:createDosApi()});
  assert.match(denied,/API 1\.0/);
  assert.match(denied,/Identity +Denied/);
  const room=createDosNetwork({network:8});
  t.after(()=>room.close());
  const asked=[];
  const doorApi=createDosApi({grants:['identity','network','session'],handler:({op})=>{
    asked.push(op);
    return {status:0,data:Buffer.from('42 3 Andr\x82\x1b\n','latin1')};
  }});
  const text=await boot(t,{doorApi,apiDriver:'sys',network:room.port({node:3,ipx:true})});
  assert.deepEqual(asked,['identity']);
  assert.match(text,/Identity +42 3 Andr\x82\?\?/);
  assert.match(text,/net=8 node=3 ipx=1 serial=off/);
  assert.match(text,/driver=sys display=serial sound=0 fossil=0/);
  assert.equal(room.stats().nodes,0);
});

test('FreeDOS TAF.SYS clipboard supports CP437 and short-buffer recovery',async t=>{
  const doorApi=createDosApi({grants:['clipboard-read','clipboard-write']});
  assert.equal(await boot(t,{apiDriver:'sys',doorApi},sdkClip,'TAF.COM'),'K');
});

test('TAF.COM prints to VGA without sending identity to the virtual COM1 peer',async t=>{
  const room=createDosNetwork();
  t.after(()=>room.close());
  const doorApi=createDosApi({grants:['identity'],handler:()=>({status:0,data:Buffer.from('42 3 Harbor')})});
  const frames=[];
  const serial=await boot(t,{doorApi,apiDriver:'sys',network:room.port({node:1,serial:'cable',peer:2}),
    display:'vga',fps:1,onFrame:f=>{if (f.bytes) frames.push(Buffer.from(f.bytes).toString('latin1'));}},sdkDemo,'TAF.COM');
  assert.equal(serial,'');
  assert.equal(room.stats().serialBytes,0);
  assert.ok(frames.some(row=>row.includes('42 3 Harbor')));
});

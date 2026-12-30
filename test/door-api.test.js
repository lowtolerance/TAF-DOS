import test from 'node:test';
import assert from 'node:assert/strict';
import { deserialize } from 'node:v8';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApiDispatcher, installDoorApi } from '../src/door-api.js';
import { startTafDos, runMaintenance } from '../src/index.js';
import { apiProbe } from './door-api-probe.js';
import { apiHello } from './door-api-hello.js';

test('host rejects unrecognized, oversized and invalid requests before calling the door adapter', () => {
  let calls = 0;
  const handler = createApiDispatcher(({op, data}) => {
    calls++;
    if (op === 'permissions') return {status:0,data};
    if (op === 'identity') throw Error('sensitive host filename');
    if (op === 'time') return {status:9};
    return {status:2,data};
  });
  const base = {code:1, data:Buffer.from([0xdb]), capacity:32};
  const request = change => deserialize(handler({...base,...change}));
  assert.throws(() => createApiDispatcher(true));
  assert.equal(deserialize(createApiDispatcher()(base)).status, 2);
  for (const code of [null,0,17,-1,'2',1.2]) assert.equal(request({code}).status, 1);
  for (const capacity of [-1,1.1,1025,undefined]) assert.equal(request({capacity}).status, 3);
  for (const data of [null,'abc',{},Buffer.alloc(8197)]) assert.equal(request({data}).status, 3);
  assert.equal(calls, 0);
  assert.deepEqual(request({}), {status:0,data:base.data});
  assert.deepEqual(request({capacity:0}), {status:4});
  assert.deepEqual(request({code:2}), {status:7});
  assert.deepEqual(request({code:3}), {status:7});
  assert.deepEqual(request({code:4}), {status:2});
  assert.ok(Array.from({length:80}, () => request({})).some(r => r.status === 6));
});

test('raw port callers cannot submit ROM, wrapping, or register-overlapping buffers', () => {
  let out;
  const mem8 = Buffer.alloc(0x100000);
  const io = {register_write(number, context, byte, word, dword) {
    assert.equal(number,0x508);
    out = dword;
  }};
  installDoorApi({v86:{cpu:{mem8,io}}}, {port:{postMessage:assert.fail},signal:new Int32Array(2)});
  for (const ptr of [-1, 0, 0x9ffff, 0xa0000, 0xfffffff0]) out(ptr);
  const address = 0x4000;
  const set = (offset, value) => mem8.writeUInt16LE(value,address + offset);
  for (const [segment, offset, size] of [[0,1,1],[0x9000,0xffff,2],[0xa000,0,1],[0x400,3,3],[0x500,0,8197]]) {
    set(16,0x4154); set(28,0xd602); set(24,size); set(34,segment); set(4,offset);
    out(address);
    assert.equal(mem8.readUInt16LE(address+28),3);
    assert.equal(mem8.readUInt16LE(address+24),0);
  }
});

async function run(t, file, doorApi, shared = false) {
  const directory = mkdtempSync(join(tmpdir(),'taf-api-'));
  t.after(() => rmSync(directory,{recursive:true,force:true}));
  writeFileSync(join(directory,'API.COM'),file);
  const output = [];
  const job = startTafDos({directory, command:'API.COM', warmBoot:true, shared, doorApi}, b => output.push(b));
  const timer = setTimeout(() => job.kill(),30000);
  try {
    assert.equal(await job.done, null, 'guest output ' + Buffer.concat(output).toString('hex'));
    return Buffer.concat(output);
  } finally { clearTimeout(timer); }
}

test('FreeDOS only installs TAFAPI on an opted-in caller and the assembly example handles absence', async t => {
  assert.equal((await run(t,apiHello)).toString(), 'Identity unavailable');
  const identity = Buffer.from('7 3 Andr\x82','latin1');
  const data = await run(t,apiHello, () => ({status:0,data:identity}));
  assert.deepEqual(data,identity);
  const directory = mkdtempSync(join(tmpdir(),'taf-api-offline-'));
  t.after(() => rmSync(directory,{recursive:true,force:true}));
  await assert.rejects(runMaintenance({directory,command:'NOOP',doorApi:() => ({status:0})}),/DOS device profile/i);
});

test('FreeDOS INT 2Fh coexists with shared file RPC and preserves binary payloads', async t => {
  const received = [];
  const response = await run(t,apiProbe,({op,data}) => {
    received.push([op,data.toString('latin1')]);
    if (op === 'identity') return {status:0,data:Buffer.from('Too long')};
    if (op === 'put') return {status:0};
    if (op === 'get') return {status:0,data:Buffer.from([0,0xdb,0xff])};
    return {status:2};
  }, true);
  assert.deepEqual(received,[['identity',''],['put','map=\0\xdb\xff'],['get','map'],['notify','map']]);
  assert.equal(response.toString(), 'K');
});

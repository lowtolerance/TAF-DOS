import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createDosNetwork,startTafDos} from '../src/index.js';
import {readDosFile} from '../src/floppy.js';
import {system} from '../src/machine.js';
import {tafSys} from '../src/taf-sys.js';
import {apiProbe} from './door-api-probe.js';
import {apiHello} from './door-api-hello.js';

test('TAF.SYS is an opt-in boot device, excluded from ordinary boot images',()=>{
  const plain=system(), legacy=system({apiDriver:'com'}), sys=system({apiDriver:'sys'});
  assert.equal(legacy.id,plain.id);
  assert.notEqual(sys.id,plain.id);
  assert.throws(()=>readDosFile(legacy.boot,'TAF.SYS'),/Missing/);
  assert.doesNotMatch(readDosFile(plain.boot,'FDCONFIG.SYS').toString(),/TAF\.SYS/);
  assert.deepEqual(readDosFile(sys.boot,'TAF.SYS'),tafSys);
  assert.equal(tafSys.readUInt32LE(0),0xffffffff);
  assert.equal(tafSys.readUInt16LE(4),0x8000);
  assert.equal(tafSys.toString('ascii',10,18),'TAF$    ');
  const text=readDosFile(sys.boot,'FDCONFIG.SYS').toString();
  assert.match(text,/\r\nDEVICE=A:\\TAF\.SYS\r\nSHELL=/);
});

test('driver selection cannot opt a guest into an API without a host adapter',()=>{
  const profile={directory:'.',command:'PROBE.COM',doorApi:assert.fail,apiDriver:'sys'};
  for (const apiDriver of ['SYS','',null,true,{},'C:\\OTHER.SYS'])
    assert.throws(()=>startTafDos({...profile,apiDriver}),/API driver/);
  assert.throws(()=>startTafDos({...profile,doorApi:undefined}),/API driver/);
  assert.throws(()=>startTafDos({...profile,maintenance:true}),/device profile/);
  assert.throws(()=>startTafDos({...profile,checkpoint:{}}),/Suspend/);
});

async function run(t,bytes,options) {
  const directory=mkdtempSync(join(tmpdir(),'taf-sys-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  writeFileSync(join(directory,'PROBE.COM'),bytes);
  const output=[],phases=[];
  const job=startTafDos({
    directory,command:'PROBE.COM',warmBoot:true,apiDriver:'sys',onPhase:p=>phases.push(p),
    before:['if not exist A:\\TAF.SYS goto bad','if exist D:\\TAFAPI.COM goto bad'],...options,
  },b=>output.push(b));
  const timer=setTimeout(()=>job.kill(),30000);
  try {
    assert.equal(await job.done,null);
    assert.equal(job.exitCode,0);
    assert.deepEqual(phases,['boot','connected']);
    return Buffer.concat(output);
  } finally { clearTimeout(timer); }
}

test('FreeDOS installs TAF.SYS at boot without a COM driver or a warm image',async t=>{
  const caller=Buffer.from('41 2 Andr\x82','latin1');
  const requests=[];
  const result=await run(t,apiHello,{doorApi:req=>{
    requests.push(req);
    return {status:0,data:caller};
  }});
  assert.deepEqual(requests,[{op:'identity',data:Buffer.alloc(0),capacity:128}]);
  assert.deepEqual(result,caller);
});

test('TAF.SYS shares INT 2Fh with IPX and the redirector while preserving binary replies and denials',async t=>{
  const room=createDosNetwork();
  t.after(()=>room.close());
  const calls=[];
  const result=await run(t,apiProbe,{
    shared:true,xms:true,fossil:true,network:room.port({node:1,ipx:true}),
    doorApi({op,data}) {
      calls.push([op,data.toString('latin1')]);
      if (op==='identity') return {status:0,data:Buffer.from('too long')};
      if (op==='put') return {status:0};
      if (op==='get') return {status:0,data:Buffer.from([0,0xdb,0xff])};
      return {status:2};
    },
  });
  assert.equal(result.toString(),'K');
  assert.deepEqual(calls,[['identity',''],['put','map=\0\xdb\xff'],['get','map'],['notify','map']]);
  assert.equal(room.stats().nodes,0);
});

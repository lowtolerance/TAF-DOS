// Real FreeDOS sessions, using only disposable packages and synthetic callers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {packDosPackage} from '../src/package.js';
import {createDosCatalog} from '../src/catalog.js';
import {sdkDemo} from '../examples/sdk/demo.js';
import {lines} from '../src/machine.js';

const manifest={
  schema:1,id:'test.voyage',version:'1.0.0',title:'Voyage',
  description:'Private log',author:'Test',entry:'BIN/START.BAT',display:'serial',storage:'private'
};
const account={owner:42,generation:'first'};

function fixture(t) {
  const parent=mkdtempSync(join(tmpdir(),'d13-live-'));
  t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:5}));
  const directory=join(parent,'source');
  mkdirSync(join(directory,'BIN'),{recursive:true});
  const catalog=createDosCatalog({root:join(parent,'catalog')});
  function install(settings,payload) {
    const files=Object.keys(payload);
    for (const path of files) writeFileSync(join(directory,path),payload[path]);
    const bytes=packDosPackage({directory,manifest:{...manifest,...settings},files});
    const {reviewId}=catalog.plan(bytes);
    return catalog.install(bytes,reviewId).sha256;
  }
  return {catalog,install};
}

async function run(catalog,expected,options={},check) {
  const chunks=[];
  const guest=catalog.launch(manifest.id,{expected,warmBoot:true,...options,onData:b=>chunks.push(b)});
  const timer=setTimeout(()=>guest.kill(),30000);
  try {
    check?.();
    assert.equal(await guest.done,null);
    assert.equal(guest.exitCode,0);
    return Buffer.concat(chunks).toString('latin1').trim();
  } finally {
    clearTimeout(timer);
    guest.kill();
    await guest.done;
  }
}

function logFiles(marker) {
  return {
    'BIN/START.BAT':lines('@echo off','if exist SAVE.DAT type SAVE.DAT>COM1',
      'if not exist SAVE.DAT echo FRESH>COM1','copy MARK.TXT SAVE.DAT >NUL'),
    'BIN/MARK.TXT':lines(marker)
  };
}

test('FreeDOS saves stay with the exact package, account and generation across updates and rollback',async t=>{
  const {catalog,install}=fixture(t);
  const first=install({},logFiles('first version'));
  assert.throws(()=>catalog.launch(manifest.id,{expected:first}),/account/);
  let second;
  assert.equal(await run(catalog,first,account,()=>{
    // The running guest retains its original lease and immutable private seed.
    assert.throws(()=>catalog.launch(manifest.id,{expected:first,...account}),/locked/);
    second=install({version:'2.0.0'},logFiles('second version'));
    assert.throws(()=>catalog.launch(manifest.id,{expected:first,...account}),/selection/);
  }),'FRESH');
  assert.equal(await run(catalog,second,account),'FRESH');
  assert.equal(await run(catalog,second,account),'second version');
  catalog.rollback(manifest.id,catalog.planRollback(manifest.id).reviewId);
  assert.equal(await run(catalog,first,account),'first version');
  assert.equal(await run(catalog,first,{...account,owner:43}),'FRESH');
  assert.equal(await run(catalog,first,{...account,generation:'second'}),'FRESH');
  catalog.remove(manifest.id,catalog.planRemove(manifest.id).reviewId);
  assert.throws(()=>catalog.launch(manifest.id,{expected:first,...account}),/selection/);
  catalog.rollback(manifest.id,catalog.planRollback(manifest.id).reviewId);
  assert.equal(await run(catalog,first,account),'first version');
});

test('FreeDOS scratch packages discard writes and run in their declared entry directory',async t=>{
  const {catalog,install}=fixture(t);
  const sha=install({storage:'scratch'},logFiles('temporary'));
  assert.equal(await run(catalog,sha),'FRESH');
  assert.equal(await run(catalog,sha),'FRESH');
});

test('packaged TAF.COM is offline by default, then receives only the host-approved D12 subset',async t=>{
  const {catalog,install}=fixture(t);
  const sha=install({storage:'scratch',grants:['identity','time','session']},{
    'BIN/START.BAT':lines('@echo off','TAF.COM /S'),'BIN/TAF.COM':sdkDemo
  });
  const offline=await run(catalog,sha);
  assert.match(offline,/Offline/);
  assert.match(offline,/Identity +Unavailable/);
  assert.throws(()=>catalog.launch(manifest.id,{expected:sha,api:{grants:['clipboard-read']}}),/unrequested/);
  const calls=[];
  let reads=0;
  const result=await run(catalog,sha,{api:{
    get grants() {return ++reads===1 ? ['identity','session'] : ['clipboard-read'];},
    handler:({op})=>{
      calls.push(op);
      return {status:0,data:Buffer.from('42 7 Delta')};
    }
  }});
  assert.equal(reads,1);
  assert.match(result,/API 1\.0/);
  assert.match(result,/Identity +42 7 Delta/);
  assert.match(result,/Time left \(s\) +Denied/);
  assert.match(result,/driver=sys display=serial/);
  assert.deepEqual(calls,['identity']);
});

test('catalog uses an available clean boot and allows an operator to request the legacy profile',async t=>{
  const {catalog,install}=fixture(t);
  const expected=install({storage:'scratch'},logFiles('cold'));
  for (const flags of [{},{warmBoot:false,idleKeys:false,idleHalt:1}]) {
    const phases=[];
    const guest=catalog.launch(manifest.id,{expected,...flags,onPhase:p=>phases.push(p)});
    const timer=setTimeout(()=>guest.kill(),20000);
    try {
      assert.equal(await guest.done,null);
      assert.equal(guest.exitCode,0);
      if (flags.warmBoot===false) assert.equal(phases[0],'boot');
      else assert.ok(['boot','resumed'].includes(phases[0]));
    } finally {clearTimeout(timer);}
  }
  assert.throws(()=>catalog.launch(manifest.id,{expected,idleHalt:6}),/idle settings/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startWin31,inspectWin31,reviewWin31Media} from '../src/index.js';
import {win31Route} from './win31-route.js';

// DOS MZ header for the original test driver. These files have no GUI.
function mz(bytes) {
  const image=Buffer.alloc(32+bytes.length);
  [0x5a4d,image.length%512,Math.ceil(image.length/512),0,2,0x1000,0xffff,0,0xf000,0,0,0,0x1c,0]
    .forEach((word,i)=>image.writeUInt16LE(word,i*2));
  bytes.copy(image,32);
  return image;
}
function fixture(t) {
  const base=mkdtempSync(join(tmpdir(),'taf-d16-route-'));
  t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:5}));
  const local=join(base,'disks');
  const account={root:join(base,'store'),owner:12,generation:'a'};
  mkdirSync(local);
  const data=mz(win31Route);
  writeFileSync(join(local,'SETUP.EXE'),data);
  writeFileSync(join(local,'MEDIA.DAT'),'test');
  return {account,local,media:[local],data};
}

async function run(account,action,media) {
  const phases=[];
  let screen='';
  const vm=startWin31({...account,action,media,onFrame:f=>{
    if (f.mode==='text') screen=String.fromCharCode(...f.bytes).replace(/ +/g,' ').slice(0,380);
  },onPhase:p=>phases.push(p)});
  const timer=setTimeout(()=>vm.kill(),25000);
  try {
    const error=await vm.done;
    assert.equal(error,null,action+' '+error+' '+screen);
    assert.equal(vm.exitCode,0);
    assert.deepEqual(phases,['boot','connected']);
  } finally {clearTimeout(timer);vm.kill();await vm.done;}
}

test('D16 restricts setup to reviewed inputs, caller scope and fixed commands',t=>{
  const {account,local,media,data}=fixture(t);
  assert.deepEqual(reviewWin31Media(media),{sources:1,files:2,bytes:data.length+4});
  const start=extra=>startWin31({...account,onFrame(){},...extra});
  for(const profile of [{command:'X'},{action:'desktop /3'},{network:{}},{owner:0},
      {generation:''},{root:'relative'},{action:'setup'},{media},{action:'dos',media}])
    assert.throws(()=>start(profile));
  assert.throws(()=>start({action:'desktop'}),/WIN.COM/);
  assert.throws(()=>start({root:join(local,'store'),action:'setup',media}),/separate/);
  rmSync(join(local,'SETUP.EXE'));
  assert.throws(()=>reviewWin31Media(media),/Missing SETUP.EXE/);
});

test('D16 synthetic DOS installer, standard-mode arguments, document write and verified reopen on fresh VMs',
  {timeout:110000},async t=>{
    const {account,local,media,data}=fixture(t);
    assert.equal(inspectWin31(account).empty,true);
    await run(account,'setup',media);
    assert.deepEqual(readFileSync(join(local,'SETUP.EXE')),data);
    assert.equal(readFileSync(join(local,'MEDIA.DAT'),'ascii'),'test');
    assert.deepEqual(readdirSync(local).sort(),['MEDIA.DAT','SETUP.EXE']);
    assert.deepEqual(inspectWin31(account),{empty:false,launcher:true,kernel286:false,systemIni:false,
      winIni:false,notepad:true,documentBytes:null});
    assert.throws(()=>startWin31({...account,action:'setup',media,onFrame(){}}),/fresh/);
    assert.throws(()=>startWin31({...account,action:'reopen',onFrame(){}}),/D16.TXT/);
    rmSync(local,{recursive:true});
    await run(account,'desktop');
    await run(account,'notepad');
    assert.equal(inspectWin31(account).documentBytes,8);
    await run(account,'reopen');
    assert.equal(inspectWin31({...account,owner:13}).empty,true);
    assert.equal(inspectWin31({...account,generation:'b'}).empty,true);
    assert.equal(readdirSync(account.root).length,1);
  });

test('visiting FreeCOM and exiting before setup leaves the private drive eligible for setup',
  {timeout:30000},async t=>{
    const {account}=fixture(t);
    let prompt=false;
    const vm=startWin31({...account,action:'dos',onFrame:frame=>{
      if (prompt || !frame.bytes?.includes('C:\\>')) return;
      prompt=true;
      for (const key of ['e','x','i','t','enter']) vm.key(key);
    }});
    const timer=setTimeout(()=>vm.kill(),20000);
    try {
      assert.equal(await vm.done,null);
      assert.ok(prompt);
      assert.ok(inspectWin31(account).empty);
    } finally {clearTimeout(timer);vm.kill();await vm.done;}
  });

for (const code of [0,1]) test('D16 incomplete setup leaves no committed disk or lease even with exit '+code, {timeout:40000},async t=>{
  const {account,local,media}=fixture(t);
  writeFileSync(join(local,'SETUP.EXE'),mz(Buffer.from([0xb8,code,0x4c,0xcd,0x21])));
  const vm=startWin31({...account,action:'setup',media,onFrame(){}});
  const timer=setTimeout(()=>vm.kill(),25000);
  try {
    assert.throws(()=>inspectWin31(account),/locked/);
    assert.ok(await vm.done);
    assert.equal(vm.exitCode,1);
    assert.ok(inspectWin31(account).empty);
    assert.deepEqual(readdirSync(account.root),[]);
  } finally {clearTimeout(timer);vm.kill();await vm.done;}
});

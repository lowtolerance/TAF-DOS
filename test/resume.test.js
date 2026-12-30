import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startTafDos} from '../src/index.js';
import {slot} from '../src/session-state.js';
import {lines,preboot,system} from '../src/machine.js';

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'d9-'));
  const directory=join(root,'game');
  mkdirSync(directory);
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  // Poll COM1 and echo one key. The batch's writes must survive only in the VM.
  writeFileSync(join(directory,'WAIT.COM'),Buffer.from('baf803b03eeebafd03eca80174fbbaf803eceeb8004ccd21','hex'));
  writeFileSync(join(directory,'RUN.BAT'),lines('@echo off','echo before>OUT.TXT','echo private>D:\\TMP.TXT','WAIT.COM','type D:\\TMP.TXT>>OUT.TXT','echo done>>OUT.TXT'));
  return {directory,command:'RUN.BAT',warmBoot:true,checkpoint:{root:join(root,'vm'),owner:'alice'}};
}

test('private FreeDOS resumes in a new process with dirty C and D, scoped and single use',{timeout:30000},async t=>{
  const p=setup(t), phases=[];
  const path=slot(p), out=join(p.directory,'OUT.TXT');
  const first=startTafDos(p,()=>assert.ok(first.suspend()));
  t.after(()=>first.kill());
  assert.equal(first.suspend(),false);
  assert.throws(()=>startTafDos(p),/locked/);
  assert.equal(await first.done,null);
  assert.ok(first.suspended);
  assert.ok(!existsSync(out));
  const original=readFileSync(path);
  assert.notEqual(path,slot({...p,checkpoint:{...p.checkpoint,owner:'bob'}}));
  const bad=Buffer.from(original);
  bad[42]^=1;
  writeFileSync(path,bad);
  assert.match(await startTafDos(p).done,/damaged/);
  writeFileSync(path,original);
  assert.match(await startTafDos({...p,command:'OTHER.BAT'}).done,/game changed/);
  assert.match(await startTafDos({...p,checkpoint:{...p.checkpoint,policy:'changed'}}).done,/game changed/);
  const extra=join(p.directory,'EXTRA.TXT');
  writeFileSync(extra,'changed');
  assert.match(await startTafDos(p).done,/game changed/);
  rmSync(extra);
  assert.deepEqual(readFileSync(path),original);
  let output='';
  const next=startTafDos({...p,onPhase:x=>phases.push(x)},bytes=>{
    output+=bytes.toString();
    if(output==='>')next.write(Buffer.from('Z'));
  });
  t.after(()=>next.kill());
  assert.equal(await next.done,null);
  assert.deepEqual(phases,['restored','connected']);
  assert.equal(output,'>Z');
  assert.ok(!existsSync(path));
  assert.match(readFileSync(out,'ascii'),/before\s+private\s+done/);
});
test('reject live shared state and nonprivate device profiles before launch',t=>{
  const p=setup(t);
  for(const patch of [{shared:true},{nodeFiles:['X']},{maintenance:true},{tempDrive:true},{sound:true,onAudio(){}},{display:'vga',onFrame(){}}])
    assert.throws(()=>startTafDos({...p,...patch}),/exclusive private/);
  assert.throws(()=>startTafDos({...p,checkpoint:{...p.checkpoint,root:p.directory}}),/overlaps/);
});

test('D8 custom boot profiles reuse only a matching clean system, damaged cache boots cold',{timeout:60000},async t=>{
  const p=setup(t);
  const profile={handles:73,buffers:13,idleHalt:2,memsize:12,xms:true};
  const clean=system(profile);
  const file=clean.path;
  const original=existsSync(file)?readFileSync(file):null;
  t.after(()=>original?writeFileSync(file,original):rmSync(file,{force:true}));
  const id=await preboot(profile);
  assert.equal(id,clean.id);
  const sample=async (warmBoot,want)=>{
    const phases=[];
    const began=performance.now();
    let connected;
    const guest=startTafDos({directory:p.directory,command:'WAIT.COM',
      ...profile,files:profile.handles,warmBoot,onPhase:phase=>{
        phases.push(phase);
        if(phase==='connected')connected=performance.now()-began;
      }},()=>guest.write(Buffer.from('X')));
    t.after(()=>guest.kill());
    assert.equal(await guest.done,null);
    assert.deepEqual(phases,[want,'connected']);
    return Math.round(connected);
  };
  const cold=await sample(false,'boot'), warm=await sample(true,'resumed');
  t.diagnostic('Private COM1 prompt, custom XMS profile. Cold '+cold+' ms, warm '+warm+' ms');
  writeFileSync(file,Buffer.from('damaged'));
  await sample(true,'boot');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { assets, legacyHashes } from '../src/assets.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DiskOverlay } from '../src/overlay.js';
import { startTafDos, runMaintenance } from '../src/index.js';
import { preboot, system, lines } from '../src/machine.js';

const temp=t=>{
  const dir=mkdtempSync(join(tmpdir(),'taf-cold-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true,maxRetries:4}));
  return dir;
};

test('sector overlay tracks only writes and rejects incomplete or out-of-bounds transfers',()=>{
  const base=Buffer.alloc(4096,65);
  const disk=new DiskOverlay(base);
  const src=Buffer.alloc(1024,66);
  disk.set(512,src,()=>{});
  src.fill(0);
  assert.equal(disk.dirty.size,2);
  assert.equal(base[512],65);
  assert.equal(disk.get_from_cache(0,2048)[512],66);
  assert.equal(disk.get_from_cache(0,2048)[1536],65);
  assert.throws(()=>disk.get_state(),/dirty/);
  assert.throws(()=>disk.get_from_cache(0,513),/Invalid/);
  assert.throws(()=>disk.set(4096,src,()=>{}),/Invalid/);
  disk.apply();
  assert.equal(base[512],66);
  assert.equal(disk.dirty.size,0);
  assert.throws(()=>disk.set_state([90]),/Unexpected/);
});

test('one clean preboot resumes independent callers with distinct drives, commands and saves',{timeout:60000},async t=>{
  const sys=system();
  if(!existsSync(sys.path)) await preboot();
  const prior=readFileSync(sys.path);
  const calls=['ALPHA','BETA'].map(async name=>{
    const directory=temp(t), phases=[];
    const file=name+'.BAT';
    writeFileSync(join(directory,file),lines('@echo off','type D:\\TEST.TXT>COM1',
        'echo '+name+'>RESULT.TXT','echo other>D:\\TEST.TXT'));
    let data='';
    const call=startTafDos({directory,command:file,drops:{'TEST.TXT':lines(name)},
      warmBoot:true, onPhase:p=>phases.push(p)},b=>data+=b.toString('latin1'));
    t.after(()=>call.kill());
    assert.equal(await call.done,null);
    assert.equal(call.exitCode,0);
    assert.deepEqual(phases,['resumed','connected']);
    assert.equal(data.trim(),name);
    assert.equal(readFileSync(join(directory,'RESULT.TXT'),'ascii').trim(),name);
    assert.equal(existsSync(join(directory,'TEST.TXT')),false);
  });
  const outcomes=await Promise.allSettled(calls);
  for (const o of outcomes) if(o.status==='rejected') throw o.reason;
  assert.deepEqual(readFileSync(sys.path),prior);
  for (const opt of [{handles:36},{idleHalt:0},{buffers:8},{xms:true},{memsize:24}])
    assert.notEqual(system(opt).id,sys.id);
});

const bootPath = new URL('boot.img',assets);
const legacy = existsSync(bootPath) &&
  createHash('sha256').update(readFileSync(bootPath)).digest('hex') === legacyHashes['boot.img'];
const skipLegacy = legacy && 'Legacy FreeCOM lacks reliable CALL exit status';

test('unattended DOS maintenance allows silence, rejects errors and kills a wedged job',{timeout:30000,skip:skipLegacy},async t=>{
  const directory=temp(t), save=join(directory,'STATE.DAT');
  const write=(...commands)=>writeFileSync(join(directory,'WORK.BAT'),lines('@echo off',...commands));
  const profile={directory,command:'WORK.BAT',timeoutMs:10000,files:60,buffers:16};
  write('echo complete>STATE.DAT');
  await runMaintenance(profile);
  assert.equal(readFileSync(save,'ascii').trim(),'complete');
  writeFileSync(join(directory,'FAIL.COM'),Buffer.from('b8014ccd21','hex'));
  write('echo partial>STATE.DAT','FAIL.COM');
  await assert.rejects(runMaintenance(profile),/DOS command/);
  assert.equal(readFileSync(save,'ascii').trim(),'complete');
  write(':spin','goto spin');
  await assert.rejects(runMaintenance({...profile,timeoutMs:800}),/timed out/);
  await assert.rejects(runMaintenance({...profile,shared:true}),/private offline/);
  await assert.rejects(runMaintenance({...profile,drops:{'X':Buffer.alloc(1)}}),/private offline/);
  assert.equal(readFileSync(save,'ascii').trim(),'complete');
});

test('FreeCOM propagates missing commands, damaged binaries and nested failures without publishing earlier writes',
  {timeout:120000,skip:skipLegacy},async t=>{
    const directory=temp(t);
    const write=(name,contents)=>writeFileSync(join(directory,name),contents);
    write('EMPTY.EXE',Buffer.alloc(0));
    write('SHORT.EXE',Buffer.from('MZ'));
    write('FAIL.COM',Buffer.from('b8254ccd21','hex')); // Exit with code 37.
    write('NEST.BAT',lines('@echo off','echo incomplete>NEST.DAT','call NOSUCH.EXE'));
    write('BAD.BAT',lines('@echo off','call SHORT.EXE'));
    write('OUTER.BAT',lines('@echo off','call FAIL.COM'));
    const profile={directory,before:['echo pending>WRITE.DAT'],timeoutMs:12000};
    const cases=['MISSING.EXE /X /FMAINT','MISSING.BAT','NOSUCH','EMPTY.EXE','SHORT.EXE','FAIL.COM',
      'NEST.BAT','BAD.BAT','OUTER.BAT'];
    for (const [i,command] of cases.entries()) {
      await assert.rejects(runMaintenance({...profile,command,warmBoot:i%2===0}),error=>{
        assert.match(error.message,/DOS command/);
        if (command==='FAIL.COM' || command==='OUTER.BAT') assert.equal(error.exitCode,37);
        return true;
      },command);
      for (const file of ['WRITE.DAT','NEST.DAT']) assert.equal(existsSync(join(directory,file)),false,command);
    }
    // An explicit success after a handled nonzero return must still work.
    write('OK.COM', Buffer.from('b8004ccd21','hex'));
    write('RECOVER.BAT',lines('@echo off','call FAIL.COM','if errorlevel 37 call OK.COM'));
    await runMaintenance({...profile,command:'RECOVER'});
    assert.equal(readFileSync(join(directory,'WRITE.DAT'),'ascii').trim(),'pending');
  });

test('guest measurements never replace launch messages and stop on release',{timeout:30000},async t=>{
  for (const shared of [true,false]) {
    const directory=temp(t);
    writeFileSync(join(directory,'PING.BAT'),lines('@echo off','echo OK>COM1'));
    let data='';
    const job=startTafDos({directory,command:'PING.BAT',shared,warmBoot:true},b=>data+=b.toString());
    t.after(()=>job.kill());
    const first=job.usage();
    assert.equal(first,job.usage());
    const sample=await first;
    assert.equal(sample.pid,job.pid);
    assert.ok(sample.rss>0 && sample.cpu.user>=0 && sample.cpu.system>=0);
    assert.equal(await job.done,null);
    assert.equal(data.trim(),'OK');
    assert.equal(await job.usage(),null);
  }
});

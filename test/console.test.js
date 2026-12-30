import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { openConsole } from '../scripts/console.js';
import { scanCodes, captureText } from '../scripts/console-tty.js';
import { transactionPath } from '../src/storage.js';

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'taf-console-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'copy');
  mkdirSync(dir);
  return dir;
}

test('TTY console translates CP437, limits ANSI to generated controls and releases modifiers',()=>{
  const raw={}, screen=captureText(raw);
  raw.set_size_text(7,1);
  for(const [x,b] of [0x1b,91,0xdb,0xc4,0x9b,0x7f,0].entries()) raw.put_char(0,x,b,0,0,0xffffff);
  assert.equal(screen.text(),'←[█─¢⌂ ');
  const first=screen.draw(80,25,'Offline');
  assert.ok(first.includes(screen.text()));
  assert.equal(screen.draw(80,25,'Offline'),'');
  assert.deepEqual(scanCodes('A'),[42,30,158,170]);
  assert.deepEqual(scanCodes('>',{}),[42,52,180,170]);
  assert.deepEqual(scanCodes('',{name:'down'}),[224,80,224,208]);
  assert.deepEqual(scanCodes('',{name:'r',meta:true}),[56,19,147,184]);
  assert.deepEqual(scanCodes('',{name:'f10'}),[68,196]);
  assert.deepEqual(scanCodes('',{name:'unknown'}),[]);
});

test('command rejects noninteractive input, incomplete transactions and node locks',t=>{
  const dir=fixture(t);
  const run=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/console.js',import.meta.url)),'--copy',dir],{encoding:'utf8',timeout:5000});
  assert.equal(run.status,1);
  assert.match(run.stderr,/interactive terminal/);
  writeFileSync(transactionPath(dir),'pending');
  assert.throws(()=>openConsole(dir),/transaction/);
  rmSync(transactionPath(dir));
  mkdirSync(join(dir,'..','.taf-dos-locks-copy','ABC.DAT.lock'),{recursive:true});
  assert.throws(()=>openConsole(dir),/outstanding locks/);
});

async function waitFor(session,predicate) {
  const deadline=Date.now()+20000;
  while (!predicate()) {
    if (Date.now()>deadline) throw Error('Console timed out\n'+session.screen.text());
    await delay(50);
  }
}
async function command(s,line) {
  for(const ch of line) { s.key(ch); await delay(30); }
  s.key('\r',{name:'return'});
}
async function makeEdit(s) {
  await waitFor(s,()=>s.screen.text().includes('C:\\>'));
  await command(s,'echo test>cfg.dat');
  await waitFor(s,()=>s.screen.text().split('C:\\>').length>=3);
  await command(s,'exit');
  await waitFor(s,()=>s.ended);
  assert.ok(s.finished);
}

for(const mode of ['discard','save','interference']) {
  test('offline FreeDOS command shell edits a private FAT copy and handles '+mode,async t=>{
    const dir=fixture(t);
    const s=openConsole(dir,{allowSave:mode!=='discard'});
    let closed=false;
    try {
      await makeEdit(s);
      assert.deepEqual(readdirSync(dir),[]);
      closed=true;
      if (mode==='interference') {
        writeFileSync(join(dir,'LIVE.DAT'),'new');
        await assert.rejects(s.close(true),/changed outside/);
        assert.deepEqual(readdirSync(dir),['LIVE.DAT']);
      } else if (mode==='save') {
        await s.close(true);
        assert.equal(readFileSync(join(dir,'CFG.DAT'),'ascii').trim(),'test');
      } else {
        await assert.rejects(s.close(true),/requires --allow-save/);
        assert.deepEqual(readdirSync(dir),[]);
      }
    } finally { if (!closed) await s.close(); }
  });
}

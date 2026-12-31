import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const file=fileURLToPath(new URL('../scripts/win31.mjs',import.meta.url));
const cmd=(...args)=>spawnSync(process.execPath,[file,...args],{encoding:'utf8',timeout:12000});
test('D16 console accepts structural review without a TTY and never launches a guest on redirected input',t=>{
  const dir=mkdtempSync(join(tmpdir(),'taf-win31-cli-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const store=join(dir,'private');
  writeFileSync(join(dir,'SETUP.EXE'),'synthetic');
  assert.match(cmd('--help').stdout,/probe/);
  assert.deepEqual(JSON.parse(cmd('check',dir).stdout),{sources:1,files:1,bytes:9});
  assert.match(cmd('setup',store,dir).stderr,/interactive/);
  assert.equal(cmd('desktop',store,'extra').status,1);
  assert.equal(cmd('desktop','').status,1);
  assert.equal(cmd('reopen').status,1);
  assert.equal(existsSync(store),false);
  assert.equal(JSON.parse(cmd('status',store).stdout).empty,true);
});

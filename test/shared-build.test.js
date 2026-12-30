// Native development tools are optional for an installed runtime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { wait } from '../src/wait.js';
import { driver } from '../src/redirect.js';
import { desktopDriver } from '../src/desktop-driver.js';
import { idleKeysDriver } from '../src/idle-keys-driver.js';
import { idleKeysProbe } from './idle-keys.js';
import { tempProbe } from './temp.js';
import { fileManager } from '../src/desktop-files.js';

const supported=process.platform==='linux' && process.arch==='x64' &&
  ['as','ld'].every(name=>spawnSync(name,['--version']).status===0);
test('shared redirector and DOS guest probes match their assembly sources',
  {skip:!supported && 'requires GNU binutils for x86'}, t=>{
    const dir=mkdtempSync(join(tmpdir(),'taf-shared-build-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const obj=join(dir,'probe.o'), bin=join(dir,'probe.com');
    function build(path,child=false) {
      const source=fileURLToPath(new URL(path,import.meta.url));
      execFileSync('as',['--32',...(child?['--defsym','CHILD=1']:[]),source,'-o',obj]);
      execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',bin]);
      return readFileSync(bin);
    }
    assert.deepEqual(build('../src/redirect.S'),driver);
    assert.deepEqual(build('../src/wait.S'),wait);
    assert.deepEqual(build('../src/idle-keys.S'),idleKeysDriver);
    assert.deepEqual(build('./idle-keys.S'),idleKeysProbe);
    assert.deepEqual(build('./temp.S'),tempProbe);
    assert.deepEqual(build('../src/desktop.S'),desktopDriver);
    assert.deepEqual(build('../src/desktop-files.S'),fileManager);
    assert.ok(readFileSync(new URL('../scripts/scale.js',import.meta.url),'utf8').includes(build('../scripts/scale.S').toString('hex')));
    assert.ok(driver.length<=256,'resident size in paragraphs covers the PSP plus the loaded driver');
    const tests=readFileSync(new URL('./shared-live.test.js',import.meta.url),'utf8');
    for (const bytes of [build('./shared.S'),build('./shared-exec.S'),build('./shared-exec.S',true)])
      assert.ok(tests.includes(bytes.toString('hex')));
  });

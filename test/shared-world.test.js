import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runSharedWorld} from '../scripts/shared-world.mjs';

const build=process.platform==='linux' && process.arch==='x64' &&
  ['as','ld'].every(name=>spawnSync(name,['--version']).status===0);
test('D15 shared scoreboard matches its assembly source',
  {skip:!build && 'requires GNU binutils for x86'},()=>{
    const script=fileURLToPath(new URL('../scripts/shared-world-build.mjs',import.meta.url));
    execFileSync(process.execPath,[script,'--check']);
  });

const skip=!existsSync(new URL('../assets/boot.img',import.meta.url)) && !process.env.TAF_DOS_REQUIRE_SOURCE
  ? 'Provision the FreeDOS assets to run the shared scoreboard' : false;
test('FreeDOS players serialize contested writes, recover locks after forced exit and rejoin',
  {skip,timeout:60000},async()=>{
    assert.deepEqual(await runSharedWorld(),{players:2,launches:3,reconnects:1,commits:16,
      deniedLocks:9,deniedWrites:9,finalScore:'88',backupScore:'10'});
  });

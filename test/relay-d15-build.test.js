import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {relayD15} from './relay-d15.js';

const supported=process.platform==='linux' && process.arch==='x64' &&
  ['as','ld'].every(name=>spawnSync(name,['--version']).status===0);
test('Beacon Relay matches its FreeDOS assembly source',
  {skip:!supported && 'requires GNU binutils for x86'},()=>{
    const script=fileURLToPath(new URL('../scripts/relay-d15-build.mjs',import.meta.url));
    execFileSync(process.execPath,[script,'--check']);
  });

test('each Beacon Relay guest gets its own checked station count and world',()=>{
  const a=relayD15({count:2,world:1}), b=relayD15({count:8,world:255});
  assert.equal(a.subarray(0,4).toString('hex'),'eb020201');
  assert.equal(b.subarray(0,4).toString('hex'),'eb0208ff');
  assert.deepEqual(a.subarray(4),b.subarray(4));
  a.fill(0);
  assert.deepEqual(b,relayD15({count:8,world:255}));
  for (const count of [1,9,2.5,'2',undefined])
    assert.throws(()=>relayD15({count,world:1}),RangeError);
  for (const world of [0,256,3.7,'3',undefined])
    assert.throws(()=>relayD15({count:2,world}),RangeError);
});

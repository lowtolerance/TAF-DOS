import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectDosPackage,profilePackage} from '../src/package.js';
import {demoPackages} from '../scripts/catalog-demo.mjs';

test('D18 exports only a reviewed profile and newer version',()=>{
  const {bytes}=demoPackages()[0];
  const {manifest,files}=inspectDosPackage(bytes);
  const profile=structuredClone(manifest.enhancement);
  profile.scenes[0].description='Harbor entrance';
  const update=profilePackage(bytes,profile,'1.1.0');
  const review=inspectDosPackage(update);
  assert.deepEqual(review.files,files);
  assert.deepEqual(review.manifest,{...manifest,version:'1.1.0',enhancement:profile});
  assert.deepEqual(inspectDosPackage(bytes).manifest,manifest);
  for(const version of ['1.0.0','0.9.9','1.2.3.4']) assert.throws(()=>profilePackage(bytes,profile,version));
  assert.throws(()=>profilePackage(bytes,{...profile,shell:'DIR'},'2.0.0'));
  bytes[bytes.length-1]^=1;
  assert.throws(()=>profilePackage(bytes,profile,'1.0.1'),/integrity/);
});

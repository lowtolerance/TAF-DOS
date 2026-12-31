// Optional TAF 1.8 A9 trial. Use only a selected package's public help.
// Never read a live guest, screen, save, caller identity or terminal history.
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {inspectDosPackage} from '../src/package.js';
import {demoPackages} from './catalog-demo.mjs';
import assert from 'node:assert/strict';

const load=(name,path)=>import(process.argv[2] ?
  pathToFileURL(join(resolve(process.argv[2]),path)).href : '@lowtolerance/taf/'+name);
const {createInvocation}=await load('host','src/services/host.js');
const {createVision}=await load('ai/vision','src/ai/vision.js');
const call=createInvocation({tenant:'harbor',app:'catalog',user:'demo',generation:1});
const session=createVision({identity:call.identity,enabled:false});
try {
  const {manifest}=inspectDosPackage(demoPackages()[0].bytes);
  const scene=manifest.enhancement.scenes[0];
  const text=[manifest.title,scene.title,scene.description,
    ...scene.actions.map(a=>'['+a.key+'] '+a.label)].join('\n');
  const review=session.inspect({kind:'document',text},'south');
  assert.equal(session.available,false);
  assert.ok(review.evidence.some(e=>e.ref==='L5' && e.text.includes('Keep south')));
  console.log('Offline help',review.evidence);
} finally {session.discard();call.dispose();}

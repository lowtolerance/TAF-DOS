import test from 'node:test';
import assert from 'node:assert/strict';
import {screen,sample} from './pixel-fixture.js';
import {learnPixels,pixelWords} from '../scripts/designer/pixel-font.mjs';
import {automaticProfile} from '../scripts/designer/automatic.mjs';
import {discoverItems} from '../scripts/designer/discover-items.mjs';

for(const fixed of [false,true]) test('D39 read unseen names from '+(fixed?'embedded fixed':'proportional')+' strokes',()=>{
  const {frame,box}=screen({fixed});
  const font=learnPixels(frame,{box,sample});
  assert.equal(font.table.size,8);
  const {frame:f}=screen({fixed,teach:false});
  assert.equal(discoverItems([f]),undefined);
  const {profile}=automaticProfile([f],null,[font]);
  assert.deepEqual(profile.scenes[0].hud.find(r=>r.items).items.names,['IRON RING','GOLD','OIL']);
  assert.doesNotMatch(JSON.stringify(profile),/LONG ROAD|wordGap|pixelFont/);
  const unknown=screen({fixed,labels:['IRON X','GOLD','OIL']}).frame;
  assert.ok(!pixelWords(unknown,font).some(hit=>hit.line.startsWith('IRON')));
});

test('D39 multiple samples merge atomically and conflicting labels leave prior learning intact',()=>{
  const {frame,box}=screen({});
  assert.throws(()=>learnPixels(frame,{box:{...box,w:20},sample:'LONG'}),/cuts through/);
  const first=learnPixels(frame,{box:{...box,w:22},sample:'LONG'});
  const all=learnPixels(frame,{box,sample},first);
  assert.equal(first.table.size,4);
  assert.equal(all.table.size,8);
  assert.throws(()=>learnPixels(frame,{box,sample:'XONG ROAD I'},all));
  assert.throws(()=>learnPixels(frame,{box,sample:'LONG ROAD L'},all));
  assert.throws(()=>learnPixels(frame,{box,sample,gap:1},all));
  assert.equal(all.table.size,8);
});

test('D39 refuse invalid regions, extra colors without ink, and incomplete selections',()=>{
  const {frame,box}=screen({});
  assert.throws(()=>learnPixels(frame,{box:{...box,x:-1},sample}));
  assert.throws(()=>learnPixels(frame,{box,sample:'LONG'}));
  frame.indices[box.y*frame.width+box.x]=7;
  assert.throws(()=>learnPixels(frame,{box,sample}));
  assert.equal(learnPixels(frame,{box,sample,ink:15}).table.size,8);
});

test('D39 reuse stroke shapes across observed ink colors without assuming every color is text',()=>{
  const {frame,box}=screen({});
  const prior=learnPixels(frame,{box,sample});
  const gray=screen({ink:8});
  const f=screen({ink:8,teach:false}).frame;
  assert.deepEqual(pixelWords(f,prior),[]);
  const shared=learnPixels(gray.frame,{box:{...box,w:22},sample:'LONG'},prior);
  assert.deepEqual(shared.colorsUsed,[15,8]);
  assert.deepEqual(pixelWords(f,shared).map(r=>r.line),['IRON RING','GOLD','OIL']);
  assert.deepEqual(prior.colorsUsed,[15]);
});

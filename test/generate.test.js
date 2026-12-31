import test from 'node:test';
import assert from 'node:assert/strict';
import {generate} from '../scripts/designer/generate.mjs';
import {describeFrame} from '../src/enhancement.js';

function text(...rows) {
  return {mode:'text',width:40,height:rows.length,
    bytes:Buffer.from(rows.map(r=>r.padEnd(40)).join(''))};
}
function picture(bg,x) {
  const indices=Buffer.alloc(320*200,bg);
  indices[100*320+x]=2;
  return {mode:'graphics',width:320,height:200,indices};
}
test('D19 recurring header, variable HUD, distinct choices and unseen counter',()=>{
  const home=n=>text('STATION','Fuel '+n,'[1] Launch');
  const {profile,matches,reports}=generate([home(8),text('STATION','Map','[2] Back'),home(99)]);
  assert.deepEqual(matches,[0,1,0]);
  assert.equal(reports[0].count,2);
  assert.ok(profile.scenes[0].anchors.every(a=>!/[0-9]/.test(a.value)));
  assert.match(describeFrame(home(102),profile).plain,/Fuel 102/);
  assert.equal(profile.scenes[0].actions[0].label,'Launch');
  assert.equal(describeFrame(text('Elsewhere','Location','Return'),profile),null);
});
test('D19 indexed motion stays out of anchors and drives padded focus',()=>{
  const frames=[picture(0,10),picture(0,20),picture(9,20)];
  const {profile,reports,matches}=generate(frames);
  assert.deepEqual(matches,[0,0,1]);
  assert.equal(reports[0].count,2);
  assert.deepEqual(profile.scenes[0].focus,{x:2,y:92,w:27,h:17});
  assert.ok(describeFrame(picture(0,15),profile));
  assert.deepEqual(generate(frames).profile,profile);
});
test('D19 bounds, ambiguous number-only differences, no usable text',()=>{
  assert.throws(()=>generate([]),/2 to 16/);
  assert.throws(()=>generate(Array(17).fill(text('home'))),/2 to 16/);
  assert.throws(()=>generate([text('123'),text('456')]),/reliable anchors/);
  assert.throws(()=>generate([text('Menu [1] Start'),text('Menu [2] Start')]),/reliable anchors/);
});
test('D19 keeps graphics and text separate and flags singleton captures',()=>{
  const {reports,matches}=generate([text('Title'),picture(0,5)]);
  assert.deepEqual(matches,[0,1]);
  assert.deepEqual(reports.map(r=>r.samples),[1,1]);
});

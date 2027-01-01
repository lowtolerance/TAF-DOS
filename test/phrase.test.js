import test from 'node:test';
import assert from 'node:assert/strict';
import {menuFrame} from './menu-fixture.js';
import {phraseFont} from '../scripts/designer/phrases.mjs';
import {automaticProfile} from '../scripts/designer/automatic.mjs';
import {pixelWords} from '../scripts/designer/pixel-font.mjs';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';
import {visibleInterface} from '../src/interface.js';

test('D40 learn from multiple labels and read a novel word without a transcription',()=>{
  const f=menuFrame(),font=phraseFont([f]);
  assert.ok(font.evidence.length>=3);
  assert.equal(pixelWords(menuFrame(['GOLD RING']),font)[0].line,'GOLD RING');
  assert.equal(phraseFont([menuFrame(['MAIN MENU','MAIN MENU','MAIN MENU'])]),undefined);
  assert.equal(phraseFont([menuFrame(['START GAME','OPTIONS'])]),undefined);
});
test('D41 graphical menus and controls expire when the label changes or fades',()=>{
  const f=menuFrame(),{profile}=automaticProfile([f]);
  const p=validateEnhancement(JSON.parse(JSON.stringify(profile)));
  const view=describeFrame(f,p);
  assert.equal(view.ui.filter(a=>a.role==='menu').length,5);
  assert.equal(view.actions[0].key,'enter');
  const rule=p.scenes[0].ui.find(r=>r.line==='PRESS ENTER');
  f.indices[rule.y*f.width+45]^=15;
  assert.ok(!describeFrame(f,p)?.actions.length);
  f.palette.fill(0);
  assert.ok(!describeFrame(f,p)?.ui.length);
  rule.pixels='ff';
  assert.throws(()=>validateEnhancement(p));
});
test('D41 keyed menus, dialogue, press prompts and duplicate-key suppression',()=>{
  const text=lines=>({mode:'text',width:40,height:lines.length,
    bytes:Buffer.from(lines.map(l=>l.padEnd(40)).join(''))});
  const f=text(['TRADE POST','(B) Buy','S. Sell','Pilot: "Stay close."','Press ESC to leave']);
  const {profile}=automaticProfile([f]);
  const v=describeFrame(f,profile);
  assert.deepEqual(v.actions.map(a=>a.key),['b','s','escape']);
  assert.equal(v.ui[2].role,'dialogue');
  assert.deepEqual(visibleInterface(true,text(['(A) Buy','[a] Attack'])),[]);
});

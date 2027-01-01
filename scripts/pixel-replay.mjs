// Train on words from the introduction, the panel heading and weight.
// Neither the item caption nor the game's font file supplies training data.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {automaticProfile} from './designer/automatic.mjs';
import {learnPixels} from './designer/pixel-font.mjs';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';
import {hudCells} from './catalog-ui.mjs';
import {verifyGameTiers} from './game-tiers.mjs';

const file=name=>readFileSync(join(process.argv[2],name));
const palette=file('pal.rgb');
function capture(name) {
  const indices=file(name+'.idx'),rgba=Buffer.alloc(4*indices.length);
  assert.equal(indices.length,800*600);
  assert.equal(palette.length,768);
  indices.forEach((c,i)=>{rgba.set(palette.subarray(3*c,3*c+3),4*i);rgba[4*i+3]=255;});
  return {width:800,height:600,mode:'graphics',indices,palette,rgba};
}
const first=capture('scroll'),again=capture('again');
const intro=capture('intro');
let font;
for(const [frame,x,y,w,sample] of [
  [intro,216,150,168,'possibly have guessed'],
  [intro,568,180,128,'trouble avoiding'],
  [intro,127,210,48,'colony'],
  [first,38,55,112,'Your inventory'],
  [first,223,89,48,'[200g]']
]) {
  const box={x,y,w,h:8};
  const colors=new Set();
  for(let j=y;j<y+8;j++) for(let i=x;i<x+w;i++) colors.add(frame.indices[j*frame.width+i]);
  const brightness=c=>palette[3*c]+palette[3*c+1]+palette[3*c+2];
  const ink=[...colors].sort((a,b)=>brightness(b)-brightness(a))[0];
  font=learnPixels(frame,{box,sample,ink,gap:8},font);
}
assert.equal(font.colorsUsed.length,2);
assert.ok(!automaticProfile([first]).profile.scenes[0].hud?.some(r=>r.items));
const study=automaticProfile([first],undefined,[font]);
console.log(study.reports[0].inventory);
const profile=validateEnhancement(JSON.parse(JSON.stringify(study.profile)));
const rule=profile.scenes[0].hud.find(r=>r.items);
assert.deepEqual(rule.items.names,['encrypted scroll']);
const samples=[];
for(const f of [first,again]) {
  const view=describeFrame(f,profile);
  assert.ok(view?.hud.some(h=>h.value==='encrypted scroll'));
  samples.push([f,hudCells(view,40),/ITEM 1 encrypted scroll/]);
}
verifyGameTiers(samples);

// Original DOSBox captures only. No grid, manual masks, or item names
// are passed to automaticProfile. The expected result is test-only.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {automaticProfile} from './designer/automatic.mjs';
import {localFonts} from './designer/atlas.mjs';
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
const fonts=localFonts([{path:'GRAPHICS/FONT.PCX',data:file('FONT.PCX')}]);
const study=automaticProfile([first],undefined,fonts);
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

import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {automaticProfile} from './designer/automatic.mjs';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';
import {hudCells} from './catalog-ui.mjs';
import {verifyGameTiers} from './game-tiers.mjs';

const file=name=>readFileSync(join(process.argv[2],name));
function graphics(name) {
  const palette=file('pal.rgb'),indices=file(name+'.idx'),rgba=Buffer.alloc(4*indices.length);
  assert.equal(indices.length,800*600);
  assert.equal(palette.length,768);
  indices.forEach((c,i)=>{rgba.set(palette.subarray(3*c,3*c+3),4*i);rgba[4*i+3]=255;});
  return {width:800,height:600,mode:'graphics',indices,palette,rgba};
}
function text(name) {
  const bytes=file(name+'.txt');
  assert.equal(bytes.length,2000);
  return {mode:'text',width:80,height:25,bytes,fg:new Uint32Array(2000).fill(0xeeeeee),
    bg:new Uint32Array(2000),flags:Buffer.alloc(2000),cursor:{col:-1,row:-1,visible:false}};
}
const samples=[];
const generate=(f,grid)=>validateEnhancement(JSON.parse(JSON.stringify(automaticProfile([f],grid).profile)));
const scroll=graphics('scroll'),again=graphics('again');
const icons=generate(scroll,JSON.parse(file('grid.json')));
for(const f of [scroll,again]) {
  const view=describeFrame(f,icons);
  assert.ok(view?.hud?.some(a=>a.value==='encrypted scroll'),view?.plain);
  samples.push([f,hudCells(view,40),/ITEM 1 encrypted scroll/]);
}
const sword=text('sword'),unarmed=text('unarmed');
const profile=generate(sword);
for(const f of [sword,unarmed]) {
  const view=describeFrame(f,profile);
  const expected=f===sword?/WEAPON a a \+0 short sword/:/ITEM a a \+0 short sword/;
  assert.match(view?.plain,expected);
  if(f===unarmed) assert.doesNotMatch(view.plain,/WEAPON a/);
  for(const re of [expected,/ITEM b a \+0 scale mail/,/ITEM c a \+0 shield/,/ITEM d a bread ration/])
    samples.push([f,hudCells(view,40),re,/Inventory/]);
}
verifyGameTiers(samples);

import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticProfile} from '../scripts/designer/automatic.mjs';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';
import {statusFrame} from './status-fixture.js';

const high=statusFrame(),low=statusFrame(true);
const {profile}=automaticProfile([low,high]);
const read=f=>describeFrame(f,profile)?.hud.map(h=>h.label+' '+h.value)??[];

test('D35 infer heart, round count, inventory occupancy and two full-area gauges',()=>{
  for(const part of ['HP 3','AMMO 5','PACK 2/4','HP 75%','LEVEL 75%']) assert.ok(read(high).includes(part),part);
  for(const part of ['HP 1','AMMO 2','PACK 1/4','HP 25%','LEVEL 25%']) assert.ok(read(low).includes(part),part);
  assert.deepEqual(validateEnhancement(JSON.parse(JSON.stringify(profile))),profile);
});

test('D35 decline damaged, extended, unfamiliar or faded icons without stale readings',()=>{
  const damaged=statusFrame();
  damaged.indices[5*240+7]=88;
  damaged.indices[106*240+21]=60;
  assert.ok(!read(damaged).some(v=>/^HP 3$|^PACK/.test(v)));
  const extended=statusFrame();
  for(let y=4;y<12;y++) extended.indices.copyWithin(y*240+41,y*240+5,y*240+14);
  assert.ok(!read(extended).includes('HP 3'));
  assert.deepEqual(read({...low,palette:Buffer.alloc(768)}),[]);
  assert.ok(read(high).includes('HP 3'));
});

test('D35 check every scanline and border, support full and empty gauges',()=>{
  const f=statusFrame();
  for(let i=5;i<11;i++) f.indices.fill(1,i*240+122,i*240+162);
  const p=automaticProfile([f,low]).profile;
  assert.ok(describeFrame(f,p).plain.includes('HP 100%'));
  for(let i=5;i<11;i++) f.indices.fill(3,i*240+122,i*240+162);
  assert.ok(read(f).includes('HP 0%'));
  f.indices[5*240+141]=1;
  f.indices[38*240+220]=1;
  assert.ok(!read(f).some(v=>v.endsWith('%')));
});

test('D35 reject oversized, malformed and unknown visual rule parameters',()=>{
  for(const item of profile.scenes[0].hud.filter(r=>r.visual)) {
    const bad=item.role==='icons'?[{count:17},{step:0},{tiles:['ff']},{h:-1}]:
      [{vertical:1},{fill:item.visual.empty},{thickness:0}];
    for(const patch of [...bad,{unknown:true}]) {
      const copy=structuredClone(profile);
      copy.scenes[0].hud=[{...item,visual:{...item.visual,...patch}}];
      assert.throws(()=>validateEnhancement(copy),/HUD/);
    }
  }
});

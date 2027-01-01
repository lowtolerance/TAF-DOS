import test from 'node:test';
import assert from 'node:assert/strict';
import {listFrame,customList,customSheet} from './discovery-fixture.js';
import {automaticProfile} from '../scripts/designer/automatic.mjs';
import {localFonts} from '../scripts/designer/atlas.mjs';
import {discoverItems} from '../scripts/designer/discover-items.mjs';
import {describeFrame} from '../src/enhancement.js';

test('D38 discover aligned rows with unequal icons at different pitches and positions',()=>{
  for(const opts of [{},{x:47,y:26,step:30,size:16}]) {
    const f=listFrame(opts);
    const {profile}=automaticProfile([f]);
    const rule=profile.scenes[0].hud.find(r=>r.items);
    assert.deepEqual(rule.items.names,['SWORD','POTION','KEY']);
    assert.equal(rule.items.step,opts.step??21);
    const view=describeFrame(f,profile);
    assert.match(view.plain,/ITEM 3 KEY/);
    f.indices[rule.y*f.width+rule.x]=88;
    assert.doesNotMatch(describeFrame(f,profile)?.plain??'',/ITEM 1 SWORD/);
  }
});
test('D38 conflicting names, broken captions and lone unheaded rows are withheld',()=>{
  const f=listFrame();
  assert.equal(discoverItems([f,listFrame({labels:['SPEAR','POTION','KEY']})]),undefined);
  assert.equal(discoverItems([f,listFrame({damage:true})]),undefined);
  assert.equal(discoverItems([listFrame({labels:['KEY','KEY']})]),undefined);
  const single=listFrame({labels:['SWORD']});
  single.indices.fill(0,0,20*single.width);
  assert.equal(discoverItems([single]),undefined);
});
test('D38 truncated and invalid PCX streams produce no font',()=>{
  for(const n of [0,128,256,524289]) {
    const data=Buffer.alloc(n);
    if(n>=128) {
      data.set([10,5,1,8,0,0,0,0,127,0,127,0]);
      data.set([1,128,0],65);
      if(n>128) data[128]=192;
    }
    assert.deepEqual(localFonts([{path:'FONT.PCX',data}]),[]);
  }
});
test('D38 recover unfamiliar ASCII atlas without a grid or caption sample',()=>{
  const f=customList();
  assert.equal(discoverItems([f]),undefined);
  const rule=discoverItems([f],localFonts([customSheet()]));
  assert.deepEqual(rule.items.names,['SWORD','POTION','KEY']);
});

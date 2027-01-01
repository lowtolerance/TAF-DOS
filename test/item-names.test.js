import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticProfile} from '../scripts/designer/automatic.mjs';
import {itemList} from '../scripts/designer/item-names.mjs';
import {builtIn} from '../src/bitmap-font.js';
import {validateHud,readHud} from '../src/hud.js';
import {pack} from './pack-fixture.js';
import {describeFrame} from '../src/enhancement.js';

function labeled(active,name) {
  const f=pack([1,2],active);
  for(const [i,c] of [...'ITEM: '+name].entries()) {
    for(const [j,b] of [...builtIn[c]].entries())
      f.indices[(64+Math.floor(j/6))*240+14+6*i+j%6]=Number(b);
  }
  return f;
}
const a=labeled(0,'SWORD'),b=labeled(1,'PISTOL');
const grid={icon:{x:19,y:101,w:11,h:11,step:16,count:1},
  caption:{x:50,y:64,length:8,font:{w:6,h:7,ink:1,paper:0}}};

test('D37 auto-match highlighted icons to unique ITEM captions',()=>{
  const {profile}=automaticProfile([a,b]);
  assert.match(describeFrame(a,profile).plain,/ACTIVE SWORD/);
  assert.match(describeFrame(b,profile).plain,/ACTIVE PISTOL/);
  const ambiguous=automaticProfile([a,b,labeled(0,'CLUB')]).profile;
  assert.match(describeFrame(a,ambiguous).plain,/ACTIVE Item 1/);
  assert.doesNotMatch(describeFrame(b,automaticProfile([a,labeled(1,'SWORD')]).profile).plain,/ACTIVE SWORD/);
});

test('D37 read calibrated icons without a caption at runtime and suppress damaged tiles',()=>{
  const rule=itemList([a],grid);
  const rules=validateHud([rule],'graphics',240,120);
  const f=pack([1,2]);
  assert.equal(readHud(rules,f)[0].value,'SWORD');
  f.indices[105*240+20]=99;
  assert.deepEqual(readHud(rules,f),[]);
  assert.equal(itemList([a,b],grid),undefined);
  assert.throws(()=>itemList([a],{...grid,icon:{...grid.icon,count:80}}));
  for(const patch of [{names:['bad\x1b']},{tiles:['00']},{count:17},{step:0}])
    assert.throws(()=>validateHud([{...rule,items:{...rule.items,...patch}}],'graphics',240,120));
});

test('D37 text inventory identifies weapon changes and refuses duplicate keys',()=>{
  const frame=(marker,key='b')=>({mode:'text',width:40,height:4,bytes:Buffer.from(
    ['Inventory: 2 items','a - blade'+marker,key+' - torch',''].map(s=>s.padEnd(40)).join(''))});
  const {profile}=automaticProfile([frame(' (weapon)'),frame('')]);
  assert.equal(profile.scenes.length,1);
  assert.match(describeFrame(frame(' (weapon)'),profile).plain,/WEAPON a blade/);
  assert.match(describeFrame(frame(''),profile).plain,/ITEM a blade/);
  assert.deepEqual(describeFrame(frame('','a'),profile).hud,[]);
});

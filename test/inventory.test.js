import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrameReader,validateEnhancement,describeFrame} from '../src/enhancement.js';
import {frames,pack,reviewed,profile,rule} from './pack-fixture.js';

test('D36 learn three identities, confirm weapon semantics and round trip',()=>{
  assert.deepEqual(rule.visual.names,['Item 1','Item 2','Item 3']);
  assert.match(describeFrame(frames[2],profile).plain,/ACTIVE Item 2/);
  const p=validateEnhancement(JSON.parse(JSON.stringify(reviewed())));
  assert.match(describeFrame(frames[2],p).plain,/WEAPON Pistol/);
  assert.doesNotMatch(describeFrame(pack([1]),p).plain,/WEAPON/);
});
test('D36 distinguish acquisition, weapon switch, exchange, replacement and duplicate movement',()=>{
  const read=createFrameReader(reviewed());
  const lines=frames.map((f,i)=>read(f,i).plain);
  assert.doesNotMatch(lines[0],/PICKUP/);
  assert.match(lines[1],/PICKUP Pistol/);
  assert.match(lines[2],/EQUIP Sword > Pistol/);
  assert.match(lines[3],/SWAP Pistol \/ Sword/);
  assert.doesNotMatch(lines[3],/PICKUP|EQUIP/);
  assert.match(lines[4],/SWAP Sword > Orb/);
  assert.doesNotMatch(read(frames[4],5).plain,/SWAP/);
  assert.match(read(pack([2,3,2]),6).plain,/PICKUP Pistol/);
  assert.doesNotMatch(read(pack([2,3,0,2]),7).plain,/PICKUP|SWAP|LOST/);
  assert.match(read(pack([2,3]),8).plain,/LOST Pistol/);
});
test('D36 suppress ambiguous artwork and reset across gaps, scene changes and sessions',()=>{
  const p=reviewed(),read=createFrameReader(p);
  for(const bad of [pack([1]),pack([1,2],1),pack([1],0)]) {
    if(bad.indices[100*240+18]===2) bad.palette.fill(0);
    else if(bad.indices[100*240+34]===2) {
      const other=pack([1],0);
      for(let j=100;j<113;j++) bad.indices.set(other.indices.subarray(j*240+18,j*240+31),j*240+18);
    } else bad.indices[106*240+23]=99;
    read(frames[0],1);
    assert.doesNotMatch(read(bad,2)?.plain??'',/WEAPON|PACK|SLOT/);
    assert.doesNotMatch(read(frames[1],3).plain,/PICKUP/);
  }
  read(frames[0],4);
  assert.doesNotMatch(read(frames[1],2000).plain,/PICKUP/);
  read(frames[0],2001);
  assert.doesNotMatch(createFrameReader(p)(frames[1]).plain,/PICKUP/);
  read({...frames[0],width:1},2002);
  assert.doesNotMatch(read(frames[1],2003).plain,/PICKUP/);
});
test('D36 reject duplicate identities, terminal controls and invalid highlights',()=>{
  for(const patch of [{names:['A','a','B']},{names:['A','B','\x1b']},{highlight:4},{highlight:undefined},{weapon:1}]) {
    const p=reviewed();
    Object.assign(p.scenes[0].hud.find(r=>r.visual?.names).visual,patch);
    assert.throws(()=>validateEnhancement(p));
  }
});

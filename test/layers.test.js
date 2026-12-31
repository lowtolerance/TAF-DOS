import test from 'node:test';
import assert from 'node:assert/strict';
import {readProportional,proportionalSpec} from '../src/proportional.js';
import {validateHud} from '../src/hud.js';
import {watch,stormScene} from '../scripts/designer/watch.mjs';

const rules=validateHud(stormScene.hud,'graphics',320,200);
function panel(kind,second) {
  const indices=watch(kind).subarray(-64000);
  if(second) indices.set(indices.subarray(176*320),152*320);
  return {indices,width:320,height:200};
}
test('D24 dense moving tile and overlapping glyphs on both guest panels',()=>{
  for(const second of [false,true]) {
    const frame=panel('storm',second);
    const patch=Array.from({length:52},(_,i)=>frame.indices[(153+Math.floor(i/13))*320+i%13]);
    assert.ok(patch.filter(n=>n===230 || n===231).length>26);
    const before=frame.indices.slice().toString('hex');
    assert.deepEqual(rules.map(r=>readProportional(frame,r).value),
      second?['019/100','08','KEY']:['081/100','11','OIL']);
    assert.equal(frame.indices.toString('hex'),before);
    frame.indices[153*320]=77;
    assert.equal(readProportional(frame,rules[0]).accepted,false);
  }
});
test('D24 ambiguous overlapping inventory hides only that field',()=>{
  const frame=panel('ambiguous',true);
  assert.deepEqual(rules.map(r=>readProportional(frame,r).value),['019/100','08',undefined]);
  assert.equal(readProportional(frame,rules[2]).reason,'Ambiguous composite');
});
test('D24 the later glyph overwrites a stroke and leaves adjacent pixels visible',()=>{
  const adaptive=proportionalSpec({inks:[1,2],h:2,overlap:1,glyphs:{A:'1011',B:'2002'}});
  const indices=Uint8Array.of(1,2,0,0,1,2);
  const read=()=>readProportional({indices,width:3,height:2},{x:0,y:0,length:3,adaptive});
  assert.equal(read().value,'AB');
  indices[4]=0;
  assert.equal(read().accepted,false);
});
test('D24 tile alone handles dense ink and rejects an invisible field',()=>{
  const adaptive=proportionalSpec({inks:[1,2],h:2,tile:[0,0,1,2],glyphs:{A:'1021'}});
  const indices=Uint8Array.of(2,1,2,2,2,1);
  const read=()=>readProportional({indices,width:3,height:2},{x:1,y:0,length:2,adaptive});
  assert.equal(read().value,'A');
  indices.fill(2);
  assert.equal(read().accepted,false);
});
test('D24 reject invalid bounds, incompatible options and self references',()=>{
  for(const opt of [{overlap:-1},{overlap:5},{tile:[0,0,0,4]},{tile:[0,0,65,1]},
    {tile:[35,157,1,1]},{tile:[319,1,2,1]},{tile:[0,199,2,2]},{space:1},{joined:true}])
    assert.throws(()=>validateHud([{...rules[0],adaptive:{...rules[0].adaptive,...opt}}],'graphics',320,200));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readProportional} from '../src/proportional.js';
import {validateHud} from '../src/hud.js';
import {watch,veilScene} from '../scripts/designer/watch.mjs';

const rules=validateHud(veilScene.hud,'graphics',320,200);
function panel(second) {
  const indices=watch('veil').subarray(-64000);
  if(second) indices.set(indices.subarray(176*320),152*320);
  return {indices,width:320,height:200};
}
test('D26 growing and shrinking fields, partial cover and fully covered ammo digit',()=>{
  for(const second of [true,false]) {
    const frame=panel(second),before=Buffer.from(frame.indices);
    const results=rules.map(r=>readProportional(frame,r));
    assert.deepEqual(results.map(r=>r.value),second?['9/100','24','ROPE']:['100/100','7','OIL']);
    assert.ok(results[0].confidence<100);
    assert.deepEqual(frame.indices,before);
    const [health,ammo]=rules;
    assert.equal(readProportional(frame,{...health,adaptive:{...health.adaptive,threshold:100}}).accepted,false);
    assert.equal(readProportional(frame,{...ammo,adaptive:{...ammo.adaptive,copy:undefined}}).accepted,false);
  }
});
test('D26 covered duplicate, inconsistent readings and trailing cover fail closed',()=>{
  const frame=panel(true),[,ammo,pack]=rules;
  frame.indices[157*320+166]=230;
  assert.equal(readProportional(frame,ammo).reason,'Copies disagree');
  for(let y=157;y<171;y++) frame.indices.fill(205,y*320+135,y*320+167);
  assert.equal(readProportional(frame,ammo).accepted,false);
  frame.indices[160*320+310]=205;
  assert.equal(readProportional(frame,pack).accepted,false);
});
test('D26 a count limit cannot quietly trim a suffix',()=>{
  const pack=rules[2];
  assert.equal(readProportional(panel(true),{...pack,adaptive:{...pack.adaptive,count:[1,3]}}).accepted,false);
});
test('D26 ambiguous partially masked templates suppress the field',()=>{
  const [r]=validateHud([{x:0,y:0,length:2,role:'inventory',adaptive:{
    inks:[1],covers:[2],kerning:[0,1],count:[1,2],threshold:75,h:3,glyphs:{X:'111110',Y:'111101'}
  }}],'graphics',2,3);
  const frame={width:2,height:3,indices:Uint8Array.of(1,1,1,2,1,2)};
  assert.equal(readProportional(frame,r).reason,'Ambiguous reading');
});
test('D26 reject malformed ranges, conflicting colors and unsafe duplicate bounds',()=>{
  const r=rules[1];
  for(const opt of [{count:[0,1]},{count:[3,2]},{count:[1,41]},{count:[1]},{count:[1,1.2]},
    {covers:[]},{covers:[230]},{covers:[1,1]},{covers:[256]},{copy:[195,157]},
    {copy:[140,190]},{copy:[315,0]},{copy:[0]}])
    assert.throws(()=>validateHud([{...r,adaptive:{...r.adaptive,...opt}}],'graphics',320,200));
});

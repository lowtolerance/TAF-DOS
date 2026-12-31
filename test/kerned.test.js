import test from 'node:test';
import assert from 'node:assert/strict';
import {readProportional,proportionalSpec} from '../src/proportional.js';
import {validateHud} from '../src/hud.js';
import {watch,driftScene} from '../scripts/designer/watch.mjs';

const rules=validateHud(driftScene.hud,'graphics',320,200);
test('D25 unrelated backgrounds without a tile or a previous frame',()=>{
  for(const second of [true,false]) {
    const indices=watch('drift').subarray(-64000);
    if(second) indices.set(indices.subarray(176*320),152*320);
    const frame={indices,width:320,height:200};
    const original=Buffer.from(indices);
    assert.ok(rules.every(r=>!r.adaptive.tile));
    const readings=rules.map(r=>readProportional(frame,r));
    assert.deepEqual(readings.map(r=>r.value),second?['019/100','08','KEY']:['081/100','11','OIL']);
    assert.ok(readings.every(r=>r.confidence>=75 && r.confidence<100));
    assert.deepEqual(indices,original);
    const strict={...rules[0],adaptive:{...rules[0].adaptive,threshold:100}};
    assert.equal(readProportional(frame,strict).reason,'Below threshold');
  }
});

function read(cols,opts={}) {
  const adaptive=proportionalSpec({inks:[1,2],h:3,kerning:[-1,2],count:3,
    glyphs:{A:'111120',B:'222202',C:'121212'},...opts});
  const width=cols.length;
  const indices=Uint8Array.from({length:3*width},(_,k)=>Number(cols[k%width][Math.floor(k/width)]));
  return readProportional({indices,width,height:3},{x:0,y:0,length:width,adaptive});
}
test('D25 negative and positive kerning within one value, with overpaint and margin noise',()=>{
  const cols=['111','222','202','010','001','121','212'];
  assert.equal(read(cols).value,'ABC');
  assert.equal(read(cols,{kerning:[0,2]}).accepted,false);
  assert.equal(read(cols,{kerning:[-1,1]}).accepted,false);
  assert.equal(read(['011',...cols.slice(1)]).accepted,false);
});
test('D25 competing labels and saturated noise are suppressed',()=>{
  assert.equal(read(['111','111'],{count:1,glyphs:{X:'111110',Y:'111011'}}).reason,'Ambiguous reading');
  assert.equal(read(['111','111'],{count:1,glyphs:{X:'111110'}}).reason,'Below threshold');
});
test('D25 validate count, spacing bounds and conflicts',()=>{
  for(const opt of [{count:0},{count:41},{count:1.5},{kerning:[-5,1]},{kerning:[0,9]},
    {kerning:[2,1]},{kerning:[1]},{tile:[0,0,1,1]},{space:2},{overlap:1},{joined:true}])
    assert.throws(()=>read(['111'],opt));
  assert.throws(()=>proportionalSpec({inks:[1],h:7,count:1}));
  assert.throws(()=>proportionalSpec({inks:[1],h:7,kerning:[0,2]}));
});

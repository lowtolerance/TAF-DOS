import test from 'node:test';
import assert from 'node:assert/strict';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';
import {proportionalSpec,readProportional,splitRow} from '../src/proportional.js';
import {inferInks,bindProportional} from '../scripts/designer/proportional.mjs';
import {watch,tideScene} from '../scripts/designer/watch.mjs';
import {hudCells} from '../scripts/catalog-ui.mjs';

function panels() {
  const pixels=watch(true).subarray(-64000);
  const first={mode:'graphics',width:320,height:200,indices:pixels};
  const second={...first,indices:Buffer.from(pixels)};
  second.indices.set(pixels.subarray(176*320),152*320);
  return [first,second];
}
const box={x:34,y:157,w:86,h:14};
const settings={inks:[230,231],h:14};
const profile=scene=>validateEnhancement({version:1,scenes:[scene]});
const train=(f,sample,adaptive=settings)=>bindProportional(f,{role:'health',box,adaptive,sample}).rule;
test('D22 changing background, variable widths and segment positions',()=>{
  const [a,b]=panels();
  assert.deepEqual(inferInks(a,{...box,x:67,w:44},[b]),{inks:[230,231]});
  assert.throws(()=>inferInks(a,box,[a]));
  assert.throws(()=>inferInks(a,box,[{...a}]));
  const rule=train(b,'019/100',train(a,'081/100').adaptive);
  const widths=splitRow(a,rule).map(g=>g.mask.length/14);
  assert.ok(new Set(widths).size>1);
  assert.equal(readProportional(a,rule).value,'081/100');
  assert.equal(readProportional(b,rule).value,'019/100');
  assert.equal(readProportional(b,rule).confidence,100);
  assert.throws(()=>train(a,'111/100',rule.adaptive));
  assert.throws(()=>train(a,'81/100'));
});
test('D22 color classes distinguish identical shapes with different indices',()=>{
  const adaptive=proportionalSpec({inks:[4,5],h:2,glyphs:{A:'1122',B:'2211'},space:2});
  const f={width:6,height:2,indices:Buffer.from([4,5,7,8,5,4,4,5,2,3,5,4])};
  assert.equal(readProportional(f,{x:0,y:0,length:6,adaptive}).value,'A B');
});
test('D22 confidence drops with damage and suppresses only the affected field',()=>{
  const [a]=panels();
  const rule=train(a,'081/100');
  const scene={...tideScene,hud:[rule,tideScene.hud[1]]};
  const hp=()=>describeFrame(a,profile(scene));
  const i=a.indices.indexOf(231,157*320+35);
  assert.ok(i<157*320+46);
  a.indices[i]=230;
  const score=hp().hud[0].confidence;
  assert.ok(score>=95 && score<100);
  rule.adaptive.threshold=100;
  const hidden=hp();
  assert.deepEqual(hidden.hud.map(h=>h.role),['ammo']);
  assert.equal(hidden.diagnostics[0].reason,'Below threshold');
  assert.equal(hidden.diagnostics[0].confidence,score);
  assert.doesNotMatch(hidden.plain,/081/);
  assert.ok(!hudCells(hidden,40).bytes.includes('081'));
  a.indices[i]=231;
  assert.equal(hp().hud[0].value,'081/100');
});
test('D22 tied glyphs are rejected even above the minimum',()=>{
  const adaptive=proportionalSpec({inks:[1,2],h:10,threshold:80,
    glyphs:{A:'2'+'1'.repeat(9),B:'1'.repeat(9)+'2'}});
  const f={width:1,height:10,indices:Buffer.alloc(10,1)};
  const result=readProportional(f,{x:0,y:0,length:1,adaptive});
  assert.deepEqual(result,{accepted:false,confidence:90,reason:'Ambiguous glyph'});
});
test('D22 validate limits, malformed colors, glyphs, geometry and legacy field mixing',()=>{
  for(const bad of [{inks:[1,1]},{inks:[-1]},{inks:[]},{threshold:74},{threshold:101},
    {h:60},{space:-1},{model:'local'},{glyphs:{A:'1'.repeat(14),B:'1'.repeat(14)}},
    {glyphs:{x:'3'.repeat(14)}},{glyphs:{x:'0'.repeat(14)}}])
    assert.throws(()=>proportionalSpec({...settings,...bad}));
  for(const bad of [{y:190},{length:640},{fill:1},{prefix:'HP'}])
    assert.throws(()=>profile({...tideScene,hud:[{...tideScene.hud[0],...bad}]}));
});

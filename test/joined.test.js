import test from 'node:test';
import assert from 'node:assert/strict';
import {proportionalSpec,readProportional} from '../src/proportional.js';
import {watch,surfScene} from '../scripts/designer/watch.mjs';

function read(cols,glyphs,opts={}) {
  const h=cols[0].length,width=cols.length;
  const indices=Uint8Array.from({length:h*width},(_,k)=>Number(cols[k%width][Math.floor(k/width)]));
  const adaptive=proportionalSpec({h,inks:[1,2],joined:true,glyphs,...opts});
  return readProportional({indices,width,height:h},{x:0,y:0,length:width,adaptive});
}
test('D23 touching multicolor text requires a complete parse, including a shorter first glyph',()=>{
  const a='1122',b='2211',c='1212';
  assert.equal(read([a,b,c],{A:a,B:b+c,C:a+b}).value,'AB');
  assert.equal(read([a,b,c],{A:a,B:b+c,C:a+b,D:c}).reason,'Ambiguous reading');
  assert.equal(read([a,b,c],{A:a,B:b+c,C:a+b},{joined:false}).accepted,false);
  assert.equal(read([a,b,'1222'],{A:a,B:b+c}).accepted,false);
  assert.equal(read([a,'0000','0000',b],{A:a,B:b},{space:2}).value,'A B');
});
test('D23 shared ink tolerates sparse background but rejects dense noise and missing strokes',()=>{
  const glyphs={X:'111101111011110'};
  const cols=['11111','11110','11110'];
  assert.equal(read(cols,glyphs).value,'X');
  assert.equal(read(cols,glyphs,{threshold:100}).accepted,false);
  assert.equal(read(['01110',...cols.slice(1)],glyphs).accepted,false);
  assert.equal(read([...cols,...Array(9).fill('10000')],glyphs).accepted,false);
  assert.throws(()=>read(cols,glyphs,{joined:1}));
});
test('D23 both Surf Watch frames use only current pixels',()=>{
  const indices=watch('joined').subarray(-64000);
  for(const expected of [['081/100','11','OIL'],['019/100','08','MAP']]) {
    const results=surfScene.hud.map(r=>readProportional({indices,width:320,height:200},
      {...r,adaptive:proportionalSpec(r.adaptive)}));
    assert.deepEqual(results.map(r=>r.value),expected);
    indices.set(indices.subarray(176*320),152*320);
  }
});

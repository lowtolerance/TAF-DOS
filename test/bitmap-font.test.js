import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateEnhancement,describeFrame} from '../src/enhancement.js';
import {readBitmap,builtIn,fontSpec} from '../src/bitmap-font.js';
import {detectBitmap,bindBitmap} from '../scripts/designer/ocr.mjs';

function raster(text,scale=1) {
  const width=6*text.length*scale,height=7*scale,indices=Buffer.alloc(width*height,4);
  for(const [i,ch] of [...text].entries()) {
    const bits=builtIn[ch];
    for(let y=0;y<height;y++) for(let x=0;x<6*scale;x++)
      if(bits[Math.floor(y/scale)*6+Math.floor(x/scale)]==='1')
        indices[y*width+i*6*scale+x]=12;
  }
  return {mode:'graphics',width,height,indices};
}
function pack(f,rule) {
  return validateEnhancement({version:1,scenes:[{mode:'graphics',width:f.width,height:f.height,
    title:'Watch',description:'Test',hud:[rule],anchors:[{x:0,y:0,value:f.indices[0]},
      {x:1,y:0,value:f.indices[1]}]}]});
}
test('D21 all built-in characters are distinct and readable at each scale',()=>{
  const sample=Object.keys(builtIn).join('');
  for(const scale of [1,2,3]) {
    const font=fontSpec({ink:12,paper:4,w:6,h:7,scale});
    assert.equal(readBitmap(raster(sample,scale),{x:0,y:0,length:sample.length,font}),sample);
    const f=raster('AMMO:012',scale);
    const [rule]=detectBitmap(f);
    assert.equal(rule.role,'ammo');
    assert.equal(describeFrame(f,pack(f,rule)).hud[0].value,'012');
  }
});
test('D21 loss of ink, label change, unknown digits and width overflow hide the reading',()=>{
  const f=raster('HP:85  ',2),[rule]=detectBitmap(f),p=pack(f,rule);
  const read=f=>describeFrame(f,p)?.hud??[];
  assert.equal(read(f)[0].value,'85');
  assert.equal(read(raster('HP:09  ',2))[0].value,'09');
  for(const value of ['HP:999 ','HP:1A  ','HP:    ','HX:85  '])
    assert.deepEqual(read(raster(value,2)),[]);
  f.indices[rule.x+1]=77;
  assert.deepEqual(read(f),[]);
  assert.deepEqual(detectBitmap({...f,indices:undefined}),[]);
});
test('D21 learn a custom two by two alphabet and reuse it for unseen combinations',()=>{
  const f={mode:'graphics',width:4,height:2,indices:Buffer.from([9,2,9,9,9,2,2,9])};
  const box={x:0,y:0,w:4,h:2},role='ammo',font={ink:9,paper:2};
  const {rule}=bindBitmap(f,{box,role,font,sample:'17'});
  assert.equal(describeFrame(f,pack(f,rule)).hud[0].value,'17');
  const next={...f,indices:Buffer.from([9,9,9,2,2,9,9,2])};
  assert.equal(readBitmap(next,rule),'71');
  assert.throws(()=>bindBitmap(f,{box,role,font,sample:'11'}));
  assert.throws(()=>bindBitmap(f,{box,role,font:rule.font,sample:'12'}));
  assert.throws(()=>bindBitmap(f,{box:{...box,w:5},role,font,sample:'12'}));
  const broken={...f,indices:Buffer.from([9,2,2,2,9,2,2,2])};
  assert.equal(readBitmap(broken,rule),null);
});
test('D21 reject invalid OCR geometry, duplicate masks and unexpected metadata',()=>{
  const f=raster('HP:55'),[rule]=detectBitmap(f);
  for(const extra of [{w:17},{scale:4},{ink:4},{provider:'model'},{glyphs:{A:'1',B:'1'},w:1,h:1},
    {glyphs:{'\x1b':'1'},w:1,h:1}])
    assert.throws(()=>pack(f,{...rule,font:{...rule.font,...extra}}));
  for (const bad of [{x:29},{y:3},{length:41},{prefix:'TOO LONG'},{empty:1}])
    assert.throws(()=>pack(f,{...rule,...bad}));
});
test('D21 skip partial detections when an unrecognized glyph follows a number',()=>{
  const f=raster('HP: 901');
  assert.equal(detectBitmap(f)[0].length,3);
  f.indices[36]=77;
  assert.equal(detectBitmap(f).length,0);
});

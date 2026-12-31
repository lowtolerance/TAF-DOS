import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEnhancement,describeFrame,contrastFrame,focusFrame} from '../src/index.js';
import {validateManifest} from '../src/package.js';
import {readerPage} from '../scripts/catalog-ui.mjs';

const scene={mode:'graphics',width:3,height:2,anchors:[{x:0,y:0,value:2},{x:2,y:1,value:0}],
  title:'Station',description:'Fuel tank',focus:{x:1,y:0,w:2,h:2},
  meters:[{label:'Fuel',x:0,y:1,length:3,index:2}],colors:[{index:2,rgb:0x123456}]};
const profile=(options={})=>validateEnhancement({version:1,scenes:[{...scene,...options}]});
test('indexed focus, HUD and palette keep source intact',()=>{
  const frame={mode:'graphics',width:3,height:2,indices:Buffer.from([2,1,0,2,2,0]),
    rgba:Buffer.alloc(24,255),palette:Buffer.alloc(768)};
  const view=describeFrame(frame,profile());
  assert.match(view.plain,/Fuel 67%/);
  const crop=focusFrame(frame,view);
  assert.deepEqual([...crop.indices],[1,0,2,0]);
  const high=contrastFrame(crop,view);
  assert.deepEqual([...high.rgba.slice(8,12)],[18,52,86,255]);
  assert.equal(high.palette.readUIntBE(6,3),0x123456);
  assert.equal(high.rgba[0],255);
  assert.equal(frame.palette[6],0);
  assert.equal(frame.rgba[16],255);
  assert.equal(focusFrame(frame,null),frame);
  frame.indices[0]=0;
  assert.equal(describeFrame(frame,profile()),null);
  assert.equal(describeFrame({...frame,indices:null},profile()),null);
});
test('reject unknown instructions, bad dimensions, control bytes and unsupported actions',()=>{
  for (const bad of [{shell:'DIR'},{width:'3'},{anchors:[]},{title:'bad\x1b'},
    {focus:{x:1,y:0,w:3,h:2}},{actions:[{label:'End',key:'f12'}]},
    {colors:[{index:256,rgb:0}]},{lines:[{x:0,y:0,length:1}]},
    {meters:[{label:'Health',x:0,y:1,length:4,index:1}]}])
    assert.throws(()=>profile(bad),/enhancement/);
  const m={schema:1,id:'app.test',title:'Test',description:'Read',author:'Test',display:'serial',
    entry:'TEST.COM',storage:'scratch',version:'1.0.0'};
  assert.ok(!Object.hasOwn(validateManifest(m),'enhancement'));
  assert.throws(()=>validateManifest({...m,enhancement:profile()}),/VGA/);
});
test('CP437 reader wraps safely at 40 columns and clears on mismatch',()=>{
  const p=validateEnhancement({version:1,scenes:[{mode:'text',width:5,height:1,title:'Log',
    description:'Details',anchors:[{x:0,y:0,value:'OK'}],lines:[{x:2,y:0,length:3}]}]});
  const frame={mode:'text',width:5,height:1,bytes:Buffer.from([79,75,130,27,65])};
  const view=describeFrame(frame,p);
  assert.deepEqual(view.lines,['é A']);
  assert.doesNotMatch(view.plain,/\x1b/);
  const long={...view,lines:Array(10).fill('x'.repeat(80))};
  assert.ok(readerPage(long,40,14,100).start>0);
  assert.equal(describeFrame({...frame,width:4},p),null);
  assert.equal(describeFrame(frame,null),null);
});

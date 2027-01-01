import test from 'node:test';
import assert from 'node:assert/strict';
import {watch,blinkScene} from '../scripts/designer/watch.mjs';
import {validateEnhancement,createFrameReader,describeFrame} from '../src/enhancement.js';
import {proportionalSpec} from '../src/proportional.js';

const profile=validateEnhancement({version:1,scenes:[blinkScene]});
function panel(second=false) {
  const indices=watch('blink').subarray(-64000);
  if(second) indices.set(indices.subarray(176*320),152*320);
  return {indices,width:320,height:200,mode:'graphics'};
}
const ammo=v=>v?.hud.find(r=>r.role==='ammo');
test('D27 complementary overlays require two raw observations in the same session',()=>{
  const a=panel(),b=panel(true),original=Buffer.from(b.indices);
  const read=createFrameReader(profile),other=createFrameReader(profile);
  assert.equal(ammo(read(a,0)),undefined);
  assert.equal(ammo(describeFrame(b,profile)),undefined);
  assert.equal(ammo(other(b,100)),undefined);
  a.indices.fill(0);
  const view=read(b,100);
  assert.match(view.plain,/AMMO~ 24/);
  assert.equal(ammo(view).expires,750);
  assert.equal(view.diagnostics.find(r=>r.role==='ammo').temporal,true);
  assert.deepEqual(b.indices,original);
  assert.equal(ammo(read(b,749)).value,'24');
  assert.equal(ammo(read(b,750)),undefined);
});
test('D27 reconstructed pixels cannot extend their own lifetime',()=>{
  const read=createFrameReader(profile),b=panel(true);
  read(panel(),10);
  for(let i=1;i<6;i++) assert.equal(ammo(read(b,10+i)).value,'24');
  assert.equal(ammo(read(b,16)),undefined);
});
test('D27 visible conflict, scene loss and clock reversal discard evidence',()=>{
  const a=panel(),b=panel(true);
  for(const event of ['conflict','modal','clock']) {
    const read=createFrameReader(profile);
    read(a,100);
    const changed=panel(true);
    if(event==='modal') changed.indices[152*320]=0;
    if(event==='conflict') changed.indices[157*320+225]=230;
    assert.equal(ammo(read(changed,event==='clock'?50:110)),undefined);
    assert.equal(ammo(read(b,120)),undefined);
  }
});
test('D27 a clean current frame replaces an older estimate immediately',()=>{
  const a=panel(),b=panel(true),read=createFrameReader(profile);
  read(a,0);
  assert.ok(ammo(read(b,1)).temporal);
  for(let y=157;y<171;y++) for(let x=195;x<205;x++) b.indices[y*320+x]=a.indices[y*320+x];
  const actual=ammo(read(b,2));
  assert.equal(actual.value,'24');
  assert.equal(actual.temporal,undefined);
  assert.equal(actual.label,'AMMO');
});
test('D27 require bounded history, explicit overlay colors and a kerned binding',()=>{
  const spec=blinkScene.hud[1].adaptive;
  for(const frames of [0,1,9,2.5,'3',null]) assert.throws(()=>proportionalSpec({...spec,frames}));
  assert.throws(()=>proportionalSpec({...spec,covers:undefined}));
  assert.throws(()=>proportionalSpec({h:7,inks:[1],frames:3}));
});

import {bindProportional} from '../scripts/designer/proportional.mjs';
test('D27 designer binds complementary samples only within a matching scene',()=>{
  const a=panel(),b=panel(true);
  const {role,adaptive,x,y,length:w}=blinkScene.hud[1];
  const params={box:{x,y,w,h:adaptive.h},scene:blinkScene,role,adaptive};
  const sequence=[{frame:a,time:10},{frame:b,time:50}];
  assert.throws(()=>bindProportional(b,params));
  assert.equal(bindProportional(b,params,sequence).value,'24');
  a.indices[152*320]=0;
  assert.throws(()=>bindProportional(b,params,sequence));
});

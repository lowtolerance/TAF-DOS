import test from 'node:test';
import assert from 'node:assert/strict';
import {watch,blinkScene} from '../scripts/designer/watch.mjs';
import {builtIn} from '../src/bitmap-font.js';
import {validateEnhancement,createFrameReader} from '../src/enhancement.js';

const marker=154*320+190;
const ammo=v=>v.hud.find(r=>r.role==='ammo');
function profile(modify=()=>{}) {
  const scene=structuredClone(blinkScene);
  modify(scene.hud[1].adaptive);
  return validateEnhancement({version:1,scenes:[scene]});
}
function panel(second=false) {
  const indices=watch('change').subarray(-64000);
  if(second) indices.set(indices.subarray(176*320),152*320);
  return {indices,width:320,height:200,mode:'graphics'};
}

test('D28 a change under an opaque overlay invalidates only the affected field immediately',()=>{
  const read=createFrameReader(profile()),a=panel(),b=panel(true);
  assert.equal(ammo(read(a,0)).value,'24');
  const view=read(b,1);
  assert.equal(ammo(view),undefined);
  assert.doesNotMatch(view.plain,/AMMO|24/);
  assert.match(view.plain,/HP 9\/100/);
  assert.equal(view.diagnostics.find(d=>d.role==='ammo').reason,'Value changed');
  assert.equal(ammo(read(b,2)),undefined);
  // Reveal the 5, retaining the visible 4. A clean observation wins.
  for(let i=0;i<10;i++) for(let j=0;j<14;j++)
    b.indices[(157+j)*320+195+i]=builtIn['5'][Math.floor(j/2)*6+Math.floor(i/2)]==='1'?230:112;
  const row=ammo(read(b,3));
  assert.equal(row.value,'54');
  assert.equal(row.temporal,undefined);
});
test('D28 legacy profiles remain readable but cannot use unverified history',()=>{
  const read=createFrameReader(profile(a=>delete a.revision));
  assert.equal(ammo(read(panel(),0)).value,'24');
  assert.equal(ammo(read(panel(true),1)),undefined);
});
test('D28 torn, reserved and covered revision pairs erase the previous evidence',()=>{
  for(const pair of [[17,237],[0,255],[255,0],[205,50],[50,205]]) {
    const read=createFrameReader(profile()),f=panel(true);
    read(panel(),0);
    f.indices.set(pair,marker);
    assert.equal(ammo(read(f,1)),undefined);
    f.indices.set([17,238],marker);
    assert.equal(ammo(read(f,2)),undefined);
  }
});
test('D28 a revision cannot return to life after an intervening change',()=>{
  const read=createFrameReader(profile()),b=panel(true);
  read(panel(),0);
  read(b,1);
  b.indices.set([17,238],marker);
  assert.equal(ammo(read(b,2)),undefined);
});
test('D28 reject revision points outside the scene or inside either reading',()=>{
  for(const point of [[-1,0],[319,0],[0,200],[194,157],[200,158],[1.5,2],[3],null])
    assert.throws(()=>profile(a=>{a.revision=point;}));
  assert.throws(()=>profile(a=>{a.copy=[180,150];}));
  assert.throws(()=>profile(a=>delete a.frames));
});

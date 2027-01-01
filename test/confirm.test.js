import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {watch,confirmScene,blinkScene} from '../scripts/designer/watch.mjs';
import {createFrameReader,describeFrame,validateEnhancement} from '../src/enhancement.js';
import {proportionalSpec} from '../src/proportional.js';

const profile=scene=>validateEnhancement({version:1,scenes:[scene]});
function panel(second=false,app='joined') {
  const indices=watch(app).subarray(-64000);
  if(second) indices.set(indices.subarray(176*320),152*320);
  return {width:320,height:200,mode:'graphics',indices};
}
const max=view=>view?.hud.find(r=>r.role==='healthMax');
test('D29 unchanged D28 Surf Watch COM, two noisy readings support one clear value',()=>{
  assert.equal(createHash('sha256').update(watch('joined')).digest('hex'),
    '336f490a4ad069319ae28dab3132ac4403f8bf9d09e5c5afe89f2d4b808d85ed');
  const p=profile(confirmScene),read=createFrameReader(p),a=panel(),b=panel(true);
  for(const f of [a,b]) {
    const view=describeFrame(f,p);
    assert.equal(max(view),undefined);
    assert.equal(view.diagnostics[0].confidence,98);
  }
  assert.equal(max(read(a,0)),undefined);
  const result=max(read(b,10));
  assert.equal(result.value,'100');
  assert.equal(result.confidence,100);
  assert.equal(result.temporal,true);
  assert.equal(max(read(b,750)),undefined);
  assert.equal(max(createFrameReader(p)(b,15)),undefined);
});
test('D29 hidden change and fully hidden digits cannot borrow a value',()=>{
  const scene=structuredClone(blinkScene);
  const spec=scene.hud[1].adaptive;
  delete spec.revision;
  spec.confirm=true;
  const read=createFrameReader(profile(scene));
  const ammo=f=>f.hud.find(r=>r.role==='ammo');
  assert.equal(ammo(read(panel(false,'change'),0)).value,'24');
  assert.equal(ammo(read(panel(true,'change'),1)),undefined);
  assert.equal(ammo(read(panel(false,'blink'),2)),undefined);
  assert.equal(ammo(read(panel(true,'blink'),3)),undefined);
});

function reader(glyphs={A:'111101111',B:'222202222'}) {
  const adaptive={h:3,inks:[1,2],covers:[9],frames:3,confirm:true,threshold:100,
    count:1,kerning:[0,0],glyphs};
  const read=createFrameReader(profile({...confirmScene,hud:[{role:'inventory',x:0,y:0,length:3,adaptive}]}));
  return (s,time)=>{
    const f=panel();
    for(let k=0;k<9;k++) f.indices[Math.floor(k/3)+320*(k%3)]=Number(s[k]);
    return read(f,time).hud[0];
  };
}
test('D29 partial covers combine only when each frame independently identifies the same letter',()=>{
  const read=reader();
  assert.equal(read('911101111',0),undefined);
  assert.equal(read('111101119',1).value,'A');
  assert.equal(read('922202222',2),undefined);
  assert.equal(read('222202229',3).value,'B');
  assert.equal(read('111101111',4).temporal,undefined);
  assert.equal(read('999999999',5),undefined);
  assert.equal(read('911101111',6),undefined);
});
test('D29 history cannot resolve a current ambiguity, including a weaker obscured alternative',()=>{
  const read=reader({X:'111111111',Y:'100100111'});
  assert.equal(read('111111111',0).value,'X');
  assert.equal(read('199199111',1),undefined);
});
test('D29 reject ambiguous method configuration',()=>{
  const spec=confirmScene.hud[0].adaptive;
  for(const options of [{confirm:1},{frames:undefined},{frames:9},{revision:[1,1],covers:[9]}])
    assert.throws(()=>proportionalSpec({...spec,...options}));
});

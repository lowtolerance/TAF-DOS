import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEnhancement,describeFrame,hudRows} from '../src/index.js';
import {recognize} from '../scripts/designer/recognize.mjs';
import {hudCells,guestView} from '../scripts/catalog-ui.mjs';

function text(line) {
  return {mode:'text',width:60,height:2,bytes:Buffer.from('PATROL'.padEnd(60)+line.padEnd(60),'latin1')};
}
function profile(frame,hud) {
  const {mode,width,height}=frame;
  const anchors=mode==='text'?[{x:0,y:0,value:'PATROL'}]:[{x:0,y:0,value:0},{x:1,y:0,value:0}];
  return validateEnhancement({version:1,scenes:[{title:'Test',description:'Live readings',mode,width,height,anchors,hud}]});
}
test('D20 current frame only, no stale readings on invalid or changed labels',()=>{
  const f=text('HP: 85/100   Ammo: 16  ARMOUR: 12%');
  const p=profile(f,recognize(f));
  const read=s=>describeFrame(text(s),p).hud;
  assert.deepEqual(describeFrame(f,p).hud.map(a=>a.value),['85/100','16','12%']);
  assert.deepEqual(read('HP: 0/100').map(a=>a.ratio),[0]);
  assert.deepEqual(read('HP: 34/0'),[]);
  assert.deepEqual(read('XX: 85/100'),[]);
  f.bytes[0]=0;
  assert.equal(describeFrame(f,p),null);
});
test('D20 release original profiles unchanged, block unknown fields and invalid regions',()=>{
  const f=text('HP: 1'),[rule]=recognize(f);
  assert.equal(Object.hasOwn(profile(f,undefined).scenes[0],'hud'),false);
  for(const extra of [{role:'send'},{provider:'local'},{x:59,length:2},{prefix:'\x1b'},{length:-1}])
    assert.throws(()=>profile(f,[{...rule,...extra}]),/HUD/);
  assert.throws(()=>profile(f,Array(9).fill(rule)),/HUD/);
});
test('D20 distinguish a bordered meter from broken shapes, suppress invalid planes',()=>{
  const f={mode:'graphics',width:32,height:8,indices:Buffer.alloc(256)};
  for(let y=2;y<6;y++){f.indices.fill(2,32*y+2,32*y+12);f.indices.fill(3,32*y+12,32*y+22);}
  const rules=recognize(f);
  assert.equal(rules.length,1);
  const p=profile(f,rules);
  const view=()=>describeFrame(f,p);
  assert.equal(view().hud[0].value,'50%');
  assert.equal(view().hud[0].role,'meter');
  const offset=rules[0].y*32+2;
  f.indices.fill(2,offset,offset+20);
  assert.equal(view().hud[0].value,'100%');
  f.indices.fill(3,offset,offset+20);
  assert.equal(view().hud[0].value,'0%');
  f.indices[offset+1]=2;
  assert.deepEqual(view().hud,[]);
  assert.deepEqual(recognize(f),[]);
  assert.equal(hudCells(view(),40),null);
});
test('D20 native rows wrap, bound long values and preserve original DOS cells',()=>{
  const f=text('HP: 20/100   Ammo: 12  Fuel: 20%');
  Object.assign(f,{cursor:{visible:false,col:0,row:0},flags:Buffer.alloc(120),fg:new Uint32Array(120),bg:new Uint32Array(120)});
  const view=describeFrame(f,profile(f,recognize(f)));
  const before=Buffer.from(f.bytes);
  assert.equal(hudRows(view,80).length,1);
  assert.equal(hudRows(view,40).length,2);
  assert.equal(hudRows(view,15).length,0);
  assert.ok(hudCells(view,40).bytes.includes(219));
  assert.equal(guestView(f,40,14,{},view).data.length,1120);
  assert.deepEqual(f.bytes,before);
  const long=text('Inventory: Compass, rope, field notes, radio, first aid kit');
  const line=hudRows(describeFrame(long,profile(long,recognize(long))),40)[0];
  assert.match(line.at(-1).text,/\.\.\.$/);
});

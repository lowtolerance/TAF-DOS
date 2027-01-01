import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticProfile} from '../scripts/designer/automatic.mjs';
import {inferMeaning} from '../scripts/designer/semantics.mjs';
import {builtIn} from '../src/bitmap-font.js';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';

function frame(label,digit) {
  const width=160,indices=Buffer.alloc(width*48,5);
  for(const [i,c] of [...label].entries()) {
    for(let j=0;j<42;j++) if(builtIn[c][j]==='1')
      indices[(10+Math.floor(j/6))*width+90-label.length*6+i*6+j%6]=13;
  }
  for(let j=0;j<11;j++) for(let k=0;k<7;k++)
    if(!k || k===6 || !j || j===10 || (digit===8 && j===5))
      indices[(8+j)*width+96+k]=12;
  return {mode:'graphics',width,height:48,indices};
}
test('D34 learn custom numbers beside a different caption font and recheck captions live',()=>{
  for(const [label,meaning,name] of [['HP','health','HP'],['LIVES','lives','LIVES'],
    ['AMMO','ammo','AMMO'],['TIME','timer','TIME'],['POINTS','score','SCORE'],['TRIES','tries','TRIES']]) {
    const a=frame(label,0),b=frame(label,8);
    const {profile}=automaticProfile([a,b]);
    const rule=profile.scenes[0].hud.find(r=>r.role==='counter');
    assert.equal(rule.meaning,meaning,label);
    assert.equal(describeFrame(b,profile).hud.find(r=>r.role===meaning).label,name);
    assert.ok(!describeFrame(frame('',8),profile)?.hud?.some(h=>h.role===meaning));
    rule.caption.x=100;
    assert.throws(()=>validateEnhancement(profile),/HUD/);
  }
});
test('D34 never infer a role from a conflicting label or a short unlabelled series',()=>{
  for(const pair of [['HP','TIME'],['',''],['AMMO','']]){
    const {profile}=automaticProfile([frame(pair[0],0),frame(pair[1],8)]);
    assert.equal(profile.scenes[0].hud.find(r=>r.role==='counter').meaning,undefined);
  }
});
test('D34 separate timed countdowns, burst scoring and ambiguous values',()=>{
  const rule={x:0,y:0,length:6,font:{w:6,h:7,scale:1,ink:1,paper:0}};
  function label(values,times) {
    const frames=values.map(v=>{const indices=new Uint8Array(36*7);
      for(const [i,ch] of [...String(v).padStart(6,'0')].entries())
        for(const [k,bit] of [...builtIn[ch]].entries()) indices[Math.floor(k/6)*36+i*6+k%6]=Number(bit);
      return {mode:'graphics',width:36,height:7,indices};
    });
    return inferMeaning(frames,rule,new WeakMap(frames.map((f,i)=>[f,times[i]]))).meaning;
  }
  const burst=[0,4000,4100,4200,4300,4400],seconds=[0,1000,2000,3000,4000,5000];
  assert.equal(label([0,1,2,3,4,5],burst),'score');
  assert.equal(label([0,1,2,3,4,5],seconds),'timer');
  assert.equal(label([6,5,4,3,2,1],seconds),'timer');
  assert.equal(label([0,1,2,3,4,5],[]),undefined);
  assert.equal(label([0,1,0,1,2,3],burst),undefined);
});
test('D34 text labels keep lives, ammunition and time distinct',()=>{
  const f={mode:'text',width:60,height:1,bytes:Buffer.from('ROOM  LIVES: 3  AMMO: 25  TIME: 80'.padEnd(60))};
  const {profile}=automaticProfile([f]);
  assert.deepEqual(describeFrame(f,profile).hud.map(h=>h.label),['LIVES','AMMO','TIME']);
});

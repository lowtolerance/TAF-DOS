import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticProfile,observer} from '../scripts/designer/automatic.mjs';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';

// Two unfamiliar sizes and palette choices. No external fonts or game data.
function panel(value,w=7,h=11,ink=12) {
  const indices=Buffer.alloc(128*48,5);
  indices[1]=8;
  for(const [i,c] of [...value].entries()) {
    for(let j=0;j<h;j++) for(let k=0;k<w;k++) {
      const mid=Math.floor(h/2);
      const side=k===0 || k===w-1;
      if(side || !j || j===h-1 || (c==='8' && j===mid))
        indices[(j+8)*128+20+i*(w+2)+k]=ink;
    }
  }
  return {mode:'graphics',width:128,height:48,indices};
}
for(const args of [[7,11,12],[9,14,3]]) test('D33 learn new masks, read novel combinations and decline occlusion '+args,()=>{
  const f=s=>panel(s,...args);
  const frames=[],study=observer(frames);
  study.start(f('000'),0,true);
  for(let i=0;i<24;i++){
    const moving=f('000');
    moving.indices[128*40+i]=8;
    study.observe(moving,i*1000);
  }
  study.observe(f('008'),25000);
  study.stop();
  assert.equal(frames.length,2);
  const {profile}=automaticProfile(frames);
  const rule=profile.scenes[0].hud.find(r=>r.role==='counter');
  assert.deepEqual(Object.keys(rule.font.glyphs),['0','8']);
  const read=frame=>describeFrame(frame,profile)?.hud?.find(h=>h.role==='counter')?.value;
  assert.equal(read(f('880')),'880');
  assert.equal(read(f('088')),'088');
  assert.equal(read(f('0008')),undefined);
  const bad=f('088');
  bad.indices[128*8+20]=77;
  assert.equal(read(bad),undefined);
  assert.equal(read({...f('800'),palette:Buffer.alloc(768)}),undefined);
  assert.equal(read(f('800')),'800');
  rule.font.scale=2;
  assert.throws(()=>validateEnhancement(profile),/HUD/);
});
test('D33 refuse empty number study and static decoration',()=>{
  const samples=[],o=observer(samples);
  assert.throws(()=>o.start({...panel('000'),indices:Buffer.alloc(128*48)},0,true),/No isolated/);
  assert.equal(o.active,false);
  const {profile}=automaticProfile([panel('000'),panel('000')]);
  assert.ok(!profile.scenes[0].hud?.some(r=>r.role==='counter'));
});

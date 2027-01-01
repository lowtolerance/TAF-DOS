import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {automaticProfile,observer,programPackage} from '../scripts/designer/automatic.mjs';
import {describeFrame} from '../src/enhancement.js';
import {unpackDosPackage,profilePackage} from '../src/package.js';
import {watch} from '../scripts/designer/watch.mjs';

function text(n) {
  return {mode:'text',width:40,height:3,bytes:Buffer.from(['FLIGHT DECK','SCORE  '+n,'[1] Launch']
    .map(r=>r.padEnd(40)).join(''))};
}
function panel(second=false) {
  const indices=Buffer.from(watch(true).subarray(-64000));
  if(second) indices.set(indices.subarray(176*320),152*320);
  indices.fill(0,176*320);
  return {mode:'graphics',width:320,height:200,indices};
}
test('D30 observe stable screens, skip transient duplicates, cancel and cap collection',()=>{
  const frames=[],study=observer(frames);
  study.start(text(1),0);
  study.observe(text(1),100);
  study.observe(text(2),120);
  study.observe(text(3),140);
  study.observe(text(4),400);
  study.stop();
  assert.deepEqual(frames,[text(1),text(3),text(4)]);
  study.start(text(4),500);
  study.observe(text(5),510);
  study.cancel();
  study.stop();
  assert.equal(frames.length,3);
  study.start(text(6),600);
  for(let n=7;n<35;n++) study.observe(text(n),n*250);
  assert.equal(frames.length,16);
});
test('D30 inferred text roles read an unseen value, including a wider counter',()=>{
  const result=automaticProfile([text(2),text(13)]);
  assert.deepEqual(result.matches,[0,0]);
  assert.deepEqual(result.reports[0].fields.sort(),['menu','score']);
  assert.match(describeFrame(text(345),result.profile).plain,/SCORE 345/);
  assert.equal(automaticProfile([text(2)]).reports[0].samples,1);
});
test('D30 multicolor labels, palette and field geometry come from pixels alone',()=>{
  const a=panel(),b=panel(true);
  const {profile}=automaticProfile([a,b]);
  assert.deepEqual(profile.scenes[0].hud.map(r=>r.role).sort(),['ammo','health','inventory']);
  assert.match(describeFrame(b,profile).plain,/HP 019\/100/);
  for(let y=157;y<171;y++) b.indices.fill(0,320*y+2,320*y+32);
  assert.ok(!automaticProfile([a,b]).profile.scenes[0].hud.some(r=>r.role==='health'));
});
test('D30 refuse empty, blank and indistinguishable samples',()=>{
  assert.throws(()=>automaticProfile([]));
  assert.throws(()=>automaticProfile([{...panel(),indices:Buffer.alloc(64000)}]));
  assert.throws(()=>automaticProfile([{mode:'text',width:4,height:1,bytes:Buffer.from('1234')}]));
});
test('D30 standalone import excludes siblings and preserves executable on profile export',()=>{
  const root=mkdtempSync(join(tmpdir(),'d30-'));
  try {
    const file=join(root,'PILOT.EXE'),data=Buffer.from('MZ fixture');
    writeFileSync(file,data);
    writeFileSync(join(root,'PRIVATE.DAT'),'excluded');
    const bytes=programPackage(file);
    const pkg=unpackDosPackage(profilePackage(bytes,automaticProfile([text(1)]).profile,'1.0.1'));
    assert.deepEqual(pkg.entries,[{path:'PILOT.EXE',data}]);
    assert.equal(pkg.manifest.storage,'scratch');
    assert.deepEqual(pkg.manifest.grants,[]);
    assert.throws(()=>programPackage(join(root,'PRIVATE.DAT')));
  } finally {rmSync(root,{force:true,recursive:true});}
});

test('D31 reject failed launches with or without a returned prompt',()=>{
  for(const message of ['Error: no mouse detected!', 'Error: failed to load level data']) {
    const f=text(0);
    f.bytes.fill(32);
    f.bytes.write(message);
    if(message.includes('load')) f.bytes.write('C:\\>',40);
    assert.throws(()=>automaticProfile([text(0),f]),/launch failed/);
  }
  assert.ok(automaticProfile([text(0)]).profile);
});

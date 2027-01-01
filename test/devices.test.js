import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {devicePackage,unpackDosPackage} from '../src/package.js';
import {automaticProfile,programPackage} from '../scripts/designer/automatic.mjs';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';

function panel(...active) {
  const indices=Buffer.alloc(80*40);
  indices[90]=3;
  for(let i=0;i<4;i++) for(let j=0;j<5;j++) {
    const k=(4+8*i+j)*80+10;
    indices.fill(active.includes(i)?15:7,k,k+6);
  }
  return {mode:'graphics',width:80,height:40,indices};
}
test('D32 learn ordered highlights and suppress unknown, hidden or conflicting selections',()=>{
  const {profile}=automaticProfile([panel(),...[2,0,3,1].map(i=>panel(i))]);
  const read=f=>describeFrame(f,profile)?.hud?.find(h=>h.role==='slot')?.value;
  assert.equal(read(panel(1)),'2');
  assert.equal(read(panel(3)),'4');
  assert.equal(read(panel()),undefined);
  assert.equal(read(panel(0,2)),undefined);
  const covered=panel(1);
  covered.indices[12*80+11]=255;
  assert.equal(read(covered),undefined);
  assert.equal(read(panel(0)),'1');
  assert.equal(describeFrame({...covered,indices:Buffer.alloc(3200)},profile),null);
  const rule=profile.scenes[0].hud.find(h=>h.role==='slot');
  for(const change of [{step:1},{step:500},{h:-1},{tiles:[]},{tiles:Array(4).fill(['ab','xx'])}]) {
    const copy=structuredClone(profile);
    copy.scenes[0].hud=[{...rule,slots:{...rule.slots,...change}}];
    assert.throws(()=>validateEnhancement(copy),/HUD/);
  }
});
function fixture(run) {
  const dir=mkdtempSync(join(tmpdir(),'taf-pad-'));
  try {
    const path=join(dir,'PLAY.COM');
    writeFileSync(path,Buffer.of(0xc3));
    const bytes=programPackage(path);
    return run(dir,bytes,unpackDosPackage(devicePackage(bytes,{joystick:true})));
  } finally {rmSync(dir,{recursive:true,force:true});}
}
test('D32 device wrapper preserves payload and isolation, refuses unknown mouse driver',()=>fixture((dir,bytes,app)=>{
  assert.equal(app.manifest.entry,'DEVICES.BAT');
  assert.deepEqual(app.manifest.grants,[]);
  assert.equal(app.manifest.storage,'scratch');
  assert.deepEqual(app.entries.find(e=>e.path==='PLAY.COM').data,Buffer.of(0xc3));
  assert.equal(unpackDosPackage(bytes).manifest.entry,'PLAY.COM');
  assert.throws(()=>devicePackage(bytes,{mouse:Buffer.of(1)}),/CTMOUSE/);
}));
test('D32 joystick BIOS bridge rebuilds byte-for-byte',{
  skip:process.platform!=='linux'||spawnSync('as',['--version']).status!==0?'requires Linux GNU binutils':false
},()=>fixture((dir,bytes,app)=>{
  const obj=join(dir,'joy.o'),out=join(dir,'joy.com');
  execFileSync('as',['--32','guest/joybios.S','-o',obj]);
  execFileSync('ld',['-m','elf_i386','-Ttext','0x100','--oformat','binary','-e','start',obj,'-o',out]);
  assert.deepEqual(readFileSync(out),app.entries.find(e=>e.path==='JOYBIOS.COM').data);
}));

import {verifyGameTiers} from './game-tiers.mjs';
import {observer,automaticProfile,programPackage} from './designer/automatic.mjs';
import {devicePackage,profilePackage,unpackDosPackage} from '../src/package.js';
import {hudCells} from './catalog-ui.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createDosCatalog} from '../src/catalog.js';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {describeFrame} from '../src/enhancement.js';

const dir=process.argv[2],samples=[];
assert.ok(dir,'Supply a private directory of FreeDOS game files');
function verify(f,profile,x,value) {
  const view=describeFrame(f,profile);
  const index=profile.scenes[0].hud.findIndex(r=>r.role==='counter' && r.x===x);
  assert.ok(index>=0);
  const label=x===262?'SCORE':'NUMBER';
  assert.equal(view.hud.find(h=>h.label===label)?.value,value);
  samples.push([f,hudCells(view,80),new RegExp(label+' +'+value+'\\b')]);
}
async function play(name,hash,run) {
  const file=join(dir,name);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash);
  const root=mkdtempSync(join(tmpdir(),'taf-numbers-'));
  let guest;
  try {
    const bytes=devicePackage(programPackage(file),{mouse:readFileSync(join(dir,'CTMOUSE.EXE'))});
    const c=createDosCatalog({root}),a=c.install(bytes,c.plan(bytes).reviewId);
    const frames=[],study=observer(frames);
    let latest;
    guest=c.launch(a.manifest.id,{expected:a.sha256,warmBoot:true,fps:30,onFrame:f=>{
      latest=f;
      study.observe(f);
    }});
    async function until(fn) {
      const end=Date.now()+90000;
      while(Date.now()<end) {
        if(latest?.indices && fn(latest)) return latest;
        await wait(20);
      }
      throw Error(name+' timed out waiting for '+fn);
    }
    const learn=()=>{
      study.stop();
      const {profile}=automaticProfile(frames);
      console.log(name,frames.length,'captures',profile.scenes.map(s=>s.hud?.map(r=>[r.x,r.role,Object.keys(r.font?.glyphs??{}).join('')])));
      return unpackDosPackage(profilePackage(bytes,profile,'1.0.1')).manifest.enhancement;
    };
    await run({guest,until,learn,study});
  } finally {
    guest?.kill();
    await guest?.done;
    rmSync(root,{recursive:true,force:true});
  }
}

// Coordinates and known game events are test oracles only. The designer
// gets raw frames, with no labels, font data or field positions.
await play('SMILEY.EXE','24c7dc63e4d09e83a3169ab74a95b4734ad13017ccd02f59177cb1f7ba3fa248',
  async({guest,until,learn,study})=>{
    const start=await until(f=>f.indices[3*320+263]===8 && f.indices[0]===253 && f.palette[8*3]>55);
    study.start(start,performance.now(),true);
    guest.pointer({left:true});await wait(150);guest.pointer({});
    // Sample settled scores after successive wall rebounds. Locate the
    // moving yellow sprite independently of the displayed score.

    const pos=f=>{
      let x=0,y=0,n=0;
      for(let j=32;j<184;j++) for(let i=12;i<304;i++) if(f.indices[j*320+i]===14) {
        x+=i;y+=j;n++;
      }
      if(n<150) return {};
      return {x:x/n,y:y/n};
    };
    await until(f=>{const last=pos(f);return last.y<54 || last.y>161;});
    const first=await until(f=>{const p=pos(f);return p.y>77 && p.y<139 && p.x>210;});
    await until(f=>pos(f).x>279);
    const second=await until(f=>pos(f).x<255);
    const profile=learn();
    verify(start,profile,262,'000000');
    verify(first,profile,262,'000006');
    verify(second,profile,262,'000012');
    await until(f=>pos(f).x<174);
    const third=await until(f=>pos(f).x<143);
    verify(third,profile,262,'000018');
    console.log('Smiley 0, 6, 12 and held-out 18');
    const lives=f=>describeFrame(f,profile)?.hud?.find(h=>h.role==='lives')?.value;
    assert.equal(lives(start),'3');
    guest.pointer({dy:90});
    const lost=await until(f=>f.indices[8*320+39]===253 && f.indices[8*320+24]!==253 && lives(f)==='2');
    for(const [f,n] of [[start,3],[lost,2]])
      samples.push([f,hudCells(describeFrame(f,profile),80),new RegExp('LIVES +'+n)]);
    console.log('Smiley lives 3 to 2 after a miss');
  });

await play('SAYSWHO.EXE','1e71a9a36bb0caebd0feb2f98281a0a42dd65fa132ecbcb321c7cafe1a70b711',
  async({guest,until,learn,study})=>{
    const start=await until(f=>f.indices[0]===250 && f.palette[15*3]>160 && f.indices[3*320+82]===15 && f.indices[3*320+304]===15);
    study.start(start,performance.now(),true);
    guest.key('enter');
    const one=await until(f=>f.indices[0]===250 && f.indices[2*320+83]===15 && f.indices[3*320+81]===250);
    const profile=learn();
    verify(start,profile,81,'0');
    verify(one,profile,81,'1');
    console.log('SaysWho sequence 0 to 1');
  });
assert.equal(samples.length,8);
verifyGameTiers(samples);

// Separate synthetic qualification for captions that the games above lack.
const {builtIn}=await import('../src/bitmap-font.js');
const captionSamples=[];
for(const [caption,expected] of [['HP','HP'],['AMMO','AMMO'],['LIVES','LIVES'],['TIME','TIME']]) {
  function panel(digit) {
    const width=160,height=48,indices=Buffer.alloc(width*height);
    for(const [i,ch] of [...caption].entries()) for(let j=0;j<42;j++)
      if(builtIn[ch][j]==='1')
        indices[(10+Math.floor(j/6))*width+90-caption.length*6+i*6+j%6]=1;
    for(let y=0;y<11;y++) for(let x=0;x<7;x++)
      if(!x || x===6 || !y || y===10 || (digit===8 && y===5)) indices[(8+y)*width+96+x]=2;
    const palette=Buffer.alloc(768),rgba=Buffer.alloc(width*height*4);
    palette.set([255,255,255,255,220,0],3);
    indices.forEach((v,i)=>{rgba.set(palette.subarray(3*v,3*v+3),4*i);rgba[4*i+3]=255;});
    return {mode:'graphics',width,height,indices,rgba,palette};
  }
  const a=panel(0),b=panel(8),{profile}=automaticProfile([a,b]);
  for(const [f,value] of [[a,0],[b,8]])
    captionSamples.push([f,hudCells(describeFrame(f,profile),80),new RegExp(expected+' +'+value+'\\b')]);
}
console.log('Synthetic HP, AMMO, LIVES and TIME captions');
verifyGameTiers(captionSamples);

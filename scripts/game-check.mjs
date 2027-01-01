import {automaticProfile,programPackage} from './designer/automatic.mjs';
import {packDosPackage,profilePackage} from '../src/package.js';
import {readerCells,hudCells} from './catalog-ui.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps,nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {createDosCatalog} from '../src/catalog.js';
import {paintDosCells} from '../src/dos-render.mjs';
import {verifyKitty} from './verify-kitty.mjs';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const dir=process.argv[2];
assert.ok(dir,'Pass the directory containing the FreeDOS game files');
const hashes={
  'ROW4T.COM':'e6e24e5635c9e509a122c9b4494ed4a4275a21d32d90654c5bdbdf452cc037ed',
  'ZMIY.EXE':'376c2d9cfed3da97e6c5e3ef7044d645b95a4210f4f41fbd7dd68d2a7b549019',
  'DOSDEF.COM':'f57bb629adea70d6be5433f2d01b644e66cb4e26c88894f92e10ca80a28daa9d',
  'SUDOKU86.EXE':'13717fcd2d1b955db412ecf807ad345ec5ea5df685c2c722644c5a20489a5b50'
};
const samples=[];
async function exercise(catalog,app,name,replay) {
  let latest,failure;
  const guest=catalog.launch(app.manifest.id,{expected:app.sha256,warmBoot:true,
    onFrame:(f,view)=>{latest={f,view};if(f.bytes && Buffer.from(f.bytes).includes('no mouse detected')) failure=latest;}});
  async function until(predicate) {
    const end=Date.now()+15000;
    while(Date.now()<end) {
      if(latest && predicate(latest.f)) return latest;
      await wait(25);
    }
    throw Error(name+' did not reach '+predicate);
  }
  const has=s=>f=>f.mode==='text' && Buffer.from(f.bytes).includes(s);
  try {
    if(name==='ROW4T.COM') {
      const menu=await until(has('2 players'));
      guest.key('2');
      const board=await until(has('X: 0'));
      if(!replay) return [menu.f,board.f];
      assert.ok(menu.view.plain.includes('2 players'));
      assert.ok(board.view.plain.includes('New start'));
      guest.key('1');
      const pieces=f=>Buffer.from(f.bytes).toString('latin1').slice(4*80,17*80);
      const first=await until(f=>pieces(f).includes('X'));
      guest.key('2');
      const second=await until(f=>pieces(f).includes('X') && pieces(f).includes('O'));
      for(const {f,view} of [first,second]) {
        assert.ok(view.plain.includes('New start'));
        samples.push([f,readerCells(view,80,25),/New start/]);
      }
    } else if(name==='ZMIY.EXE') {
      const start=await until(has('SPEED: 1'));
      if(!replay) return [start.f];
      guest.key('down');
      const moved=await until(f=>has('SPEED: 1')(f) &&
        ['fg','bg','bytes'].some(k=>f[k].some((v,i)=>v!==start.f[k][i])));
      for(const {f,view} of [start,moved]) {
        const score=/SCORE:\s*(\d+)/.exec(Buffer.from(f.bytes).toString('latin1'))[1];
        assert.equal(view.hud.find(h=>h.role==='score').value,score);
        samples.push([f,hudCells(view,80),new RegExp('SCORE +'+score+'\\b')]);
      }
    } else if(name==='DOSDEF.COM') {
      await until(f=>f.mode==='graphics');
      await wait(3000);
      assert.throws(()=>automaticProfile([latest.f]),/blank/);
      console.log(name,'blocked at blank graphics frame');
    } else {
      await until(()=>failure);
      const {f}=failure;
      assert.throws(()=>automaticProfile([f]),/launch failed/);
      console.log(name,'dependency error correctly rejected');
    }
  } finally {guest.kill();await guest.done;}
}

const root=mkdtempSync(join(tmpdir(),'taf-games-'));
try {
  const catalog=createDosCatalog({root});
  const install=b=>catalog.install(b,catalog.plan(b).reviewId);
  for(const [name,hash] of Object.entries(hashes)) {
    const path=join(dir,name);
    assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash,name);
    let bytes;
    if(name==='SUDOKU86.EXE') {
      const data={
        'SUDOKU86.DAT':'baf297892ad6c479469fd16075b7258991d81a3e8b403d77aea2876743c19c7b',
        'SUDOKU86.LEV':'6dadaa621af1b56c0e23a91efcac506593ea70e9349eb250f276edecefea69e9'
      };
      for(const [file,digest] of Object.entries(data))
        assert.equal(createHash('sha256').update(readFileSync(join(dir,file))).digest('hex'),digest,file);
      bytes=packDosPackage({directory:dir,files:[name,...Object.keys(data)],manifest:{
        schema:1,id:'local.sudoku',entry:name,title:'Sudoku',author:'Local import',
        description:'Sudoku',version:'1.0.0',display:'vga',storage:'scratch'}});
    } else bytes=programPackage(path);
    const frames=await exercise(catalog,install(bytes),name,false);
    if(!frames) continue;
    const {profile}=automaticProfile(frames);
    await exercise(catalog,install(profilePackage(bytes,profile,'1.0.1')),name,true);
    console.log(name,profile.scenes.length,'scenes replayed');
  }
} finally {rmSync(root,{recursive:true,force:true});}

assert.equal(samples.length,4);
for(const [name,caps] of [
  ['ANSI16',makeCaps('ansi')],['ANSI256',makeCaps('modern',{color:256})],
  ['Truecolor',makeCaps('modern')],
  ['Kitty',makeCaps('modern',{kittyGraphics:true,cellWidth:8,cellHeight:16})]
]) {
  const wire=new MemoryTransport({caps,cols:100,rows:52});
  const session=new TerminalSession(wire);
  const display=adaptiveDisplay(session,{request:'auto'});
  wire.take();
  function paint(frame) {
    session.screen.invalidate();
    paintDosCells(session.screen,frame,caps,nearest16);
    session.flush();
    const text=caps.decode(Buffer.concat(wire.take()));
    if(name==='ANSI16') {
      assert.equal(caps.encoding,'cp437');
      assert.doesNotMatch(text,/(?:38|48);[25];/);
    } else assert.match(text,name==='ANSI256'?/(?:38|48);5;/:/(?:38|48);2;/);
    return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g,'').replace(/\s+/g,' ');
  }
  try {
    for(const [f,panel,expected] of samples) {
      if(caps.kittyGraphics && f.font) verifyKitty(wire,display,f);
      else assert.match(paint(f),/New start|SCORE/);
      assert.match(paint(panel),expected);
    }
    console.log(name,samples.length,'frames and panels verified');
  } finally {display.release();session.close();}
}

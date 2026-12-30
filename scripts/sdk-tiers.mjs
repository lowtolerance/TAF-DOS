// Optional host integration test. Requires the host's TAF package.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps,nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {createDosApi,createDosNetwork,startTafDos} from '../src/index.js';
import {paintDosCells} from '../src/dos-render.mjs';
import {videoProbe} from '../test/video.js';
import {sdkDemo} from '../examples/sdk/demo.js';
import {verifyKitty} from './verify-kitty.mjs';

function present(frame,name,caps) {
  const wire=new MemoryTransport({caps,cols:100,rows:29});
  const session=new TerminalSession(wire);
  const display=adaptiveDisplay(session,{request:'auto'});
  wire.take();
  try {
    const pixels=caps.kittyGraphics ? verifyKitty(wire,display,frame) : 0;
    if (name==='Kitty') assert.ok(pixels);
    session.screen.invalidate();
    paintDosCells(session.screen,frame,caps,nearest16);
    session.flush();
    const bytes=Buffer.concat(wire.take()), encoded=caps.decode(bytes);
    const text=encoded.replace(/\x1b\[[0-9;]*m/g,'').replace(/\x1b\[[0-9;?]*[A-Za-z]/g,' ').replace(/\s+/g,' ');
    for (const part of ['╔══','CALLER REPORT','API 1.0','42 3 André','1800','net=8 node=3 ipx=1','driver=sys display=vga'])
      assert.ok(text.includes(part),'Missing '+part);
    assert.doesNotMatch(encoded,/\x1b_G/);
    if (name==='ANSI16') {
      assert.equal(caps.encoding,'cp437');
      assert.ok(bytes.includes(0x82));
      assert.doesNotMatch(encoded,/(?:38|48);[25];/);
    } else if (name==='ANSI256') assert.match(encoded,/(?:38|48);5;/);
    else assert.match(encoded,/(?:38|48);2;/);
    console.log(name,bytes.length,'text bytes',pixels,'Kitty pixels verified');
  } finally {display.release();session.close();}
}

const directory=mkdtempSync(join(tmpdir(),'taf-sdk-tiers-'));
const room=createDosNetwork({network:8});
try {
  // The normal BIOS font travels as CP437. Load a real custom glyph with
  // VIDEO.COM so the same report can also exercise pixel presentation.
  writeFileSync(join(directory,'VIDEO.COM'),videoProbe);
  writeFileSync(join(directory,'TAF.COM'),sdkDemo);
  writeFileSync(join(directory,'SHOW.BAT'),'@echo off\r\nVIDEO.COM\r\nTAF.COM\r\nPAUSE\r\n');
  const doorApi=createDosApi({grants:['identity','time','network','session'],handler:({op})=>{
    if (op==='identity') return {status:0,data:Buffer.from('42 3 Andr\x82','latin1')};
    if (op==='time') return {status:0,data:Buffer.from('1800')};
    return {status:2};
  }});
  let output,stage=0;
  const guest=startTafDos({directory,command:'SHOW.BAT',display:'vga',doorApi,apiDriver:'sys',
    network:room.port({node:3,ipx:true}),onFrame:frame=>{
      if (stage===0 && frame.bytes?.[0]===88 && frame.bytes[1]===27) {
        stage++; guest.key('A');
      } else if (stage===1 && frame.indices?.[0]===4 && frame.indices.at(-1)===1) {
        stage++; guest.key('up');
      } else if (stage===2 && frame.font?.a[88*32]===165) {
        stage++; guest.key('enter');
      } else if (stage===3 && !output && frame.bytes && Buffer.from(frame.bytes).includes('driver=sys') && new Set(frame.fg).size>=4) {
        output=frame;
        guest.key('enter');
      }
    }});
  const timeout=setTimeout(()=>guest.kill(),30000);
  try {assert.equal(await guest.done,null);} finally {clearTimeout(timeout);}
  assert.deepEqual([output.width,output.height],[80,25]);
  for (const [name,caps] of [
    ['ANSI16',makeCaps('ansi')],['ANSI256',makeCaps('modern',{color:256})],
    ['Truecolor',makeCaps('modern')],
    ['Kitty',makeCaps('modern',{kittyGraphics:true,cellWidth:8,cellHeight:16})]
  ]) present(output,name,caps);
  console.log('PASS',process.platform,process.version);
} finally {
  room.close();
  rmSync(directory,{recursive:true,force:true});
}

// Optional D13 integration check with the host's installed TAF package.
// Exercise a reviewed package update, guest video, bitmap retirement and
// text fallback, followed by a normal installed game on the same terminal.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps,nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {createDosCatalog} from '../src/catalog.js';
import {packDosPackage} from '../src/package.js';
import {paintDosCells} from '../src/dos-render.mjs';
import {sdkDemo} from '../examples/sdk/demo.js';
import {videoProbe} from '../test/video.js';
import {seedDemo} from './catalog-demo.mjs';
import {verifyKitty} from './verify-kitty.mjs';

function present(name,caps,{image,report,game}) {
  const wire=new MemoryTransport({caps,cols:100,rows:29});
  const session=new TerminalSession(wire);
  const display=adaptiveDisplay(session,{request:'auto'});
  wire.take();
  let total=0,pixels=0;
  function draw(frame) {
    session.screen.invalidate();
    paintDosCells(session.screen,frame,caps,nearest16);
    session.flush();
    const bytes=Buffer.concat(wire.take()), text=caps.decode(bytes);
    total+=bytes.length;
    assert.doesNotMatch(text,/\x1b_G/);
    if (name==='ANSI16') {
      assert.equal(caps.encoding,'cp437');
      assert.doesNotMatch(text,/(?:38|48);[25];/);
      if (frame===report) assert.ok(bytes.includes(0x82)); // CP437 e-acute
      if (frame===game) assert.ok(bytes.includes(Buffer.from([201,205,205])));
    } else if (name==='ANSI256') assert.match(text,/(?:38|48);5;/);
    else assert.match(text,/(?:38|48);2;/);
    return text.replace(/\x1b\[[0-9;]*m/g,'').replace(/\x1b\[[0-9;?]*[A-Za-z]/g,' ').replace(/\s+/g,' ');
  }
  try {
    if (caps.kittyGraphics) {
      pixels+=verifyKitty(wire,display,image);
      pixels+=verifyKitty(wire,display,report);
    } else assert.match(draw(image),/[▀▄█▌▐]/);
    // A full text repaint after deleting the Kitty image also checks that
    // the next app gets no stale pixels from the previous guest.
    const caller=draw(report);
    for (const part of ['╔══','CALLER REPORT','API 1.0','42 3 André','1800','driver=sys display=vga'])
      assert.ok(caller.includes(part),'Caller Report missing '+part);
    const ending=draw(game);
    for (const part of ['╔══','SIGNAL RUN','SAFE IN PORT','Rescue complete','Return to catalog'])
      assert.ok(ending.includes(part),'Signal Run missing '+part);
    assert.doesNotMatch(ending,/CALLER REPORT/);
    console.log(name,total,'terminal bytes',pixels,'Kitty pixels verified');
  } finally {display.release();session.close();}
}

async function play(catalog,app,steps,api) {
  const captured={};
  const guest=catalog.launch(app.manifest.id,{expected:app.sha256,warmBoot:true,api,onFrame:f=>{
    if (!steps.length) return;
    const [ready,key,label]=steps[0];
    const match=typeof ready==='string' ? f.bytes && Buffer.from(f.bytes).includes(ready) : ready(f);
    if (!match) return;
    if (label) captured[label]=f;
    steps.shift();
    guest.key(key);
  }});
  const timer=setTimeout(()=>guest.kill(),30000);
  try {
    assert.equal(await guest.done,null);
    assert.equal(guest.exitCode,0);
    assert.equal(steps.length,0);
    return captured;
  } finally {
    clearTimeout(timer);
    guest.kill();
    await guest.done;
  }
}

const directory=mkdtempSync(join(tmpdir(),'taf-catalog-tiers-'));
try {
  const catalog=createDosCatalog({root:join(directory,'installed')});
  seedDemo(catalog);
  const [caller]=catalog.list('harbor.caller'), [game]=catalog.list('harbor.run');
  // Standard text uses CP437. VIDEO.COM loads a custom font to force
  // bitmap presentation of the next app's text for Kitty-capable hosts.
  writeFileSync(join(directory,'VIDEO.COM'),videoProbe);
  writeFileSync(join(directory,'TAF.COM'),sdkDemo);
  writeFileSync(join(directory,'SHOW.BAT'),'@echo off\r\nVIDEO.COM\r\nTAF.COM\r\nPAUSE\r\n');
  const grants=['identity','time','session'];
  const bytes=packDosPackage({directory,files:['VIDEO.COM','TAF.COM','SHOW.BAT'],
    manifest:{...caller.manifest,version:'1.0.1',grants}});
  const review=catalog.plan(bytes);
  assert.equal(review.action,'update');
  assert.deepEqual(new Set(review.addedGrants),new Set(grants));
  const updated=catalog.install(bytes,review.reviewId);
  assert.throws(()=>catalog.launch(caller.manifest.id,{expected:caller.sha256}),/selection/);

  const {image,report}=await play(catalog,updated,[
    [f=>f.bytes?.[0]===88 && f.bytes[1]===27,'A'],
    [f=>f.indices?.[0]===4 && f.indices.at(-1)===1,'up','image'],
    [f=>f.font?.a[88*32]===165,'enter'],
    ['Press any key','enter','report']
  ],{grants,handler:({op})=>{
    if (op==='identity') return {status:0,data:Buffer.from('42 3 Andr\x82','latin1')};
    if (op==='time') return {status:0,data:Buffer.from('1800')};
    return {status:2};
  }});
  const {ending}=await play(catalog,game,[
    ['A light in the fog','2'],['Alongside','1'],['SAFE IN PORT','q','ending']
  ]);
  assert.deepEqual([image.width,image.height],[320,200]);
  assert.equal(report.font?.a[88*32],165);
  for (const [name,caps] of [
    ['ANSI16',makeCaps('ansi')],['ANSI256',makeCaps('modern',{color:256})],
    ['Truecolor',makeCaps('modern')],
    ['Kitty',makeCaps('modern',{kittyGraphics:true,cellWidth:8,cellHeight:16})]
  ]) present(name,caps,{image,report,game:ending});
  console.log('PASS',process.platform,process.version);
} finally {rmSync(directory,{recursive:true,force:true,maxRetries:4});}

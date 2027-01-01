import {watch,watchScene,tideScene,surfScene,stormScene,driftScene,veilScene,blinkScene,confirmScene} from './designer/watch.mjs';
import {beacon} from './designer/beacon.mjs';
import {recognize} from './designer/recognize.mjs';
import {automaticProfile,programPackage} from './designer/automatic.mjs';
import {readDosFile} from '../src/floppy.js';
import {generate} from './designer/generate.mjs';
import {profilePackage} from '../src/package.js';
import {demoPackages,patrol} from './catalog-demo.mjs';
import {readerCells,hudCells} from './catalog-ui.mjs';
import {contrastFrame,focusFrame} from '../src/enhancement.js';
// Optional D13 integration check with the host's installed TAF package.
// Exercise a reviewed package update, guest video, bitmap retirement and
// text fallback, followed by a normal installed game on the same terminal.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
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

function present(name,caps,{image,report,game,reader,zoom,imageView,generated,huds,landscape,watchFrames}) {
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
      for(const f of watchFrames) pixels+=verifyKitty(wire,display,f);
      pixels+=verifyKitty(wire,display,landscape);
      pixels+=verifyKitty(wire,display,image);
      pixels+=verifyKitty(wire,display,zoom);
      pixels+=verifyKitty(wire,display,report);
    } else {
      for(const f of watchFrames) assert.match(draw(f),/[▀▄█▌▐]/);
      assert.match(draw(landscape),/[▀▄█▌▐]/);
      assert.match(draw(image),/[▀▄█▌▐]/);
      assert.match(draw(name==='ANSI16'?contrastFrame(zoom,imageView):zoom),/[▀▄█▌▐]/);
    }
    // A full text repaint after deleting the Kitty image also checks that
    // the next app gets no stale pixels from the previous guest.
    const caller=draw(report);
    for (const part of ['╔══','CALLER REPORT','API 1.0','42 3 André','1800','driver=sys display=vga'])
      assert.ok(caller.includes(part),'Caller Report missing '+part);
    const high=draw(huds[0]),low=draw(huds[1]);
    for (const part of ['HP 85/100','AMMO 12','FUEL 75%','PACK Compass','TALK The fog','MENU [1]'])
      assert.ok(high.includes(part),high);
    assert.match(low,/HP 20\/100/);
    assert.match(low,/AMMO 9/);
    assert.doesNotMatch(low,/85\/100/);
    assert.match(draw(huds[2]),/LEVEL 75%/);
    const first=draw(huds[3]),second=draw(huds[4]);
    for(const part of ['HP 085/100','AMMO 12','PACK ROPE']) assert.ok(first.includes(part),first);
    for(const part of ['HP 020/100','AMMO 09','PACK LAMP']) assert.ok(second.includes(part),second);
    assert.doesNotMatch(second,/085|ROPE/);
    const earlier=draw(huds[5]),later=draw(huds[6]);
    for(const part of ['HP 081/100','AMMO 11','PACK OIL']) assert.ok(earlier.includes(part),earlier);
    for(const part of ['HP 019/100','AMMO 08','PACK MAP']) assert.ok(later.includes(part),later);
    assert.doesNotMatch(later,/081|OIL/);
    const surfFirst=draw(huds[7]),surfLast=draw(huds[8]);
    for(const part of ['HP 081/100','AMMO 11','PACK OIL']) assert.ok(surfFirst.includes(part),surfFirst);
    for(const part of ['HP 019/100','AMMO 08','PACK MAP']) assert.ok(surfLast.includes(part),surfLast);
    const stormFirst=draw(huds[9]),stormLast=draw(huds[10]);
    for(const part of ['HP 081/100','AMMO 11','PACK OIL']) assert.ok(stormFirst.includes(part),stormFirst);
    for(const part of ['HP 019/100','AMMO 08','PACK KEY']) assert.ok(stormLast.includes(part),stormLast);
    const driftFirst=draw(huds[11]),driftLast=draw(huds[12]);
    for(const part of ['HP 081/100','AMMO 11','PACK OIL']) assert.ok(driftFirst.includes(part),driftFirst);
    for(const part of ['HP 019/100','AMMO 08','PACK KEY']) assert.ok(driftLast.includes(part),driftLast);
    const veilFirst=draw(huds[13]),veilLast=draw(huds[14]);
    for(const part of ['HP 100/100','AMMO 7','PACK OIL']) assert.ok(veilFirst.includes(part),veilFirst);
    for(const part of ['HP 9/100','AMMO 24','PACK ROPE']) assert.ok(veilLast.includes(part),veilLast);
    assert.doesNotMatch(veilLast,/100\/100|PACK OIL/);
    const blinkFirst=draw(huds[15]),blinkLast=draw(huds[16]);
    assert.doesNotMatch(blinkFirst,/AMMO/);
    assert.match(blinkLast,/AMMO~ 24/);
    assert.match(blinkLast,/HP 9\/100/);
    const visible=draw(huds[17]),hidden=draw(huds[18]);
    assert.match(visible,/AMMO 24/);
    assert.doesNotMatch(hidden,/AMMO|24/);
    assert.match(hidden,/PACK ROPE/);
    const firstPass=draw(huds[19]),confirmed=draw(huds[20]);
    assert.doesNotMatch(firstPass,/MAX HP/);
    assert.match(confirmed,/MAX HP~ 100/);
    assert.match(confirmed,/HP 019/);
    const shell=draw(huds[21]);
    assert.match(shell,/FreeCom version/i);
    const detected=draw(huds[22]);
    for(const field of ['HP 019/100','AMMO 08','PACK MAP']) assert.ok(detected.includes(field),detected);
    const auto=draw(generated);
    assert.match(auto,/SAFE IN PORT/);
    assert.match(auto,/Play again/);
    const guided=draw(reader);
    for (const part of ['Rescue log','SAFE IN PORT','[1] Play again','[q] Return to catalog'])
      assert.ok(guided.includes(part),guided);
    const ending=draw(game);
    assert.doesNotMatch(ending,/Rescue log/);
    for (const part of ['╔══','SIGNAL RUN','SAFE IN PORT','Rescue complete','Return to catalog'])
      assert.ok(ending.includes(part),'Signal Run missing '+part);
    assert.doesNotMatch(ending,/CALLER REPORT/);
    console.log(name,total,'terminal bytes',pixels,'Kitty pixels verified');
  } finally {display.release();session.close();}
}

async function play(catalog,app,steps,api) {
  const captured={};
  const guest=catalog.launch(app.manifest.id,{expected:app.sha256,warmBoot:true,api,onFrame:(f,view)=>{
    if (!steps.length) return;
    const [ready,key,label]=steps[0];
    const match=typeof ready==='string' ? f.bytes && Buffer.from(f.bytes).includes(ready) : ready(f);
    if (!match) return;
    if (label) {
      captured[label]=f;
      captured[label+'View']=view;
    }
    steps.shift();
    for(const k of Array.isArray(key)?key:[key]) guest.key(k);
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
    manifest:{...caller.manifest,version:'1.0.1',grants,enhancement:{version:1,scenes:[{
      mode:'graphics',width:320,height:200,title:'Video test',description:'Palette detail',
      meters:[{label:"Red coverage",x:0,y:0,index:4,length:320}],colors:[{index:4,rgb:0xffff55}],
      anchors:[{x:0,y:0,value:4},{x:319,y:199,value:1}],focus:{x:0,y:0,w:240,h:150}
    }]}}});
  const review=catalog.plan(bytes);
  assert.equal(review.action,'update');
  assert.deepEqual(new Set(review.addedGrants),new Set(grants));
  const updated=catalog.install(bytes,review.reviewId);
  assert.throws(()=>catalog.launch(caller.manifest.id,{expected:caller.sha256}),/selection/);

  const {image,report,imageView,reportView}=await play(catalog,updated,[
    [f=>f.bytes?.[0]===88 && f.bytes[1]===27,'A'],
    [f=>f.indices?.[0]===4 && f.indices.at(-1)===1,'up','image'],
    [f=>f.font?.a[88*32]===165,'enter'],
    ['Press any key','enter','report']
  ],{grants,handler:({op})=>{
    if (op==='identity') return {status:0,data:Buffer.from('42 3 Andr\x82','latin1')};
    if (op==='time') return {status:0,data:Buffer.from('1800')};
    return {status:2};
  }});
  const {start,middle,ending,endingView,startView,middleView}=await play(catalog,game,[
    ['A light in the fog','2','start'],['Alongside','1','middle'],['SAFE IN PORT','q','ending']
  ]);
  assert.match(imageView.plain,/Red coverage [0-9]+%/);
  assert.equal(reportView,null);
  assert.match(startView.plain,/Keep south/);
  assert.match(middleView.plain,/Throw your own line/);
  assert.match(endingView.plain,/Two sailors/);
  const {profile,matches}=generate([start,middle,ending]);
  assert.deepEqual(matches,[0,1,2]);
  const archive=profilePackage(demoPackages().find(a=>a.id==='harbor.run').bytes,profile,'1.1.0');
  const auto=catalog.install(archive,catalog.plan(archive).reviewId);
  const replay=await play(catalog,auto,[
    ['A light in the fog','2','start'],['Alongside','1','middle'],['SAFE IN PORT','q','ending']
  ]);
  assert.match(replay.startView.plain,/Keep south/);
  assert.match(replay.middleView.plain,/Throw your own line/);
  const generated=readerCells(replay.endingView,80,25);
  const reader=readerCells(endingView,40,14);
  const zoom=focusFrame(image,imageView);
  assert.deepEqual([zoom.width,zoom.height],[240,150]);
  assert.deepEqual([image.width,image.height],[320,200]);
  assert.equal(report.font?.a[88*32],165);
  function installDemo(id,program,scene) {
    const entry=id.toUpperCase()+'.COM';
    writeFileSync(join(directory,entry),program);
    const data=packDosPackage({directory,files:[entry],manifest:{...game.manifest,
      id:'test.'+id,entry,enhancement:{version:1,scenes:[scene]}}});
    const install=bytes=>catalog.install(bytes,catalog.plan(bytes).reviewId);
    const app=install(data);
    return {app,upgrade:profile=>install(profilePackage(data,profile,'1.0.1'))};
  }
  const header={title:'Patrol',description:'Test readings'};
  const station=installDemo('patrol',patrol(),{...header,mode:'text',width:80,height:25,
    anchors:[{x:2,y:0,value:'HARBOR PATROL'}]});
  const stages=()=>[['85/100','1','high'],['20/100','q','low']];
  const frames=await play(catalog,station.app,stages());
  const rules=generate([frames.high,frames.low]).profile;
  assert.equal(rules.scenes.length,1);
  const result=await play(catalog,station.upgrade(rules),stages());
  const picture={...header,mode:'graphics',width:320,height:200,
    anchors:[{x:10,y:182,value:226},{x:11,y:183,value:230}]};
  const light=installDemo('beacon',beacon(true),picture);
  const shot=()=>[[f=>f.indices?.[183*320+11]===230,'enter','vga']];
  const {vga}=await play(catalog,light.app,shot());
  picture.hud=recognize(vga);
  const {vgaView, vga:landscape}=await play(catalog,light.upgrade({version:1,scenes:[picture]}),shot());
  const coast=installDemo('watch',watch(),watchScene);
  const readings=()=>[[f=>f.indices?.[175*320+1]===12 && f.indices[175*320]===204,'enter','one'],
    [f=>f.indices?.[175*320+1]===9 && f.indices[175*320]===204,'enter','two']];
  const raw=await play(catalog,coast.app,readings());
  const ocr=generate([raw.one,raw.two]).profile;
  assert.equal(ocr.scenes.length,1);
  assert.equal(ocr.scenes[0].hud.filter(r=>r.font).length,3);
  const live=await play(catalog,coast.upgrade(ocr),readings());
  const tide=installDemo('tide',watch(true),tideScene);
  const moving=await play(catalog,tide.app,readings());
  for(const v of [moving.oneView,moving.twoView]) {
    assert.deepEqual(v.hud.map(a=>a.confidence),[100,100,100]);
  }
  assert.notEqual(moving.one.indices[154*320],moving.two.indices[154*320]);
  const surf=installDemo('surf',watch('joined'),surfScene);
  const joined=await play(catalog,surf.app,readings());
  for(const v of [joined.oneView,joined.twoView]) {
    assert.equal(v.hud.length,3);
    assert.ok(v.hud.every(a=>a.confidence>=95));
    assert.ok(v.hud.some(a=>a.confidence<100));
  }
  const storm=installDemo('storm',watch('storm'),stormScene);
  const dense=await play(catalog,storm.app,readings());
  for(const v of [dense.oneView,dense.twoView])
    assert.deepEqual(v.hud.map(r=>r.confidence),[100,100,100]);
  const drift=installDemo('drift',watch('drift'),driftScene);
  const free=await play(catalog,drift.app,readings());
  for(const v of [free.oneView,free.twoView]) {
    assert.equal(v.hud.length,3);
    assert.ok(v.hud.every(r=>r.confidence>=75 && r.confidence<100));
  }
  const veil=installDemo('veil',watch('veil'),veilScene);
  const masked=await play(catalog,veil.app,readings());
  for(const v of [masked.oneView,masked.twoView]) {
    assert.equal(v.hud.length,3);
    assert.ok(v.hud[0].confidence<100);
  }
  const blink=installDemo('blink',watch('blink'),blinkScene);
  const combined=await play(catalog,blink.app,readings());
  assert.equal(combined.twoView.hud.find(r=>r.role==='ammo')?.temporal,true);
  const change=installDemo('change',watch('change'),{...blinkScene,title:'Change Watch'});
  const changedHud=await play(catalog,change.app,readings());
  assert.equal(changedHud.twoView.hud.some(r=>r.role==='ammo'),false);
  assert.equal(changedHud.twoView.diagnostics.find(r=>r.role==='ammo').reason,'Value changed');
  const verified=await play(catalog,surf.upgrade({version:1,scenes:[confirmScene]}),readings());
  assert.equal(verified.twoView.hud.find(r=>r.role==='healthMax')?.temporal,true);
  const inferred=automaticProfile([moving.one,moving.two]);
  assert.equal(inferred.profile.scenes[0].hud.filter(r=>r.adaptive).length,3);
  const recognized=await play(catalog,tide.upgrade(inferred.profile),readings());
  // Extract the existing FreeCOM executable locally, without shipping it.
  const shellPath=join(directory,'SHELL.COM');
  writeFileSync(shellPath,readDosFile(readFileSync(new URL('../assets/boot.img',import.meta.url)),'COMMAND.COM'));
  const original=programPackage(shellPath);
  const shell=catalog.install(original,catalog.plan(original).reviewId);
  const prompt=()=>[[f=>f.bytes?.includes('FreeCom version') && f.bytes.includes('C:\\>'),[...'exit','enter'],'prompt']];
  const observed=await play(catalog,shell,prompt());
  const generatedShell=automaticProfile([observed.prompt]).profile;
  const profiled=profilePackage(original,generatedShell,'1.0.1');
  const reopened=await play(catalog,catalog.install(profiled,catalog.plan(profiled).reviewId),prompt());
  assert.match(reopened.promptView.plain,/FreeCom version/i);
  console.log('D30 standalone FreeCOM profile and automatic graphical fields passed');
  const watchFrames=[live.one,live.two,moving.one,moving.two,joined.one,joined.two,dense.one,dense.two,free.one,free.two,masked.one,masked.two,combined.one,combined.two,changedHud.one,changedHud.two,verified.one,verified.two];
  const huds=[hudCells(result.highView,80),hudCells(result.lowView,40),hudCells(vgaView,40),hudCells(live.oneView,80),hudCells(live.twoView,40),
    hudCells(moving.oneView,80),hudCells(moving.twoView,40),hudCells(joined.oneView,80),hudCells(joined.twoView,40),hudCells(dense.oneView,80),hudCells(dense.twoView,40),hudCells(free.oneView,80),hudCells(free.twoView,40),hudCells(masked.oneView,80),hudCells(masked.twoView,40),hudCells(combined.oneView,80),hudCells(combined.twoView,40),hudCells(changedHud.oneView,80),hudCells(changedHud.twoView,40),hudCells(verified.oneView,80),hudCells(verified.twoView,40),readerCells(reopened.promptView,40,14),hudCells(recognized.twoView,40)];
  for (const [name,caps] of [
    ['ANSI16',makeCaps('ansi')],['ANSI256',makeCaps('modern',{color:256})],
    ['Truecolor',makeCaps('modern')],
    ['Kitty',makeCaps('modern',{kittyGraphics:true,cellWidth:8,cellHeight:16})]
  ]) present(name,caps,{image,report,game:ending,reader,zoom,imageView,generated,huds,landscape,watchFrames});
  catalog.rollback(caller.manifest.id,catalog.planRollback(caller.manifest.id).reviewId);
  const [restored]=catalog.list(caller.manifest.id);
  assert.equal(restored.sha256,caller.sha256);
  assert.equal(restored.manifest.enhancement,undefined);
  console.log('PASS',process.platform,process.version);
} finally {rmSync(directory,{recursive:true,force:true,maxRetries:4});}

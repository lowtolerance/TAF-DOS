import {createHash} from "node:crypto";
// Optional integration check with TAF 1.7, a 1.8 checkout and Playwright.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {launchDesigner} from './designer.mjs';
import {assistant} from './designer/assist.mjs';
import {readDosFile} from '../src/floppy.js';
import {inspectDosPackage,unpackDosPackage} from '../src/package.js';
import {demoPackages} from './catalog-demo.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const [taf18,executablePath]=process.argv.slice(2);
const directory=mkdtempSync(join(tmpdir(),'taf-design-check-'));
const browser=await chromium.launch({executablePath});
const errors=[];
async function check(options,fn) {
  const studio=await launchDesigner(options);
  const page=await browser.newPage({viewport:{width:1400,height:1150}});
  page.setDefaultTimeout(25000);
  page.on('pageerror',e=>errors.push(e.message));
  try {
    const url=new URL(studio.url);
    assert.equal((await fetch(url.origin+'/capture',{method:'POST',
      headers:{origin:url.origin},body:'{}'})).status,400);
    await page.goto(studio.url);
    await page.waitForFunction(()=>document.querySelector('#status').textContent.length>0);
    if (!((await page.textContent('#status')).includes('Matched'))) await page.click('#capture');
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Matched'));
    await fn(page);
    assert.deepEqual(errors,[]);
  } finally {await page.close();await studio.close();}
}

try {
  const program=join(directory,'SHELL.COM');
  const shell=readDosFile(readFileSync(new URL('../assets/boot.img',import.meta.url)),'COMMAND.COM');
  writeFileSync(program,shell);
  const exportedShell=join(directory,'shell.tafdos');
  await check({program},async p=>{
    assert.match(await p.textContent('#guide'),/FreeCom version/);
    await p.click('#watch');
    await p.waitForFunction(()=>document.querySelector('#watch').textContent.includes('Finish'));
    await p.click('#watch');
    await p.waitForSelector('#report:visible');
    assert.match(await p.textContent('#report'),/Single sample/);
    await p.click('#accept');
    const dl=p.waitForEvent('download');
    await p.click('#pack');
    await (await dl).saveAs(exportedShell);
    const result=unpackDosPackage(readFileSync(exportedShell));
    assert.equal(result.entries.length,1);
    assert.deepEqual(result.entries[0].data,shell);
    assert.equal(result.manifest.enhancement.scenes.length,1);
  });
  await check({file:exportedShell},async p=>{
    assert.match(await p.textContent('#guide'),/FreeCom version/);
    console.log('D30 direct FreeCOM import, automatic study, unchanged export and relaunch passed');
  });
  await check({adaptive:true},async p=>{
    await p.click('#watch');
    await p.waitForFunction(()=>document.querySelector('#watch').textContent.includes('Finish'));
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    await p.click('#watch');
    await p.waitForSelector('#report:visible');
    const profile=JSON.parse(await p.textContent('#rules'));
    assert.equal(profile.scenes[0].hud.filter(r=>r.adaptive).length,3);
    assert.equal(await p.locator('#samples option').count(),2);
    await p.click('#accept');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('PACK MAP'));
    console.log('D30 automatic multi-screen proportional HUD discovery passed');
  });
  const file=join(directory,'changed.tafdos');
  await check({taf18},async p=>{
    await p.fill('#desc','Weather advisory');
    await p.locator('#desc').blur();
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('Weather advisory'));
    await p.click('#inspect');
    await p.waitForSelector('#request:visible');
    assert.equal(await p.isVisible('#confirm'),false);
    const dl=p.waitForEvent('download');
    await p.click('#pack');
    await (await dl).saveAs(file);
    const result=inspectDosPackage(readFileSync(file));
    assert.equal(result.manifest.enhancement.scenes[0].description,'Weather advisory');
    assert.equal(result.manifest.version,'1.0.1');
    assert.deepEqual(result.files,inspectDosPackage(demoPackages()[0].bytes).files);
    await p.click('#collect');
    await p.waitForFunction(()=>document.querySelector('#count').textContent.startsWith('1 /'));
    await p.check('#autoKeep');
    await p.fill('#key','2');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('Alongside'));
    await p.click('#generate');
    await p.waitForSelector('#report:visible');
    assert.equal(await p.locator('#samples option').count(),2);
    assert.equal(JSON.parse(await p.textContent('#rules')).scenes.length,2);
    assert.equal(await p.locator('#scene option').count(),5);
    await p.click('#recall');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('Weather advisory'));
    await p.click('#accept');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('Keep south'));
    assert.equal(await p.locator('#scene option').count(),2);
    const exported=p.waitForEvent('download');
    await p.click('#pack');
    const generated=join(directory,'auto.tafdos');
    await (await exported).saveAs(generated);
    assert.equal(inspectDosPackage(readFileSync(generated)).manifest.enhancement.scenes.length,2);
    await p.click('#undo');
    assert.equal(await p.inputValue('#desc'),'Weather advisory');
    await p.click('#clear');
    await p.waitForFunction(()=>document.querySelector('#count').textContent.startsWith('0 /'));
    console.log('D19 review, recall, accept, export, undo, clear passed');
    console.log('Signal Run: text review, key input, new capture, payload and version passed');
  });
  await check({file},async p=>{
    assert.equal(await p.inputValue('#desc'),'Weather advisory');
    await p.check('#narrow');
    await p.selectOption('#mode','reader');
    await p.waitForFunction(()=>[...document.querySelectorAll('figure canvas:first-of-type')].every(c=>c.width===400 && c.height===280));
    console.log('Catalog relaunch without 1.8 and 40x14 reader passed');
  });
  await check({probe:true,taf18},async p=>{
    assert.match(await p.textContent('#pixel'),/RGB565/);
    const sample=()=>p.locator('figure canvas:first-of-type').evaluateAll(cs=>cs.map(c=>c.toDataURL())).then(values=>values.map(s=>createHash("sha256").update(s).digest("hex")));
    const before=await sample();
    assert.equal(new Set(before).size,4);
    const r=await p.locator('#source').boundingBox();
    await p.mouse.move(r.x+r.width*.64,r.y+r.height*.1);
    await p.mouse.down();
    await p.mouse.move(r.x+r.width*.94,r.y+r.height*.7);
    await p.mouse.up();
    await p.click('#focus');
    await p.waitForFunction(()=>document.querySelectorAll('figure canvas:first-of-type')[3].width<120);
    const zoom=await sample();
    zoom.forEach((v,i)=>assert.notEqual(v,before[i]));
    await p.click('#inspect');
    await p.waitForSelector('#inspectCrop:visible');
    assert.ok(await p.locator('#inspectCrop').evaluate(c=>c.width<120));
    await p.click('#undo');
    await p.waitForFunction(()=>document.querySelectorAll('figure canvas:first-of-type')[3].width===320);
    assert.deepEqual(await sample(),before);
    await p.selectOption('#mode','original');
    await p.waitForFunction(()=>!document.querySelector('#pack').disabled);
    assert.deepEqual(await sample(),before);
    console.log('Beacon Point: four distinct previews, region drag, crop review, undo and original passed');
  });
  const hudFile=join(directory,'hud.tafdos');
  await check({hud:true,taf18},async p=>{
    await p.click('#recognize');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 85/100'));
    assert.equal(await p.locator('figure canvas:nth-of-type(2):visible').count(),4);
    await p.click('#roleAI');
    await p.waitForSelector('#request:visible');
    assert.match(await p.textContent('#request'),/UI role/);
    assert.equal(await p.isVisible('#confirm'),false);
    const download=p.waitForEvent('download');
    await p.click('#pack');
    await (await download).saveAs(hudFile);
    assert.equal(inspectDosPackage(readFileSync(hudFile)).manifest.enhancement.scenes[0].hud.length,6);
  });
  await check({file:hudFile},async p=>{
    assert.equal(await p.isVisible('#roleAI'),false);
    await p.fill('#key','1'); await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 20/100'));
    await p.selectOption('#mode','original');
    await p.waitForFunction(()=>[...document.querySelectorAll('figure canvas:nth-of-type(2)')].every(c=>c.hidden));
    console.log('D20 six roles, four native strips, offline export/relaunch, new readings and original passed');
  });
  const ocrFile=join(directory,'ocr.tafdos');
  await check({ocr:true,taf18},async p=>{
    await p.click('#recognize');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 085/100'));
    await p.click('#bitmap summary');
    for(const [id,val] of Object.entries({x:40,y:157,w:84,h:14})) {
      await p.fill('#'+id,String(val));
      await p.locator('#'+id).blur();
    }
    await p.click('#ocrAI');
    await p.waitForSelector('#request:visible');
    assert.match(await p.textContent('#request'),/Transcribe/);
    assert.equal(await p.isVisible('#confirm'),false);
    await p.fill('#sampleText','085/100');
    await p.click('#train');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Learned 5'));
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Bound health'));
    await p.click('#undo');
    await p.waitForFunction(()=>!document.querySelector('#pack').disabled);
    const download=p.waitForEvent('download');
    await p.click('#pack');
    await (await download).saveAs(ocrFile);
    const rules=inspectDosPackage(readFileSync(ocrFile)).manifest.enhancement.scenes[0].hud;
    assert.equal(rules.filter(a=>a.font).length,3);
  });
  await check({file:ocrFile},async p=>{
    assert.equal(await p.isVisible('#ocrAI'),false);
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 020/100'));
    assert.match(await p.textContent('#guide'),/PACK LAMP/);
    assert.equal(await p.locator('figure canvas:nth-of-type(2):visible').count(),4);
    console.log('D21 bitmap detection, labeled font training, export, fresh offline launch and HUD updates passed');
  });
  const tideFile=join(directory,'tide.tafdos');
  const confirmFile=join(directory,'confirm.tafdos');
  await check({veil:true},async p=>{
    await p.click('#bitmap summary');
    assert.equal(await p.inputValue('#kerning'),'0,2');
    assert.equal(await p.inputValue('#glyphCount'),'5,7');
    assert.equal(await p.inputValue('#covers'),'205');
    await p.fill('#ocrFrames','5');
    await p.check('#confirmFrames');
    assert.match(await p.textContent('#guide'),/HP 100\/100/);
    for(const [id,v] of Object.entries({x:35,y:157,w:86,h:14,inks:'230,231'})) {
      await p.fill('#'+id,String(v));
      await p.locator('#'+id).blur();
    }
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Ambiguous overlay'));
  });
  await check({confirm:true},async p=>{
    await p.click('#bitmap summary');
    assert.equal(await p.inputValue('#role'),'healthMax');
    assert.ok(await p.isChecked('#confirmFrames'));
    assert.equal(await p.inputValue('#revision'),'');
    await p.fill('#ocrFrames','4');
    // Accept a single 98% observation for authoring this frozen crop.
    for(const [id,v] of Object.entries({x:71,y:157,w:26,h:14,threshold:98})) {
      await p.fill('#'+id,String(v));
      await p.locator('#'+id).blur();
    }
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Bound healthMax'));
    const download=p.waitForEvent('download');
    await p.click('#pack');
    await (await download).saveAs(confirmFile);
    const saved=inspectDosPackage(readFileSync(confirmFile)).manifest.enhancement.scenes[0].hud;
    const spec=saved.find(r=>r.role==='healthMax').adaptive;
    assert.equal(spec.frames,4);
    assert.equal(spec.confirm,true);
    assert.equal(spec.revision,undefined);
  });
  await check({file:confirmFile},async p=>{
    assert.equal(await p.inputValue('#ocrFrames'),'4');
    assert.equal(await p.inputValue('#revision'),'');
    assert.ok(await p.isChecked('#confirmFrames'));
    await p.check('#narrow');
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019'));
    assert.match(await p.textContent('#guide'),/MAX HP 100/);
    assert.equal(await p.locator('figure canvas:nth-of-type(2):visible').count(),4);
    console.log('D29 ambiguous overlay rejected, unmodified app export and offline relaunch passed');
  });
  const veilFile=join(directory,'veil.tafdos');
  await check({veil:true},async p=>{
    await p.click('#bitmap summary');
    assert.equal(await p.inputValue('#kerning'),'0,2');
    assert.equal(await p.inputValue('#glyphCount'),'5,7');
    assert.equal(await p.inputValue('#covers'),'205');
    await p.fill('#ocrFrames','5');
    await p.fill('#revision','32,154');
    assert.match(await p.textContent('#guide'),/HP 100\/100/);
    for(const [id,v] of Object.entries({x:35,y:157,w:86,h:14,inks:'230,231'})) {
      await p.fill('#'+id,String(v));
      await p.locator('#'+id).blur();
    }
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Bound health'));
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 9/100'));
    const download=p.waitForEvent('download');
    await p.click('#pack');
    await (await download).saveAs(veilFile);
    const saved=inspectDosPackage(readFileSync(veilFile)).manifest.enhancement.scenes[0].hud;
    assert.equal(saved.find(r=>r.role==='health').adaptive.frames,5);
  });
  await check({file:veilFile},async p=>{
    assert.equal(await p.inputValue('#ocrFrames'),'5');
    assert.equal(await p.inputValue('#revision'),'32,154');
    console.log('D27 history window export and offline relaunch passed');
    await p.check('#narrow');
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 9/100'));
    assert.match(await p.textContent('#guide'),/PACK ROPE/);
    assert.equal(await p.locator('figure canvas:nth-of-type(2):visible').count(),4);
    assert.match(await p.textContent('#scores'),/health 97%/);
    console.log('D26 variable counts and overlays, export, 40-column offline relaunch passed');
  });
  const driftFile=join(directory,'drift.tafdos');
  await check({drift:true},async p=>{
    await p.click('#bitmap summary');
    assert.equal(await p.inputValue('#kerning'),'-1,2');
    assert.equal(await p.inputValue('#glyphCount'),'7');
    assert.match(await p.textContent('#guide'),/HP 081\/100/);
    for(const [id,v] of Object.entries({x:35,y:157,w:86,h:14,inks:'230,231'})) {
      await p.fill('#'+id,String(v));
      await p.locator('#'+id).blur();
    }
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Bound health'));
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    const download=p.waitForEvent('download');
    await p.click('#pack');
    await (await download).saveAs(driftFile);
  });
  await check({file:driftFile},async p=>{
    await p.check('#narrow');
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    assert.match(await p.textContent('#guide'),/PACK KEY/);
    assert.equal(await p.locator('figure canvas:nth-of-type(2):visible').count(),4);
    assert.match(await p.textContent('#scores'),/health 80%/);
    console.log('D25 kerning and nonrepeating background, export, 40-column offline relaunch passed');
  });
  const stormFile=join(directory,'storm.tafdos');
  await check({storm:true},async p=>{
    await p.click('#bitmap summary');
    assert.equal(await p.inputValue('#overlap'),'1');
    assert.equal(await p.inputValue('#tile'),'0,153,13,4');
    assert.match(await p.textContent('#guide'),/HP 081\/100/);
    for(const [id,v] of Object.entries({x:35,y:157,w:86,h:14,inks:'230,231'})) {
      await p.fill('#'+id,String(v));
      await p.locator('#'+id).blur();
    }
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Bound health'));
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    const download=p.waitForEvent('download');
    await p.click('#pack');
    await (await download).saveAs(stormFile);
  });
  await check({file:stormFile},async p=>{
    await p.check('#narrow');
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    assert.match(await p.textContent('#guide'),/PACK KEY/);
    assert.equal(await p.locator('figure canvas:nth-of-type(2):visible').count(),4);
    assert.match(await p.textContent('#scores'),/health 100%/);
    console.log('D24 tile and overlap, export, 40-column offline relaunch passed');
  });
  await check({joined:true},async p=>{
    await p.click('#bitmap summary');
    assert.ok(await p.isChecked('#joined'));
    assert.match(await p.textContent('#guide'),/HP 081\/100/);
    for(const [id,v] of Object.entries({x:34,y:157,w:86,h:14,inks:'230,231'})) {
      await p.fill('#'+id,String(v));
      await p.locator('#'+id).blur();
    }
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Bound health'));
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    console.log('D23 joined glyphs with shared palette indices passed');
  });
  await check({adaptive:true},async p=>{
    async function select(x,w) {
      for(const [id,v] of Object.entries({x,y:157,w,h:14})) {
        await p.fill('#'+id,String(v));
        await p.locator('#'+id).blur();
      }
    }
    assert.match(await p.textContent('#scores'),/health 100%/);
    await p.click('#bitmap summary');
    assert.ok(await p.isChecked('#proportional'));
    await p.click('#collect');
    await p.waitForFunction(()=>document.querySelector('#count').textContent.startsWith('1 /'));
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    await select(67,44);
    await p.fill('#inks','1');
    await p.click('#infer');
    await p.waitForFunction(()=>document.querySelector('#inks').value==='230,231');
    await select(34,86);
    await p.fill('#sampleText','019/100');
    await p.click('#train');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('variable'));
    await p.click('#collect');
    await p.click('#generate');
    await p.waitForSelector('#report:visible');
    await p.click('#recall');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 081/100'));
    await select(34,86);
    await p.fill('#sampleText','081/100');
    await p.click('#train');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Learned 5'));
    await p.click('#bindFont');
    await p.waitForFunction(()=>document.querySelector('#fontInfo').textContent.includes('Bound health'));
    const download=p.waitForEvent('download');
    await p.click('#pack');
    await (await download).saveAs(tideFile);
    const fields=inspectDosPackage(readFileSync(tideFile)).manifest.enhancement.scenes[0].hud;
    assert.equal(Object.keys(fields.find(r=>r.role==='health').adaptive.glyphs).length,5);
  });
  await check({file:tideFile},async p=>{
    await p.check('#narrow');
    await p.fill('#key','enter');await p.click('#send');
    await p.waitForFunction(()=>document.querySelector('#guide').textContent.includes('HP 019/100'));
    assert.match(await p.textContent('#guide'),/PACK MAP/);
    assert.equal(await p.locator('figure canvas:nth-of-type(2):visible').count(),4);
    assert.match(await p.textContent('#scores'),/health 100%/);
    console.log('D22 background separation, proportional color training, export, 40-column offline relaunch passed');
  });
  let called=0;
  const ai=await assistant(taf18,null,async function*(messages,{image}) {
    called++;
    assert.ok(image.length>20);
    if(messages.at(-1).content.includes('Transcribe')) {
      yield JSON.stringify({answer:'085/100',refs:['IMG']});
      return;
    }
    const role=messages.at(-1).content.includes('UI role');
    yield JSON.stringify({answer:role?(called===2?'health':'press enter'):'A beacon',refs:['IMG']});
  });
  try {
    const image={mode:'graphics',width:3,height:1,rgba:Buffer.alloc(12,255)};
    const box={x:0,y:0,w:1,h:1};
    const first=ai.inspect(image,box),second=ai.inspect(image,box);
    await assert.rejects(ai.suggest(first.id));
    assert.equal(called,0);
    assert.equal((await ai.suggest(second.id)).answer,'A beacon');
    await assert.rejects(ai.suggest(second.id));
    assert.equal(called,1);
    const valid=ai.inspect(image,box,true);
    assert.equal((await ai.suggest(valid.id)).answer,'health');
    const invalid=ai.inspect(image,box,true);
    await assert.rejects(ai.suggest(invalid.id),/role/);
    const crop=ai.inspect(image,box,false,true);
    const reviewed=await ai.suggest(crop.id);
    assert.equal(reviewed.answer,'085/100');
    assert.equal(reviewed.transcribe,true);
    await assert.rejects(ai.suggest(crop.id));
  } finally {ai.close();}
  console.log('TAF 1.8 synthetic provider, single-use consent and stale review rejection passed',process.platform);
} finally {
  await browser.close();
  rmSync(directory,{recursive:true,force:true,maxRetries:4});
}

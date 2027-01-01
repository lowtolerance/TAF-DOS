// End-to-end designer check with a self-contained, original VGA fixture.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {launchDesigner} from './designer.mjs';
import {packDosPackage,inspectDosPackage} from '../src/package.js';
import {customList,customSheet} from '../test/discovery-fixture.js';

import {screen,sample} from '../test/pixel-fixture.js';

const embedded=process.argv.includes('--embedded');
const {chromium}=createRequire(import.meta.url)('playwright');
const directory=mkdtempSync(join(tmpdir(),'taf-font-'));
let browser,studio;
try {
  // Mode 13h, copy 320x200 pixels from offset 0120h, await key, exit.
  const program=Buffer.alloc(32+64000);
  program.set(Buffer.from('b81300cd106800a00731ffbe2001b900fafcf3a431c0cd16b80300cd10cd20','hex'));
  const {frame,box}=screen();
  const f=embedded?frame:customList();
  for(let j=0;j<f.height;j++) program.set(f.indices.subarray(j*f.width,(j+1)*f.width),32+320*j);
  writeFileSync(join(directory,'LIST.COM'),program);
  if(!embedded) writeFileSync(join(directory,'FONT.PCX'),customSheet().data);
  const file=join(directory,'study.tafdos');
  writeFileSync(file,packDosPackage({directory,files:embedded?['LIST.COM']:['LIST.COM','FONT.PCX'],manifest:{
    schema:1,id:'lab.font',entry:'LIST.COM',title:'Inventory',author:'Local',
    description:'Item list',version:'1.0.0',display:'vga',storage:'scratch'}}));
  studio=await launchDesigner({file});
  browser=await chromium.launch({executablePath:process.argv[2]});
  const p=await browser.newPage();
  await p.goto(studio.url);
  await p.waitForFunction(()=>document.querySelector('#status').textContent.length>0);
  await p.click('#capture');
  if(embedded) {
    await p.click('#bitmap > summary');
    await p.locator('summary').filter({hasText:'Inventory font from screen'}).click();
    for(const [key,value] of Object.entries(box)) {
      await p.fill('#'+key,String(value));
      await p.locator('#'+key).blur();
    }
    await p.fill('#sampleText',sample);
    await p.click('#learnInventory');
    await p.waitForFunction(()=>document.querySelector('#inventoryInfo').textContent.includes('8 letters'));
  }
  await p.click('#watch');
  await p.waitForFunction(()=>document.querySelector('#watch').textContent.includes('Finish'));
  await p.click('#watch');
  await p.waitForSelector('#meanings canvas');
  assert.equal(await p.locator('#meanings canvas').count(),3);
  await p.click('#accept');
  const download=p.waitForEvent('download');
  await p.click('#pack');
  const target=join(directory,'reviewed.tafdos');
  await (await download).saveAs(target);
  const app=inspectDosPackage(readFileSync(target));
  assert.deepEqual(app.manifest.enhancement.scenes[0].hud.find(h=>h.items).items.names,embedded?['IRON RING','GOLD','OIL']:['SWORD','POTION','KEY']);
  assert.deepEqual(app.files,inspectDosPackage(readFileSync(file)).files);
  console.log(embedded?'Embedded':'PCX','FreeDOS VGA, Auto study, thumbnails and export passed');
} finally {
  await browser?.close();
  await studio?.close();
  rmSync(directory,{recursive:true,force:true});
}

// End-to-end designer check with a self-contained, original VGA fixture.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {launchDesigner} from './designer.mjs';
import {packDosPackage,inspectDosPackage} from '../src/package.js';
import {customList,customSheet} from '../test/discovery-fixture.js';

const {chromium}=createRequire(import.meta.url)('playwright');
const directory=mkdtempSync(join(tmpdir(),'taf-font-'));
let browser,studio;
try {
  // Mode 13h, copy 320x200 pixels from offset 0120h, await key, exit.
  const program=Buffer.alloc(32+64000);
  program.set(Buffer.from('b81300cd106800a00731ffbe2001b900fafcf3a431c0cd16b80300cd10cd20','hex'));
  const f=customList();
  for(let j=0;j<f.height;j++) program.set(f.indices.subarray(j*f.width,(j+1)*f.width),32+320*j);
  writeFileSync(join(directory,'LIST.COM'),program);
  writeFileSync(join(directory,'FONT.PCX'),customSheet().data);
  const file=join(directory,'study.tafdos');
  writeFileSync(file,packDosPackage({directory,files:['LIST.COM','FONT.PCX'],manifest:{
    schema:1,id:'lab.font',entry:'LIST.COM',title:'Inventory',author:'Local',
    description:'Item list',version:'1.0.0',display:'vga',storage:'scratch'}}));
  studio=await launchDesigner({file});
  browser=await chromium.launch({executablePath:process.argv[2]});
  const p=await browser.newPage();
  await p.goto(studio.url);
  await p.waitForFunction(()=>document.querySelector('#status').textContent.length>0);
  await p.click('#capture');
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
  assert.deepEqual(app.manifest.enhancement.scenes[0].hud.find(h=>h.items).items.names,['SWORD','POTION','KEY']);
  assert.deepEqual(app.files,inspectDosPackage(readFileSync(file)).files);
  console.log('FreeDOS VGA, local font, Auto study, thumbnails and export passed');
} finally {
  await browser?.close();
  await studio?.close();
  rmSync(directory,{recursive:true,force:true});
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTafDos } from '../src/index.js';

const skip=!existsSync(new URL('../assets/boot.img',import.meta.url)) && !process.env.TAF_DOS_REQUIRE_SOURCE
  ? 'Provision the FreeDOS assets to run the live probe' : false;
test('FreeDOS real-mode C: mkdir, chdir, extended open, duplicate, commit and close', {skip,timeout:45000},async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf-live-'));
  t.after(()=>rmSync(directory,{force:true,recursive:true}));
  // test/shared.S
  writeFileSync(join(directory,'PROBE.COM'),Buffer.from('ba8c01b439cd217278b43bcd21727231d2be9f01b447cd217267813e9f01504c755fb8006cbb420031c9ba1100be9401cd21724d83f902754889c3b445cd21724089c5ba9c01b90200b440cd217232b468cd21722cb43ecd21722689ebba9e01b90100b440cd217218b8006acd217211b43ecd21720bbaf803b053eeb8004ccd21baf803b046eeb8014ccd21504c4159455253004f4e452e4441540042425300000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000','hex'));
  let text='';
  const machine=startTafDos({directory,shared:true,command:'PROBE.COM',drops:{}},b=>text+=b.toString());
  t.after(()=>machine.kill());
  assert.equal(await machine.done,null);
  assert.equal(text,'S');
  assert.equal(readFileSync(join(directory,'PLAYERS','ONE.DAT'),'ascii'),'BBS');
});

test('FreeDOS EXEC shares inherited positions, respects private opens and keeps the parent handle alive', {skip,timeout:45000},async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf-exec-'));
  t.after(()=>rmSync(directory,{force:true,recursive:true}));
  // test/shared-exec.S
  writeFileSync(join(directory,'PARENT.COM'),Buffer.from('fabcf00ffbbb0001b44acd21725dba780131c9b43ccd217252a39d01ba7801b8823dcd217245a39f018c1e92018c1e96018c1e9a01ba8101bb8e01b8004bcd217229b44dcd2185c075218b1e9d01ba7701b90100b440cd217211b43ecd21720bbaf803b059eeb8004ccd21baf803b046eeb8014ccd214142455845432e44415400433a5c4348494c442e434f4d0000009c0100005c0000006c00000004000000000d','hex'));
  writeFileSync(join(directory,'CHILD.COM'),Buffer.from('8b1e8100ba3501b90100b440cd21721ab43ecd2172148b1e8300b440cd21730a83f8067505b8004ccd21baf803b046eeb8014ccd214142','hex'));
  let text='';
  const machine=startTafDos({directory,shared:true,command:'PARENT.COM',drops:{}},b=>text+=b.toString());
  t.after(()=>machine.kill());
  assert.equal(await machine.done,null);
  assert.equal(text,'Y');
  assert.equal(readFileSync(join(directory,'EXEC.DAT'),'ascii'),'AB');
});

test('FreeCOM opens its redirected stdout on the shared drive and restores the caller stream', {skip,timeout:45000},async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf-shell-'));
  t.after(()=>rmSync(directory,{force:true,recursive:true}));
  writeFileSync(join(directory,'RUN.BAT'),'@echo off\r\necho saved>STATE.DAT\r\necho HI>COM1\r\n');
  let text='';
  const machine=startTafDos({directory,shared:true,command:'RUN.BAT',drops:{}},b=>text+=b.toString());
  t.after(()=>machine.kill());
  assert.equal(await machine.done,null);
  assert.equal(text,'HI\r\n');
  assert.equal(readFileSync(join(directory,'STATE.DAT'),'ascii'),'saved\r\n');
});

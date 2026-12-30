import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {sdkDemo} from '../examples/sdk/demo.js';

const source=name=>readFileSync(new URL('../examples/sdk/'+name,import.meta.url),'utf8');

test('the guest SDK names the same 20 calls and eight statuses in all four languages',()=>{
  const calls='PERMISSIONS IDENTITY TIME ONLINE SEND RECEIVE GET PUT NOTIFY SCORE LEADER AWARD ACHIEVEMENTS BITMAP AUDIO LINK NET SESSION CLIP_GET CLIP_SET'.split(' ');
  const statuses='OK UNKNOWN DENIED INVALID TOO_SMALL UNAVAILABLE LIMIT FAILED'.split(' ');
  const defs=[
    ...calls.map((name,i)=>[name,0xd601+i]),
    ...statuses.map((name,i)=>[name,i]),
    ['SIGNATURE',0x4154],['VERSION',0x100],['MAX_IN',8196],['MAX_OUT',1024]
  ];
  for (const [file,pattern] of [
    ['TAF.INC',/^\.equ\s+(\w+),\s*([0-9A-Fx]+)$/gim],
    ['TAF.H',/^#define\s+(\w+)[ \t]+([0-9A-Fx]+)u$/gim],
    ['TAF.PAS',/^\s*(\w+)\s*=\s*(\$?[0-9A-F]+);$/gim],
    ['TAF.BI',/^CONST\s+(\w+)\s*=\s*((?:&H)?[0-9A-F]+)$/gim],
  ]) {
    const symbols=new Map([...source(file).matchAll(pattern)].map(([,key,value])=>
      [key.toUpperCase().replaceAll('_',''),Number(value.replace(/^(?:\$|&H)/i,'0x'))]));
    for (const [name,id] of defs) assert.equal(symbols.get('TAF'+name.replaceAll('_','')),id,file+' '+name);
  }
});

test('the exported DOS quick start fits an 80-column CP437 reader',()=>{
  const readme=source('README.TXT');
  assert.doesNotMatch(readme,/[^\r\n -~]/);
  for (const line of readme.split(/\r?\n/)) assert.ok(line.length<=78,line);
  assert.ok(sdkDemo.length>0 && sdkDemo.length<65536-256-2048);
  assert.ok(sdkDemo.includes('TAF-DOS'));
});

const supported=process.platform==='linux' && process.arch==='x64' &&
  ['as','ld'].every(name=>spawnSync(name,['--version']).status===0);
test('GNU binutils rebuild the guest status command byte for byte',
  {skip:!supported && 'Requires Linux x86 binutils'},()=>{
    const file=fileURLToPath(new URL('../scripts/sdk-build.mjs',import.meta.url));
    execFileSync(process.execPath,[file,'--check']);
  });

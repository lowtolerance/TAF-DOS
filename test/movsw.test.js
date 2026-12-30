import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accelerateOverlayMoves } from '../src/movsw.js';

function fixture(words,offset) {
  const mem8=new Uint8Array(0xa0000);
  for (let i=0;i<words*2;i++) mem8[0x40000+i]=(i*17+(i>>8))&255;
  mem8.set([0xf3,0xa5],0x20000);
  const dirty=[];
  const cpu={
    mem8,dirty,reg32:new Int32Array(8),segment_offsets:[0x40000+offset,0,0,0x40000],
    instruction_pointer:[0x20002],protected_mode:[0],cr:[0],get_eflags:()=>0x402,
    jit_imports:{movsw_rep:(w,s)=>[w,s]},
    jit_dirty_cache:(a,b)=>dirty.push([a,b]),
  };
  cpu.reg32[1]=0x12340000|words;
  cpu.reg32[6]=cpu.reg32[7]=0xabcd0000|(words*2-2);
  accelerateOverlayMoves(cpu);
  return cpu;
}

test('overlay copy matches descending word loop and preserves upper registers',()=>{
  for (const [n,delta] of [[0x6655,0x3b70],[0x77e7,0x1850],[512,16],[32767,65536]]) {
    const cpu=fixture(n,delta), expected=cpu.mem8.slice();
    const src=0x40000,dest=src+delta;
    for (let i=2*n-2;i>=0;i-=2) {
      expected[dest+i]=expected[src+i];
      expected[dest+i+1]=expected[src+i+1];
    }
    cpu.jit_imports.movsw_rep(0,3);
    assert.deepEqual(cpu.mem8,expected);
    assert.deepEqual(cpu.dirty,[[dest,dest+n*2]]);
    assert.equal(cpu.reg32[1],0x12340000);
    for (const index of [6,7]) assert.equal(cpu.reg32[index]>>>0,0xabcdfffe);
  }
});

test('unsupported operations stay on the original v86 path',()=>{
  for (const change of [
    c=>{c.get_eflags=()=>0;}, c=>{c.protected_mode[0]=1;}, c=>{c.cr[0]=0x80000000;},
    c=>{c.segment_offsets[0]=0x30000;}, c=>{c.segment_offsets[0]=0x9fff0;},
    c=>{c.reg32[7]--;}, c=>{c.reg32[1]=0;}, c=>{c.mem8[0x20001]=0xa4;},
    c=>{c.get_eflags=()=>0x500;},
  ]) {
    const cpu=fixture(1024,16);
    change(cpu);
    assert.deepEqual(cpu.jit_imports.movsw_rep(0,3),[0,3]);
    assert.deepEqual(cpu.dirty,[]);
  }
  const cpu=fixture(1024,16);
  assert.deepEqual(cpu.jit_imports.movsw_rep(1,3),[1,3]);
  assert.deepEqual(cpu.jit_imports.movsw_rep(0,2),[0,2]);
});

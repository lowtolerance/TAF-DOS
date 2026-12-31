import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { installAudio } from '../src/audio.js';
import { installOpl } from '../src/audio-opl.js';
import { startTafDos } from '../src/index.js';
import { audioProbe } from './audio.js';

function analyze(bytes) {
  assert.ok(Buffer.isBuffer(bytes));
  assert.equal(bytes.length,882);
  const values=Array.from({length:441},(_,i)=>bytes.readInt16LE(2*i));
  const crossings=values.filter((x,i)=>x>0 && values[i-1]<=0).length;
  const distinct=new Set(values).size;
  const repeated=values.filter((x,i)=>x===values[i-1]).length;
  return {crossings,distinct,repeated,peak:Math.max(...values)};
}

async function probe(t,options) {
  const directory=mkdtempSync(join(tmpdir(),'taf-audio-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:4}));
  writeFileSync(join(directory,'AUDIO.COM'),audioProbe);
  let text='';
  const pcm=[];
  const job=startTafDos({directory,warmBoot:true,command:'AUDIO.COM',...options,
    onAudio:b=>pcm.push(b)},b=>text+=b.toString('latin1'));
  t.after(()=>job.kill());
  assert.equal(await job.done,null);
  assert.equal(job.exitCode,0);
  return {text,pcm};
}

test('FreeDOS drives the PIT, detects AdLib and completes Sound Blaster direct and DMA playback',
  {timeout:30000},async t=>{
    const {text,pcm}=await probe(t,{sound:true,before:['echo %BLASTER%>COM1']});
    assert.equal(text,'A220 I5 D1 H5 P330 T6\r\nPFDS!');
    // Identify complete frames by shape and frequency, independent of how
    // COM1 bytes and PCM callbacks interleave at device transitions.
    const frames=pcm.map(analyze);
    assert.ok(frames.some(f=>f.distinct===2 && f.crossings>=19 && f.crossings<=21),'speaker');
    assert.ok(frames.some(f=>f.distinct>80 && f.crossings>=7 && f.crossings<=9),'FM carrier');
    assert.ok(frames.some(f=>f.distinct===2 && f.crossings>=26 && f.crossings<=29),'direct DAC');
    assert.ok(frames.some(f=>f.distinct>200 && f.repeated>=219 && f.crossings<=1),'DMA at half rate');
  });

test('shared workers carry PCM separately from COM1 and the default path stays silent',
  {timeout:30000},async t=>{
    const audible=await probe(t,{command:'AUDIO.COM P',shared:true,sound:true});
    assert.equal(audible.text,'P!');
    assert.ok(audible.pcm.some(bytes=>analyze(bytes).peak>0));
    const quiet=await probe(t,{command:'AUDIO.COM P'});
    assert.equal(quiet.text,'P!');
    assert.deepEqual(quiet.pcm,[]);
  });

// A controlled clock for very short signals and deliberately stalled hosts.
function fixture(t) {
  const ports=Array.from({length:1024},()=>({read8:()=>0x30,write8(){},write16(){}}));
  const pit={counter_mode:[0,0,3],counter_reload:[0,0,1193]};
  const sb16={mixer_registers:new Uint8Array(256).fill(255),dac_buffers:[[]],sampling_rate:22050,
    dma:{channel_count:new Uint16Array(8)},dma_channel:1,dma_bytes_block:1024};
  const events=new EventEmitter(), bus={send:()=>{}};
  const vm={v86:{cpu:{io:{ports},devices:{pit,sb16}}},bus,
    add_listener:events.on.bind(events),remove_listener:events.off.bind(events)};
  const saved=[ports[0x61].read8,ports[0x388].write8,ports[0x220].write16,ports[0x226].write8];
  let time=0;
  const pcm=[];
  const dispose=installAudio(vm,bytes=>pcm.push(bytes),()=>time);
  t.after(dispose);
  return {ports,events,bus,sb16,pcm,dispose,saved,advance:ms=>time+=ms};
}

test('speaker requires both enable bits, preserves port status and retains short beeps',t=>{
  const {ports,advance,dispose,pcm}=fixture(t);
  const gate=ports[0x61];
  gate.write8(1);
  assert.equal(gate.read8(),0x31);
  advance(20);
  gate.write8(3);
  advance(5);
  gate.write8(2);
  advance(15);
  dispose();
  assert.equal(pcm.length,1);
  assert.equal(pcm[0].readInt16LE(0),4915);
  assert.ok(pcm[0].subarray(220).every(b=>!b));
});

test('OPL3 bank, SB aliases, word writes, timer mask, status and reset are per guest',t=>{
  const {ports,pcm,advance,dispose}=fixture(t);
  const other=fixture(t);
  const fm=(reg,val)=>ports[reg>255?0x222:0x228].write16((val<<8)|(reg&255));
  fm(3,255);
  fm(4,2);
  advance(0.4);
  assert.equal(ports[0x388].read8(),0xa0);
  assert.equal(other.ports[0x388].read8(),0);
  fm(4,0x22);
  advance(1);
  assert.equal(ports[0x220].read8(),0);
  fm(4,0x80);
  fm(0x105,1);
  fm(0x1c0,0x10);
  fm(0x123,0x21);
  fm(0x143,0);
  fm(0x163,0xf0);
  fm(0x183,0x0f);
  fm(0x1b0,0x32);
  advance(20);
  dispose();
  assert.ok(pcm.some(frame=>analyze(frame).distinct>80));
  assert.deepEqual(other.pcm,[]);
});

test('a stalled host gets at most three catch-up frames and teardown removes every hook',t=>{
  const {ports,advance,pcm,saved,events,dispose}=fixture(t);
  ports[0x61].write8(3);
  advance(60000);
  ports[0x61].write8(0);
  assert.equal(pcm.length,3);
  dispose();
  dispose();
  assert.equal(events.eventNames().length,0);
  assert.deepEqual([ports[0x61].read8,ports[0x388].write8,ports[0x220].write16,ports[0x226].write8],saved);
});

test('DAC requests are bounded even for tiny auto-init blocks, stereo is mixed and peaks saturate',t=>{
  const {ports,advance,bus,events,sb16,pcm,dispose}=fixture(t);
  let pulls=0;
  sb16.dma_bytes_left=1;
  bus.send=event=>{
    assert.equal(event,'dac-request-data');
    pulls++;
    events.emit('dac-send-data',[[1],[pulls===2?-1:1]]);
  };
  ports[0x61].write8(3);
  events.emit('dac-enable');
  advance(20);
  dispose();
  assert.equal(pulls,128);
  assert.equal(pcm[0].readInt16LE(0),32767);
  assert.equal(pcm[0].readInt16LE(2),4915);
});

test('An FM listener sees register writes in order, and not the timer registers', () => {
  const seen=[], ports=new Map();
  installOpl((port,key,fn)=>ports.set(port+key,fn),()=>{},()=>0,22050,441,(reg,value)=>seen.push([reg,value]));
  const write=(port,reg,value)=>{ ports.get(port+'write8')(reg); ports.get(port+1+'write8')(value); };
  write(0x388,0x20,0x01);
  write(0x388,0x04,0x60);
  write(0x38a,0xb0,0x31);
  ports.get(0x388+'write16')(0x3f43);
  assert.deepEqual(seen,[[0x20,1],[0x1b0,0x31],[0x43,0x3f]]);
});

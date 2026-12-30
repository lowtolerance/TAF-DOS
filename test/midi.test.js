import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { V86 } from 'v86';
import { installAudio } from '../src/audio.js';
import { startTafDos } from '../src/index.js';
import { midiProbe } from './midi.js';

function signal(pcm) {
  assert.equal(pcm.length,882);
  const samples=Array.from({length:441},(_,i)=>pcm.readInt16LE(i*2));
  const crossings=samples.filter((s,i)=>s>0 && samples[i-1]<=0).length;
  return {crossings,peak:Math.max(...samples)};
}

// Run a real v86 bus with a controlled mixer clock, no ROM or music files.
async function device(t) {
  const vm=new V86({
    wasm_path:fileURLToPath(new URL('v86.wasm',import.meta.resolve('v86'))),
    memory_size:8*1024**2,autostart:false,disable_jit:true,disable_keyboard:true,
    disable_mouse:true,disable_speaker:true,net_device:{type:'none'},acpi:false,
  });
  await new Promise(resolve=>vm.add_listener('emulator-loaded',resolve));
  const {io,devices:{sb16}}=vm.v86.cpu;
  const original={...io.ports[0x330]};
  let clock=0;
  const frames=[];
  const dispose=installAudio(vm,pcm=>frames.push(pcm),()=>clock);
  t.after(async()=>{dispose(); await vm.destroy();});
  const status=()=>io.port_read8(0x331);
  const data=(...bytes)=>bytes.forEach(b=>io.port_write8(0x330,b));
  function command(b) {
    io.port_write8(0x331,b);
    assert.equal(status(),0);
    assert.equal(io.port_read8(0x330),0xfe);
    assert.equal(status(),0x80);
  }
  // A harmless controller write advances the mixer up to the current clock.
  function step(ms=20) {
    clock+=ms;
    data(0xbf,1,0);
  }
  return {io,sb16,original,frames,command,data,step,status,dispose};
}

test('MPU UART ACK, isolated sessions, sustain, realtime and running status',async t=>{
  const {io,original,frames,command,data,step,dispose}=await device(t);
  const other=await device(t);
  command(0xff);
  data(0x90,69,127);
  step();
  assert.equal(frames.length,0);
  command(0x3f);
  data(0xc0,0,0x90,69,0xf8,127,0xb0,64,127,0x90,69,0,69,0xf8,0);
  step();
  assert.ok(signal(frames[0]).peak>500);
  assert.ok([8,9].includes(signal(frames[0]).crossings));
  assert.deepEqual(other.frames,[]);
  assert.equal(other.status(),0x80);
  data(0xb0,64,0);
  for (let i=0;i<6;i++) step();
  assert.ok(signal(frames[1]).peak>signal(frames[2]).peak);
  const size=frames.length;
  step();
  assert.equal(frames.length,size);
  dispose();
  for (const name of ['read8','write8','read16','write16']) assert.equal(io.ports[0x330][name],original[name]);
});

test('MIDI gain, bend, drum decay, silence and bounded malformed traffic',async t=>{
  const {io,sb16,frames,command,data,step}=await device(t);
  io.port_write16(0x330,0x3f00);
  assert.equal(io.port_read16(0x330),0x80fe);
  data(0x90,69,0xf0);
  for (let n=0;n<8192;n++) data(127);
  data(0xf7,69,127);
  step();
  assert.equal(frames.length,0);
  data(0xc0,16,0x90,69,127);
  step();
  const peak=signal(frames.at(-1)).peak;
  data(0xb0,7,50,11,64);
  step();
  assert.ok(signal(frames.at(-1)).peak<peak/3);
  data(0xe0,127,127);
  step();
  assert.ok(signal(frames.at(-1)).crossings>=9);
  sb16.mixer_registers.fill(0,0x34,0x36);
  step();
  assert.equal(frames.length,3);
  sb16.mixer_registers.fill(192,0x34,0x36);
  data(0xb0,120,0);
  step();
  assert.equal(frames.length,3);
  data(0x99,42,127);
  step();
  assert.equal(frames.length,4);
  for (let n=0;n<8;n++) step(60);
  const idle=frames.length;
  step(60);
  assert.equal(frames.length,idle);
  for (let n=0;n<256;n++) data(0x90,69,127);
  step();
  assert.equal(frames.length,idle+1);
  command(0xff);
  step();
  assert.equal(frames.length,idle+1);
});

test('simultaneous PC speaker and MPU output share one clock and PCM frame',async t=>{
  const {io,data,command,step,frames}=await device(t);
  // Program PIT channel 2, mode 3 and a nominal 1 kHz test carrier.
  io.port_write8(0x43,0xb6);
  io.port_write8(0x42,1193&255);
  io.port_write8(0x42,1193>>8);
  io.port_write8(0x61,3);
  command(0x3f);
  data(0x90,69,127);
  step();
  assert.equal(frames.length,1);
  assert.ok(signal(frames[0]).peak>5400);
  assert.equal(signal(frames[0]).crossings,19);
  data(0xb0,120,0);
  step();
  io.port_write8(0x61,0);
  assert.equal(frames.length,2);
  assert.equal(signal(frames[1]).peak,4915);
});

test('FreeDOS UART poll and tone reach the host PCM callback separately from COM1',{timeout:30000},async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf-midi-'));
  writeFileSync(join(directory,'MIDI.COM'),midiProbe);
  let serial='';
  const frames=[];
  const guest=startTafDos({directory,command:'MIDI.COM',sound:true,warmBoot:true,
    onAudio:pcm=>frames.push(signal(pcm))},bytes=>serial+=bytes.toString('latin1'));
  const deadline=setTimeout(()=>guest.kill(),25000);
  t.after(async()=>{
    clearTimeout(deadline);
    guest.kill();
    await guest.done;
    rmSync(directory,{recursive:true,force:true,maxRetries:4});
  });
  assert.equal(await guest.done,null);
  assert.equal(serial,'M');
  assert.ok(frames.some(f=>f.peak>500 && [8,9].includes(f.crossings)));
});

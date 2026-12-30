// Runs the resident driver on v86 with the real BIOS. No DOS image is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { V86 } from 'v86';
import { asset } from '../src/assets.js';
import { startTafDos } from '../src/index.js';
import { installVideo } from '../src/video.js';
import { idleKeysDriver, installKeyIdle } from '../src/idle-keys.js';
import { idleKeysProbe } from './idle-keys.js';

const skip=!existsSync(new URL('../assets/seabios.bin',import.meta.url)) && !process.env.TAF_DOS_REQUIRE_SOURCE
  ? 'Provision the BIOS files to run the idle probe' : false;
const image=name=>({buffer:Uint8Array.from(asset(name)).buffer});

async function run(t,mode,{host=true}={}) {
  const floppy=Buffer.alloc(1474560);
  idleKeysProbe.copy(floppy);
  floppy[509]=mode;
  idleKeysDriver.copy(floppy,512);
  const vm=new V86({
    wasm_path:fileURLToPath(new URL('v86.wasm',import.meta.resolve('v86'))),
    bios:image('seabios.bin'),vga_bios:image('vgabios.bin'),
    fda:{buffer:Uint8Array.from(floppy).buffer},boot_order:0x321,fastboot:true,memory_size:16*1024**2,
    vga_memory_size:8*1024**2,net_device:{type:'none'},disable_mouse:true,disable_speaker:true,
    acpi:false,uart1:true,autostart:false,
  });
  await new Promise(resolve=>vm.add_listener('emulator-loaded',resolve));
  const seen=[];
  let wake;
  vm.add_listener('serial0-output-byte',b=>{seen.push(b);wake?.();});
  const next=async n=>{
    const deadline=Date.now()+15000;
    while (seen.length<n) {
      assert.ok(Date.now()<deadline,'guest stopped responding');
      await Promise.race([new Promise(r=>{wake=r;}),delay(200)]);
    }
  };
  let display, asked=0, slept=0;
  display=installVideo(vm,15,()=>display.handle({videoAck:true}));
  if (host) installKeyIdle(vm.v86.cpu,()=>display.quiet());
  const port=vm.v86.cpu.io.ports[0x50a], read=port.read8;
  port.read8=function(address) {
    const answer=read.call(this,address);
    asked++;
    if (answer===1) slept++;
    return answer;
  };
  t.after(async()=>{display.stop();await vm.stop();await vm.destroy();});
  await vm.run();
  await next(1);
  assert.equal(seen[0],33);
  display.start();
  await delay(1200);
  asked=slept=0;
  const before=process.cpuUsage(), start=performance.now();
  await delay(1000);
  const used=process.cpuUsage(before);
  const load=(used.user+used.system)/1000/(performance.now()-start);
  const counts={asked,slept,load};
  for (const [scan,char] of [[0x1e,97],[0x30,98],[0x2e,99]]) {
    const n=seen.length+1;
    vm.keyboard_send_scancodes([scan,scan|128]);
    await next(n);
    assert.equal(seen.at(-1),char);
    await delay(130);
  }
  t.diagnostic(JSON.stringify(counts));
  return counts;
}

test('empty key checks on a still screen sleep between clock ticks, and no key is lost',{skip,timeout:45000},async t=>{
  const {asked,slept}=await run(t,0);
  assert.ok(slept>=5,'guest never slept');
  // One wake per 18.2 Hz tick, each followed by at most a few questions.
  assert.ok(asked<200,'guest kept spinning');
});
test('a program that draws between key checks is never put to sleep',{skip,timeout:45000},async t=>{
  const {asked,slept}=await run(t,1);
  assert.ok(asked>0);
  assert.equal(slept,0);
});
test('a program that computes between key checks is never put to sleep',{skip,timeout:45000},async t=>{
  assert.equal((await run(t,2)).slept,0);
});
test('key checks with interrupts disabled never halt the guest',{skip,timeout:45000},async t=>{
  assert.equal((await run(t,3)).asked,0);
});
test('the resident driver spins as before if the host does not answer',{skip,timeout:45000},async t=>{
  const {asked,slept}=await run(t,0,{host:false});
  assert.ok(asked>0);
  assert.equal(slept,0);
});

test('key idling needs a local screen and a boolean switch',()=>{
  const profile={directory:'.',command:'X.COM'};
  assert.throws(()=>startTafDos({...profile,idleKeys:true}));
  assert.throws(()=>startTafDos({...profile,display:'vga',onFrame(){},idleKeys:1}));
  assert.ok(readFileSync(new URL('../src/idle-keys-driver.js',import.meta.url),'utf8').includes(idleKeysDriver.toString('base64')));
});

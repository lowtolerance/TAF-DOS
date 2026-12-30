import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { V86 } from 'v86';
import { startTafDos } from '../src/index.js';
import { padProbe } from './gamepad.js';
import { gamePort } from '../src/gameport.js';
import { inputFor } from '../src/video.js';

test('PC game port has live active-low buttons, two latched axes and isolated hooks',async t=>{
  const vm=new V86({
    wasm_path:fileURLToPath(new URL('v86.wasm',import.meta.resolve('v86'))),
    memory_size:8*1024**2,autostart:false,disable_jit:true,disable_keyboard:true,
    disable_mouse:true,disable_speaker:true,net_device:{type:'none'},acpi:false,
  });
  await new Promise(resolve=>vm.add_listener('emulator-loaded',resolve));
  t.after(()=>vm.destroy());
  const {cpu}=vm.v86,{io}=cpu;
  const original={...io.ports[0x201]};
  const pad=gamePort(cpu), read=()=>io.port_read8(0x201);
  assert.equal(read(),255);
  pad.update({x:-1,y:1,buttons:5});
  io.port_write8(0x201,0);
  assert.equal(read(),0xaf);
  pad.update({x:1,y:-1,buttons:10});
  assert.equal(read(),0x5f);
  pad.update({x:1.5,buttons:0});
  assert.equal(read(),0x5f);
  pad.release();
  assert.equal(read(),0xfc);
  pad.update({connected:false});
  assert.equal(read(),0xff);
  pad.dispose();
  assert.deepEqual(io.ports[0x201],original);
});

test('timer wraps and controller movement cannot change an ongoing conversion',()=>{
  const cpu={io:{ports:{513:{}}},instruction_counter:new Uint32Array([0xfffffffc])};
  const pad=gamePort(cpu), {read8,write8}=cpu.io.ports[513];
  pad.update({x:-1,y:1,buttons:3});
  write8();
  pad.update({x:1,y:-1,buttons:12});
  cpu.instruction_counter[0]+=400;
  assert.equal(read8(),0x3e);
  cpu.instruction_counter[0]+=2000;
  assert.equal(read8(),0x3c);
  write8();
  cpu.instruction_counter[0]+=400;
  assert.equal(read8(),0x3d);
});

test('keypad, right modifiers, repeat, blur, and PS/2 release',()=>{
  const calls=[];
  const input=inputFor({keyboard_send_scancodes:b=>calls.push(b),bus:{send:(...args)=>calls.push(args)}});
  input.key({name:'rightctrl',down:true});
  input.key({name:'numpad1',down:true,ctrl:true});
  input.key({name:'numpad1',down:true,ctrl:true});
  input.key({name:'rightctrl',down:false});
  input.key({name:'numpadenter'});
  input.pointer({left:true});
  input.release();
  input.release();
  assert.deepEqual(calls,[[224,29],[79],[79],[224,157],[224,28,224,156],
    ['mouse-click',[true,false,false]],[207],['mouse-click',[false,false,false]]]);
});

test('FreeDOS program polls joystick axes and four buttons with IN and OUT at 201h',
  {timeout:30000},async t=>{
    const directory=mkdtempSync(join(tmpdir(),'taf-pad-'));
    t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:4}));
    writeFileSync(join(directory,'PAD.COM'),padProbe);
    let sent=false;
    const guest=startTafDos({directory,command:'PAD.COM',warmBoot:true,display:'vga',
      onFrame(frame) {
        if (sent || frame.mode!=='text' || !Buffer.from(frame.bytes).includes('PAD READY')) return;
        sent=true;
        guest.gamepad({x:-1,y:1,buttons:5});
        guest.key('enter');
      },
    });
    t.after(()=>guest.kill());
    assert.equal(await guest.done,null);
    assert.equal(guest.exitCode,0);
    assert.ok(sent);
  });

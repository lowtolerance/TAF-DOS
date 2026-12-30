import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTafDos, runMaintenance } from '../src/index.js';
import { inputFor } from '../src/video.js';
import { videoProbe } from './video.js';

test('keyboard holds modifiers across chords and bounds PS/2 motion',()=>{
  const calls=[];
  const input=inputFor({keyboard_send_scancodes:b=>calls.push(b),bus:{send:(...args)=>calls.push(args)}});
  input.key({name:'shift',down:true});
  input.key({name:'A',down:true});
  input.key({name:'a',down:false});
  input.key({name:'shift',down:false});
  input.key({name:'up',alt:true});
  input.key({name:'x',ctrl:true});
  input.pointer({dx:900,dy:80,wheel:-5,left:true,middle:true,right:false});
  assert.deepEqual(calls,[[42],[30],[158],[170],[56,224,72,224,200,184],[29,45,173,157],
    ['mouse-delta',[255,-80]],['mouse-click',[true,true,false]],['mouse-wheel',[-1,0]]]);
});

test('interactive devices and unbounded frame rates are refused for offline work',async()=>{
  const profile={command:'VIDEO.COM',directory:'.',display:'vga',onFrame(){}};
  assert.throws(()=>startTafDos({...profile,fps:31}));
  assert.throws(()=>startTafDos({...profile,onFrame:undefined}));
  await assert.rejects(runMaintenance(profile));
});

for (const warmBoot of [false,true]) test('FreeDOS '+(warmBoot?'shared warm':'private cold')+
    ' VGA text, custom glyph, graphics, inspection and BIOS keys', {timeout:45000},async t=>{
  const directory=mkdtempSync(join(tmpdir(),'taf-video-'));
  writeFileSync(join(directory,'VIDEO.COM'),videoProbe);
  const frames=[], previews=[];
  let stage=0;
  const guest=startTafDos({directory,command:'VIDEO.COM',display:'vga',warmBoot,shared:warmBoot,
    onFrame(frame) {
      if (stage===0 && frame.bytes?.[0]===88 && frame.bytes[1]===27) {
        frames.push(frame);
        stage++;
        previews.push(guest.inspect().then(rows=>{guest.key('A');return rows;}));
      } else if (stage===1 && frame.rgba?.[0] && frame.rgba.at(-2)) {
        frames.push(frame);
        stage++;
        guest.setFPS(10);
        previews.push(guest.inspect().then(rows=>{guest.key('up');return rows;}));
      } else if (stage===2 && frame.font?.a[88*32]===165) {
        frames.push(frame);
        stage++;
        guest.key('enter');
      }
    }});
  const timer=setTimeout(()=>guest.kill(),35000);
  t.after(async()=>{clearTimeout(timer);guest.kill();await guest.done;rmSync(directory,{recursive:true,force:true,maxRetries:4});});
  assert.equal(await guest.inspect(),null);
  assert.equal(await guest.done,null);
  const [first,second,third]=frames;
  assert.equal(first.fg[0],0xffff57);
  assert.equal(first.bg[0],0xa8);
  assert.equal(second.width,320);
  assert.equal(second.height,200);
  assert.deepEqual([...second.rgba.subarray(0,4)],[168,0,0,255]);
  assert.deepEqual([...second.rgba.subarray(-4)],[0,0,168,255]);
  assert.equal(third.font.height,16);
  assert.equal(third.font.a[88*32+15],165);
  assert.match((await previews[0])[0],/^X←/);
  assert.match((await previews[1])[0],/320x200 graphics/);
  assert.equal(await guest.inspect(),null);
});

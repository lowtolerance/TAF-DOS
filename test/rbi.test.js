import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {dosStream} from '../src/rbi.js';
import {menuFrame} from './menu-fixture.js';

// Small transport double for sequencing. scripts/rbi-check.mjs exercises
// the actual encoder, engine, packet dictionary and real DOS process.
function stream(timeout) {
  const output=[],keys=[],frames=[],fallback=[];
  let paused=false;
  const impl={
    Encoder:class {frame(){return Buffer.of(1,2);}},
    repaint:()=>null,quantize:()=>[],
    terminal:{probe:'?',advertised:m=>m==='\x1bP>|Relay RBI1\x1b\\',
      setup:(_,images,id)=>'S'+id,end:id=>'E'+id,
      frame:(_,id,n,s)=>{frames.push(JSON.parse(s.bytes));return 'F'+id+':'+n;},
      reply:m=>{const hit=/^\x1b_([AN])(\d+)\x1b\\$/.exec(m);
        if(hit) return {type:hit[1]==='A'?'ready':'reset',session:Number(hit[2])};}}
  };
  const api=dosStream(impl,{write:data=>{output.push(data);return !paused;},timeout,
    ansi:(_,view)=>fallback.push(view.title),key:c=>keys.push(c)});
  return {api,output,keys,frames,fallback,pause:b=>{paused=b;}};
}
const show=(s,title)=>s.api.present(menuFrame(),{title,actions:[],secret:'never transmit'});
const hello=s=>{s.api.receive('\x1bP>|Rel');s.api.receive('ay RBI1\x1b\\');};
test('D42 split probe, ready gate, ordered backpressure, reset and stale receipt',()=>{
  const s=stream();
  try {
    show(s,'first');hello(s);s.api.receive('1');
    assert.deepEqual(s.keys,[]);
    assert.deepEqual(s.output,['?','S1']);
    s.pause(true);s.api.receive('\x1b_A1\x1b\\');
    show(s,'second');show(s,'latest');
    assert.equal(s.frames.length,1);
    s.pause(false);s.api.drain();
    s.api.receive('\x1b_N1\x1b\\\x1b_A1\x1b\\');
    assert.deepEqual(s.output,['?','S1','F1:1','F1:2','E1','S2']);
    s.api.receive('\x1b_A2\x1b\\2');
    assert.deepEqual(s.keys,['2']);
    assert.equal(s.output.at(-1),'F2:1');
    assert.deepEqual(s.frames.map(f=>f.title),['first','latest','latest']);
    assert.ok(!JSON.stringify(s.frames).includes('never transmit'));
  } finally {s.api.close();}
});
test('D42 missing advertisement or setup receipt retains ANSI and ignores late replies',async()=>{
  for(const offered of [false,true]) {
    const s=stream(10);
    try {
      show(s,'first');if(offered) hello(s);
      await wait(35);
      s.api.receive('\x1b_A1\x1b\\');show(s,'second');
      assert.deepEqual(s.fallback,['first','second']);
      assert.equal(s.frames.length,0);
    } finally {s.api.close();}
  }
});

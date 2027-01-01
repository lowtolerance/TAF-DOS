import test from 'node:test';
import assert from 'node:assert/strict';
import {dosAudio} from '../src/rbi-audio.js';
test('constant voice changes only at sample boundaries and restarts after reset',()=>{
  const a=dosAudio(),b=Buffer.alloc(882);
  b.writeInt16LE(-32768,0);b.writeInt16LE(32767,2);
  a.push(b);
  assert.deepEqual(a.frame(),{total:441,events:[[0,0,1,0],[1,0,1,255],[2,0,1,128]]});
  assert.deepEqual(a.frame(),{total:0,events:[]});
  const tone=Buffer.alloc(882,255);
  a.push(tone);a.frame();a.push(tone);
  assert.deepEqual(a.frame().events,[]);
  a.reset();a.push(tone);
  assert.deepEqual(a.frame().events,[[0,0,1,127]]);
});
test('backlog is limited to 120 ms with oldest audio discarded',()=>{
  const a=dosAudio();
  assert.throws(()=>a.push(Buffer.alloc(2)),RangeError);
  a.push(Buffer.alloc(882,255));
  for(let i=0;i<6;i++)a.push(Buffer.alloc(882));
  assert.deepEqual(a.frame(),{total:2646,events:[]});
});

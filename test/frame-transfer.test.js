import test from 'node:test';
import assert from 'node:assert/strict';
import {compactFrame,expandFrame} from '../src/frame-transfer.js';

function surface(make) {
  const indices=make(64000),palette=make(768),rgba=make(indices.length*4);
  for(let i=0;i<768;i++) palette[i]=i%127;
  for(let i=0;i<indices.length;i++){
    const index=indices[i]=i%256;
    rgba.set(palette.subarray(index*3,index*3+3),i*4);
    rgba[i*4+3]=255;
  }
  return {mode:'graphics',width:320,height:200,indices,palette,rgba};
}

for (const [kind,make] of [['worker',n=>new Uint8Array(n)],['process',n=>Buffer.alloc(n)]]) {
  test(kind+' sends identical indexed colors without a second per-pixel plane',()=>{
    const frame=surface(make);
    const packed=compactFrame(frame);
    assert.ok(!Object.hasOwn(packed,'rgba'));
    assert.equal(packed.indices.length+packed.palette.length,64768);
    const restored=expandFrame(packed);
    assert.deepEqual(restored,frame);
    assert.notEqual(restored.rgba.buffer,frame.rgba.buffer);
    assert.equal(frame.indices[127],127);
    assert.deepEqual([...restored.rgba.slice(0,4)],[...restored.rgba.slice(127*4,128*4)]);
    restored.rgba.fill(0);
    assert.equal(frame.rgba[3],255);
  });
}
test('inconsistent palette, alpha or non-indexed frames keep original bytes',()=>{
  const frame=surface(n=>Buffer.alloc(n));
  for (const mismatch of [0,3,frame.rgba.length-1]) {
    frame.rgba[mismatch]^=1;
    assert.equal(compactFrame(frame),frame);
    assert.equal(expandFrame(frame),frame);
    frame.rgba[mismatch]^=1;
  }
  frame.palette[0]^=1;
  assert.equal(compactFrame(frame),frame);
  for(const other of [{mode:'text',bytes:Buffer.alloc(2)},{mode:'graphics',rgba:frame.rgba}])
    assert.equal(expandFrame(compactFrame(other)),other);
});

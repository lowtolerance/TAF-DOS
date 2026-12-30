import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {pixelsFor} from '../src/dos-render.mjs';

export function verifyKitty(wire,display,frame) {
  const source=pixelsFor(frame);
  assert.equal(display.present(source),'kitty');
  const data=Buffer.concat(wire.take()).toString('ascii');
  const chunks=[...data.matchAll(/\x1b_G([^;]+);([0-9A-Za-z+/=]+)\x1b\\/g)];
  assert.ok(chunks.length);
  assert.ok(chunks[0][1].includes('f=24,o=z,s='+source.width+',v='+source.height+','));
  for (let i=0;i<chunks.length;i++)
    assert.ok(chunks[i][1].endsWith('m='+Number(i+1<chunks.length)));
  const bytes=inflateSync(Buffer.from(chunks.map(m=>m[2]).join(''),'base64'),{maxOutputLength:3*524288});
  assert.equal(bytes.length,3*source.pixels.length);
  for (let i=0;i<source.pixels.length;i++) {
    const p=source.pixels[i];
    if (bytes[3*i]!==Math.floor((p>>11)*255/31) ||
        bytes[3*i+1]!==Math.floor((p>>5&63)*255/63) ||
        bytes[3*i+2]!==Math.floor((p&31)*255/31)) assert.fail('Kitty pixel mismatch at '+i);
  }
  assert.ok(new Set(source.pixels).size>1);
  display.release();
  assert.match(Buffer.concat(wire.take()).toString('ascii'),/\x1b_Ga=d,/);
  return source.pixels.length;
}

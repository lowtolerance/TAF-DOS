import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFloppy, readDosFile } from '../src/floppy.js';

// Synthetic disk with a fragmented kernel, an installer and a nested command interpreter.
function template() {
  const b = Buffer.alloc(1474560);
  b.write('000201010002e000400bf0090012000200', 11, 'hex');
  b.write('55aaf0ffff', 510, 'hex');
  b.write('07f0ffffffffffffff', 515, 'hex'); // 2 -> 7, clusters 3..7 terminate
  b.copy(b, 5120, 512, 5120);
  function entry(at, name, cluster, length) {
    b.write(name, at);
    b[at + 11] = length ? 0x20 : 0x10;
    b.writeUInt16LE(cluster, at + 26);
    b.writeUInt32LE(length, at + 28);
  }
  const root = 19 * 512;
  entry(root, 'KERNEL  SYS', 2, 513);
  entry(root + 32, 'FREEDOS    ', 3, 0);
  entry(root + 64, 'SETUP   BAT', 6, 9);
  entry(34 * 512, 'BIN        ', 4, 0);
  entry(35 * 512, 'COMMAND COM', 5, 5);
  b.fill(65, 33 * 512, 34 * 512);
  b.write('shell', 36 * 512);
  b.write('installer', 37 * 512);
  b.write('Z', 38 * 512);
  return b;
}

test('boot code, system files, private data and both FAT copies', () => {
  const src = template(), before = Buffer.from(src);
  const data = Buffer.alloc(1537, 0xcd);
  const out = makeFloppy(src, { 'DOOR.SYS': data, 'RUN.BAT': Buffer.alloc(0) });
  assert.deepEqual(src, before);
  assert.equal(out.length, src.length);
  assert.deepEqual(out.subarray(0, 512), src.subarray(0, 512));
  assert.deepEqual(out.subarray(512, 5120), out.subarray(5120, 9728));
  assert.equal(readDosFile(out, 'KERNEL.SYS').toString(), 'A'.repeat(512) + 'Z');
  assert.equal(readDosFile(out, 'COMMAND.COM').toString(), 'shell');
  assert.deepEqual(readDosFile(out, 'DOOR.SYS'), data);
  assert.equal(readDosFile(out, 'RUN.BAT').length, 0);
  assert.equal(out.includes('installer'), false);
  assert.throws(() => readDosFile(makeFloppy(out, {}), 'DOOR.SYS'), /Missing/);
});

test('invalid names, reserved files, unsupported types and overflow are rejected', () => {
  const b = template();
  for (const name of ['COMMAND.COM', 'KERNEL.SYS', 'A/B', '..', 'FOO.BAT.EXE',
    'TOOLONG12.EXE', 'a.bat', 'NUL.TXT', 'A\0', 'COM1']) {
    assert.throws(() => makeFloppy(b, { [name]: Buffer.alloc(0) }), /filename/);
  }
  assert.throws(() => makeFloppy(b, { FILE: 'not bytes' }), /bytes/);
  assert.throws(() => makeFloppy(b, { FILE: b }), /full/);
  const many = Array.from({ length: 223 }, (_, i) => [String(i), Buffer.alloc(0)]);
  assert.throws(() => makeFloppy(b, Object.fromEntries(many)), /full/);
});

test('a corrupt template fails closed', () => {
  assert.throws(() => makeFloppy(Buffer.alloc(1), {}), /1.44/);
  assert.throws(() => makeFloppy(Buffer.alloc(1474560), {}), /FAT12/);
  const b = template();
  b[515] = 2; // cluster loop
  assert.throws(() => makeFloppy(b, {}), /chain/);
  b[515] = 0;
  assert.throws(() => makeFloppy(b, {}), /chain/);
});

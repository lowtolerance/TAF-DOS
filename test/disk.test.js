import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDisk, readDisk } from '../src/disk.js';

const file = (path, size = 1) => ({ path, data: Buffer.alloc(size, 0xab) });
const compact = entries => makeDisk(entries, { small: true });
const FAT = 64 * 512, ROOT = FAT * 3;
const setLink = (disk, n, to) => {
  for (const start of [FAT, FAT * 2]) disk.writeUInt16LE(to, start + 2 * n);
};

test('both disk sizes preserve 8.3 folders, empty files, binary data and DOS times', () => {
  const mtime = new Date(2026, 5, 8, 9, 10, 11);
  const entries = [
    { path: 'Save', data: null, mtime },
    { path: 'Save/EMPTY', data: null },
    file('Save/zero.dat', 0),
    ...Array.from({ length: 70 }, (_, i) => file('Save/File' + i, 2048 + i)),
    file('start.BAT', 6144),
  ];
  for (const small of [false, true]) {
    const disk = makeDisk(entries, { small });
    assert.equal(disk.readUInt16LE(510), 0xaa55);
    assert.equal(disk.readUInt32LE(454), 63);
    assert.equal(disk.readUInt32LE(458) + 63, disk.length / 512);
    const decoded = readDisk(disk.buffer);
    assert.deepEqual(decoded[0].mtime, new Date(2026, 5, 8, 9, 10, 10));
    assert.deepEqual(decoded.map(({ path, data }) => ({ path, data })),
      entries.map(({ path, data }) => ({ path: path.toUpperCase(), data })));
  }
});

test('reject unsafe, ambiguous and oversized imports', () => {
  for (const path of ['../GAME', '/ABS', 'C:/FILE', 'a//b', 'P/X.', 'A\\B', 'NUL.EXE', 'lpt1', 'conout$',
    'COM1.DAT', '0.1.2', 'TOOLONG99', 'GAME.DATA', 'A'.repeat(128), 'SUB/'.repeat(32) + 'X']) {
    assert.throws(() => compact([file(path)]), /name|path/, path);
  }
  assert.throws(() => compact([file('Node'), file('NODE')]), /duplicate/);
  assert.throws(() => compact([file('Node'), file('Node/1')]), /conflicting/);
  assert.throws(() => compact(Array.from({ length: 513 }, (_, i) => file('F' + i))), /root directory full/);
  assert.throws(() => compact([file('FULL', 9 << 20)]), /out of space/);
});

test('read noncontiguous chains and reject corrupt or overlapping allocation tables', () => {
  const disk = compact([file('A', 2049), file('B')]);
  const data = ROOT + 512 * 32;
  disk[data + 4096] = 0x42;
  setLink(disk, 2, 4);
  disk.writeUInt16LE(3, ROOT + 32 + 26);
  assert.equal(readDisk(disk)[0].data[2048], 0x42);
  setLink(disk, 2, 2);
  assert.throws(() => readDisk(disk), /cyclic/);
  setLink(disk, 2, 3);
  assert.throws(() => readDisk(disk), /shared/);
  setLink(disk, 2, 0xffff);
  assert.throws(() => readDisk(disk), /length mismatch/);
  disk.writeUInt16LE(0, FAT + 4);
  assert.throws(() => readDisk(disk), /inconsistent FAT/);
});

test('reject unsafe guest names, duplicate names, damaged folders and invalid disk layout', () => {
  const disk = compact([file('A'), file('B'), { path: 'C', data: null }]);
  for (const name of ['NUL     TXT', 'A/B        ', 'A       .AB', 'B          ']) {
    disk.write(name, ROOT);
    assert.throws(() => readDisk(disk), /name|duplicate/);
  }
  disk.write('A          ', ROOT);
  disk[ROOT + 512 * 32 + 4096] = 0x00;
  assert.throws(() => readDisk(disk), /directory link/);
  disk[510] = 0;
  assert.throws(() => readDisk(disk), /geometry/);
  assert.throws(() => readDisk(disk.subarray(0, 511)), /length/);
});

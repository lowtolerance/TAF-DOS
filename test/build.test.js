import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { formatFloppy, makeFloppy, readDosFile } from '../src/floppy.js';
import { sourceHashes } from '../src/source-hashes.js';

test('FAT12 source formatter creates two identical FATs with reproducible metadata', () => {
  const sector = Buffer.alloc(512);
  sector.write('000201010002e000400bf0090012000200', 11, 'hex');
  sector.write('55aa', 510, 'hex');
  const kernel = Buffer.alloc(4097, 0x32);
  const shell = Buffer.alloc(513, 0x8f);
  const disk = formatFloppy(sector, kernel, shell);
  assert.deepEqual(readDosFile(disk, 'KERNEL.SYS'), kernel);
  assert.deepEqual(readDosFile(disk, 'COMMAND.COM'), shell);
  assert.deepEqual(disk.subarray(512, 5120), disk.subarray(5120, 9728));
  assert.deepEqual(makeFloppy(disk, {}), disk);
  assert.throws(() => formatFloppy(sector, kernel, Buffer.alloc(0)), /Empty/);
  assert.throws(() => formatFloppy(sector.subarray(1), kernel, shell), /512/);
  assert.throws(() => formatFloppy(Buffer.alloc(512), kernel, shell), /FAT12/);
});

const asset = name => new URL('../assets/' + name, import.meta.url);
const installed = existsSync(asset('boot.img')) && readFileSync(asset('boot.img')).toString('ascii', 3, 11) === 'TAFDOS16';
test('source build contains only the compiled system pair and the matching XMS driver is available',
  { skip: !installed && !process.env.TAF_DOS_REQUIRE_SOURCE && 'source-built DOS assets absent' }, () => {
    for (const [name, sha] of Object.entries(sourceHashes)) {
      assert.equal(createHash('sha256').update(readFileSync(asset(name))).digest('hex'), sha);
    }
    const disk = readFileSync(asset('boot.img'));
    assert.deepEqual(makeFloppy(disk, {}), disk);
    assert.ok(readDosFile(disk,'KERNEL.SYS').includes('TAF-DOS 85888ad'));
    assert.ok(readDosFile(disk,'COMMAND.COM').includes('TAF-DOS 352c845'));
    assert.ok(readFileSync(asset('HIMEMX.EXE')).includes('HimemX 3.40 [bbaf6b8]'));
    const call = makeFloppy(disk, {'DOOR.SYS':Buffer.from('private')});
    assert.deepEqual(makeFloppy(call, {}), disk);
  });

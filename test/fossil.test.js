import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTafDos } from '../src/index.js';
import { fossilProbe } from './fossil.js';

test('FreeDOS INT 14h on COM1 handles CP437, blocking, ring wrap, flow control and carrier loss', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'taf-int14-'));
  writeFileSync(join(directory, 'PROBE.COM'), fossilProbe);
  const header = Buffer.from([0xdb, 0xb2, 0xb1, 0xb0]);
  const output = [];
  const guest = startTafDos({directory, drops:{}, command:'PROBE.COM', fossil:true, paceSerial:true}, bytes => {
    for (const b of bytes) {
      output.push(b);
      if (output.length === 4) guest.write(Buffer.from([0, 0xdb, 0xff, 0x7e]));
      if (b === 0x58) guest.write(Buffer.from([0x13,0x42]));
      if (b === 0x3e) guest.write(Buffer.from([0x11]));
      if (b === 0x52) guest.write(Buffer.from(Array.from({length:600}, (_,i) => i & 255)));
      if (b === 0x44) guest.drop();
    }
  });
  const timer = setTimeout(() => guest.kill(), 30000);
  t.after(async () => {
    clearTimeout(timer);
    guest.kill();
    await guest.done;
    rmSync(directory, {recursive:true,force:true});
  });
  const reason = await guest.done;
  assert.equal(reason, null, 'output=' + Buffer.from(output).toString('hex') + ', reason=' + reason);
  assert.deepEqual(Buffer.from(output), Buffer.concat([header, Buffer.from('X>PR\x13\x11DK')]));
});

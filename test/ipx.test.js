import test from 'node:test';
import assert from 'node:assert/strict';
import {installIpx} from '../src/ipx.js';

const regs = 0x1800, segment = 0x200, base = 0x2100, header = 0x5000, data = 0x6000;
const network = 0x01020304, socket = 0x4523;
function fixture(send = assert.fail) {
  const mem = Buffer.alloc(0x100000), cpu = {mem8:mem};
  let out;
  cpu.io = {register_write(port, device, byte, word, dword) {
    assert.equal(port, 0x510);
    out = dword;
  }};
  const {receive} = installIpx({v86:{cpu}}, {network, node:2, send});
  function call(bx, ptr = base, dx = socket) {
    mem.fill(0, regs, regs + 44);
    mem.writeUInt16LE(bx, regs+16);
    mem.writeUInt16LE(segment, regs+32);
    mem.writeUInt16LE(ptr - segment*16, regs+4);
    mem.writeUInt16LE(0x300, regs);
    mem.writeUInt16BE(dx, regs+20);
    out(regs);
    return mem[regs+28];
  }
  function ecb(ptr = base, length = 5, esr = false) {
    mem.fill(0, ptr, ptr+48);
    if (esr) mem.writeUInt32LE(0x02000400, ptr+4);
    mem.writeUInt16BE(socket, ptr+10);
    mem.writeUInt16LE(2, ptr+34);
    mem.writeUInt16LE(header, ptr+36);
    mem.writeUInt16LE(30, ptr+40);
    mem.writeUInt16LE(data, ptr+42);
    mem.writeUInt16LE(length, ptr+46);
  }
  return {cpu, mem, call, ecb, receive, out};
}

function packet(size=35) {
  const b = Buffer.alloc(size);
  b.writeUInt16BE(65535);
  b.writeUInt16BE(size, 2);
  b[5] = 4;
  b.writeUInt32BE(network, 6);
  b.writeUIntBE(2, 10, 6);
  b.writeUInt16BE(socket, 16);
  b.writeUInt32BE(network, 18);
  b.writeUIntBE(1, 22, 6);
  b.writeUInt16BE(0x7788, 28);
  b.fill(0xed, 30);
  return b;
}

test('IPX binds network-order sockets, bounds the table and resolves local targets', () => {
  const {mem, call} = fixture();
  assert.equal(call(0), 0);
  assert.equal(call(0), 0xff);
  const opened = new Set([socket]);
  for (let n=1; n<64; n++) {
    assert.equal(call(0,base,0), 0);
    const assigned = mem.readUInt16BE(regs+20);
    assert.ok(assigned >= 0x4000 && assigned <= 0x7fff);
    opened.add(assigned);
  }
  assert.equal(opened.size, 64);
  assert.equal(call(0,base,0), 0xfe);
  assert.equal(call(1), 0);
  assert.equal(call(0), 0);
  assert.equal(call(8), 0);
  assert.equal(mem.subarray(base,base+10).toString('hex'), '01020304000000000002');
  assert.equal(call(2), 0);
  assert.equal(mem.readUIntBE(0x2300,6), 2);
  assert.equal(mem.readUInt16LE(regs+24), 1);
  mem[base] ^= 128;
  assert.equal(call(2), 0xfa);
  mem.writeUInt16LE(0xabc1, 0x46c);
  call(11);
  assert.equal(mem.readUInt16LE(regs+28), 0xabc1);
  assert.equal(call(10), 0);
  assert.equal(call(0x1234), 0xff);
});

test('IPX stamps headers, gathers detached fragments and handles unavailable peers', () => {
  let sent, up = true;
  const {mem, ecb, call} = fixture(bytes => { sent = bytes; return up; });
  call(0);
  ecb(base,546);
  packet().copy(mem, header, 0, 30);
  mem.fill(0, header+6, header+10);
  mem.fill(0xff, header+10, header+16);
  mem.fill(0xee, data, data+546);
  assert.equal(call(3), 0);
  assert.equal(mem[base+9], 0);
  assert.equal(sent.length, 576);
  assert.equal(sent.readUInt16BE(2), 576);
  assert.equal(sent.readUInt32BE(6), network);
  assert.equal(sent.readUInt32BE(18), network);
  assert.equal(sent.readUIntBE(22, 6), 2);
  assert.equal(sent.readUInt16BE(28), socket);
  assert.deepEqual(mem.subarray(header,header+30), sent.subarray(0,30));
  mem[data] = 0;
  assert.equal(sent[30], 0xee);
  up = false;
  call(3);
  assert.equal(mem[base+9], 0xfe);
  ecb(base,547);
  assert.equal(call(3), 0xff);
  assert.equal(mem[base+9], 0xfd);
});

test('IPX matches only posted receives, delivers immediate addresses and drains each ESR once', () => {
  const {mem, ecb, call, receive} = fixture();
  call(0);
  assert.equal(receive(packet()), false);
  ecb(base,5,true);
  assert.equal(call(4), 0);
  assert.equal(call(4), 0xff);
  assert.equal(mem[base+8], 0xfe);
  for (const i of [0,2,6,10,16,18,22]) {
    const bad = packet();
    bad[i] ^= 1;
    assert.equal(receive(bad), false);
  }
  for (const bytes of [null, [1], Buffer.alloc(29), packet(577)]) assert.equal(receive(bytes), false);
  const b = packet();
  assert.equal(receive(b), true);
  assert.equal(mem.readUInt16LE(base+8), 0);
  assert.deepEqual(mem.subarray(header,header+30), b.subarray(0,30));
  assert.equal(mem.readUIntBE(base+28,6), 1);
  b.fill(0);
  assert.deepEqual(mem.subarray(data,data+5), Buffer.alloc(5,0xed));
  assert.equal(call(0xfffe), 0xff);
  assert.equal(mem.readUInt16LE(regs+32), segment);
  assert.equal(mem.readUInt16LE(regs+4), base - segment*16);
  assert.equal(call(0xfffe), 0);
  assert.equal(call(4), 0);
  const broadcast = packet();
  broadcast.fill(255,10,16);
  assert.equal(receive(broadcast), true);
  mem[base+4]++;
  assert.equal(call(0xfffe), 0, 'a changed ESR must never be called');
});

test('IPX listener limits, cancellation and socket close release the right ECBs', () => {
  const {mem, ecb, call, receive} = fixture();
  call(0);
  for (let n=0; n<65; n++) {
    const ptr = base + n*48;
    ecb(ptr);
    assert.equal(call(4,ptr), n < 64 ? 0 : 0xff);
  }
  assert.equal(call(6), 0);
  assert.equal(call(6), 0xff);
  assert.equal(mem[base+9], 0xfc);
  assert.equal(receive(packet()), true);
  assert.equal(mem.readUInt16LE(base+48+8), 0);
  assert.equal(call(1), 0);
  assert.equal(mem.readUInt16LE(base+96+8), 0xfc00);
  assert.equal(receive(packet()), false);
  assert.equal(call(4), 0xff);
});

test('IPX rejects out-of-bounds or overlapping guest pointers and stale receive fragments', () => {
  const {mem, ecb, call, cpu, out, receive} = fixture();
  for (const address of [0, -1, 2.5, 0x4ff, 0x9ffff, 0xa0000, 0xffffffff]) out(address);
  call(0);
  for (const [off, value] of [[34,0],[34,17],[36,regs],[36,base],[36,0x4ff],
    [38,0xa000],[40,29],[42,0xffff],[42,header],[46,0],[6,0xffff]]) {
    ecb();
    mem.writeUInt16LE(value,base+off);
    assert.equal(call(3), 0xff);
    assert.equal(call(4), 0xff);
  }
  ecb();
  assert.equal(call(4), 0);
  mem.writeUInt16LE(0x40,base+42);
  assert.equal(receive(packet()), false);
  assert.equal(mem[base+9], 0xfd);
  assert.equal(mem[0x40], 0);
  assert.equal(call(4), 0xff);
  ecb(base,4);
  assert.equal(call(4), 0);
  assert.equal(receive(packet()), false);
  assert.equal(mem[base+9], 0xfd);
  assert.equal(mem[header], 0);
  ecb();
  assert.equal(call(4), 0);
  cpu.mem8 = Buffer.from(mem);
  assert.equal(receive(packet()), true);
  assert.equal(cpu.mem8[data], 0xed);
  assert.equal(mem[data], 0);
});

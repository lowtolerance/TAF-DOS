// Real-mode IPX. Only complete, detached datagrams cross the VM boundary.
// All socket and event state is local to this particular CPU worker.
export { ipxDriver } from './ipx-driver.js';

const HEADER = 30, MAX_PACKET = 576, MAX_SOCKETS = 64, MAX_EVENTS = 64;
const CANCELLED = 0xfc, MALFORMED = 0xfd, UNDELIVERABLE = 0xfe;
const broadcast = Buffer.alloc(6, 255);
const uint32 = n => Number.isInteger(n) && n > 0 && n <= 0xffffffff;
const apart = (a, n, b, m) => a + n <= b || b + m <= a;

export function installIpx(vm, {network, node, send}) {
  if (!uint32(network) || !uint32(node) || typeof send !== 'function')
    throw TypeError('Invalid IPX network, node or sender');
  const cpu = vm.v86.cpu;
  const identity = Buffer.alloc(10);
  identity.writeUInt32BE(network);
  identity.writeUInt32BE(node, 6);
  const sockets = new Set(), listeners = new Map(), callbacks = new Map();
  let dynamic = 0x4000;

  // v86 can replace its memory view. Never retain a view across calls.
  function memory() {
    const {buffer, byteOffset, length} = cpu.mem8;
    return Buffer.from(buffer, byteOffset, Math.min(length, 0xa0000));
  }

  function complete(mem, ecb, code) {
    mem[ecb.base + 9] = code;
    mem[ecb.base + 8] = 0;
    if (ecb.esr) callbacks.set(ecb.base, ecb);
  }

  // Incoming packets run between CPU slices. Consume a single posted
  // receive in FIFO order. An unposted packet is lost, never buffered.
  function receive(packet) {
    if (!(packet instanceof Uint8Array) || packet.length < HEADER || packet.length > MAX_PACKET) return false;
    const bytes = Buffer.from(packet);
    const destination = bytes.readUInt32BE(6), mac = bytes.subarray(10, 16);
    if (bytes.readUInt16BE(2) !== bytes.length || bytes.readUInt16BE(0) !== 0xffff ||
        (destination && destination !== network) ||
        (!mac.equals(identity.subarray(4)) && !mac.equals(broadcast)) ||
        bytes.readUInt32BE(18) !== network || bytes.readUInt16BE(22) || !bytes.readUInt32BE(24) ||
        !bytes.readUInt16BE(28)) return false;
    const socket = bytes.readUInt16BE(16);
    const mem = memory();
    for (const [base, ecb] of listeners) {
      if (ecb.socket !== socket) continue;
      listeners.delete(base);
      // Descriptors belong to IPX until completion. Never follow a newly
      // substituted pointer or overwrite a reused ECB's data.
      if (base + ecb.layout.length > mem.length || mem[base+8] !== 0xfe) continue;
      if (!mem.subarray(base, base + ecb.layout.length).equals(ecb.layout) ||
          bytes.length > ecb.size || ecb.parts.some(([p, n]) => p + n > mem.length)) {
        complete(mem, ecb, MALFORMED);
        return false;
      }
      let offset = 0;
      for (const [ptr, size] of ecb.parts) {
        bytes.copy(mem, ptr, offset, offset + size);
        offset += size;
        if (offset >= bytes.length) break;
      }
      bytes.copy(mem, base+28, 22, 28);
      complete(mem, ecb, 0);
      return true;
    }
    return false;
  }

  cpu.io.register_write(0x510, {}, undefined, undefined, address => {
    const mem = memory();
    // push ds / push es / pushad, return address and caller's interrupt frame.
    if (!Number.isInteger(address) || address < 0x500 || address + 44 > mem.length) return;
    const reg = offset => mem.readUInt16LE(address + offset);
    const valid = (ptr, off, size) => ptr >= 0x500 && ptr + size <= mem.length &&
      off + size <= 0x10000 && apart(ptr, size, address, 44);
    const status = code => { mem[address + 28] = code; };
    const segment = reg(32), offset = reg(4), base = segment * 16 + offset;
    const op = reg(16);
    if (op === 0xfffe) {
      // Internal callback pump. The far pointer and ECB must still match.
      mem.writeUInt16LE(0, address + 28);
      for (const [ptr, ecb] of callbacks) {
        callbacks.delete(ptr);
        if (!valid(ptr, ecb.offset, 36) || mem[ptr+8] ||
            mem.readUInt32LE(ptr+4) !== ecb.esr || mem.readUInt16BE(ptr+10) !== ecb.socket) continue;
        mem.writeUInt16LE(ecb.segment, address+32);
        mem.writeUInt16LE(ecb.offset, address+4);
        mem.writeUInt16LE(0xff, address+28);
        break;
      }
      return;
    }
    if (op === 0) {
      let socket = mem.readUInt16BE(address+20);
      if (sockets.has(socket)) return status(0xff);
      if (sockets.size >= MAX_SOCKETS) return status(0xfe);
      if (!socket) {
        do {
          socket = dynamic;
          dynamic = dynamic === 0x7fff ? 0x4000 : dynamic + 1;
        } while (sockets.has(socket));
      }
      sockets.add(socket);
      mem.writeUInt16BE(socket, address+20);
      return status(0);
    }
    if (op === 1) {
      const socket = mem.readUInt16BE(address+20);
      if (!sockets.delete(socket)) return status(0xff);
      for (const [ptr, ecb] of listeners) if (ecb.socket === socket) {
        listeners.delete(ptr);
        if (valid(ptr,ecb.offset,36) && mem[ptr+8] === 0xfe) {
          mem[ptr+9] = CANCELLED;
          mem[ptr+8] = 0;
        }
      }
      for (const [ptr, ecb] of callbacks) if (ecb.socket === socket) callbacks.delete(ptr);
      return status(0);
    }
    if (op === 2) {
      const target = segment * 16 + reg(0);
      if (!valid(base, offset, 12) || !valid(target, reg(0), 6)) return status(0xff);
      const net = mem.readUInt32BE(base);
      if (net && net !== network) return status(0xfa);
      mem.copy(mem, target, base+4, base+10);
      mem.writeUInt16LE(1, address+24);
      return status(0);
    }
    if (op === 8) {
      if (!valid(base, offset, 10)) return status(0xff);
      identity.copy(mem, base);
      return status(0);
    }
    if (op === 9 || op === 10) return status(0); // TSR also drains callbacks on return
    if (op === 11) {
      mem.writeUInt16LE(mem.readUInt16LE(0x46c), address+28); // BIOS timer ticks
      return;
    }
    if (![3, 4, 6].includes(op) || !valid(base, offset, 36)) return status(0xff);
    if (op === 6) {
      if (!listeners.delete(base)) return status(0xff);
      mem[base+9] = CANCELLED;
      mem[base+8] = 0;
      return status(0);
    }
    if (listeners.has(base) || callbacks.has(base)) return status(0xff);
    const fail = code => {
      mem[base+9] = code;
      mem[base+8] = 0;
      status(0xff);
    };
    const socket = mem.readUInt16BE(base+10), count = mem.readUInt16LE(base+34);
    const layoutSize = 36 + count * 6;
    const esr = mem.readUInt32LE(base+4);
    if (!sockets.has(socket) || !count || count > 16 || !valid(base, offset, layoutSize) ||
        (esr && !valid((esr >>> 16)*16 + (esr & 0xffff), esr & 0xffff, 1)))
      return fail(MALFORMED);
    if (listeners.size + callbacks.size >= MAX_EVENTS) return fail(UNDELIVERABLE);
    const parts = [];
    let size = 0;
    for (let i = 0; i < count; i++) {
      const fragment = base + 36 + i*6;
      const off = mem.readUInt16LE(fragment);
      const ptr = mem.readUInt16LE(fragment+2)*16 + off;
      const n = mem.readUInt16LE(fragment+4);
      if ((!i && n < HEADER) || !n || !valid(ptr, off, n) || !apart(ptr, n, base, layoutSize) ||
          parts.some(([p, len]) => !apart(p, len, ptr, n)) || (size += n) > MAX_PACKET)
        return fail(MALFORMED);
      parts.push([ptr,n]);
    }
    const ecb = {base, segment, offset, esr, socket, size, parts};
    status(0);
    if (op === 4) {
      mem[base+8] = 0xfe;
      mem[base+9] = 0;
      ecb.layout = Buffer.from(mem.subarray(base, base + layoutSize));
      listeners.set(base, ecb);
      return;
    }
    const bytes = Buffer.concat(parts.map(([p,n]) => mem.subarray(p,p+n)),size);
    bytes.writeUInt16BE(0xffff);
    bytes.writeUInt16BE(size, 2);
    bytes[4] = 0;
    if (!bytes.readUInt32BE(6)) bytes.writeUInt32BE(network, 6);
    identity.copy(bytes, 18);
    bytes.writeUInt16BE(socket, 28);
    bytes.copy(mem, parts[0][0], 0, HEADER);
    mem[base+8] = 0xff;
    let accepted = false;
    if (bytes.readUInt32BE(6) === network && bytes.readUInt16BE(16)) {
      try { accepted = send(bytes) === true; } catch { /* link is down */ }
    }
    complete(mem, ecb, accepted ? 0 : UNDELIVERABLE);
  });
  return {receive};
}

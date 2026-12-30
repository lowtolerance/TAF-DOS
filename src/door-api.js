// INT 2Fh, AX=D6xxh, BX=4154h. No guest pointer or host callback crosses IPC.
import { deserialize, serialize } from 'node:v8';
import {openDosApi} from './sdk.js';
export { apiDriver } from './door-api-driver.js';

const operations = [null, 'permissions', 'identity', 'time', 'online', 'send', 'receive',
  'get', 'put', 'notify', 'score', 'leader', 'award', 'achievements', 'bitmap', 'audio', 'link',
  'network', 'session', 'clipboardGet', 'clipboardSet'];
const MAX_INPUT = 4 + 128 * 128 / 2, MAX_OUTPUT = 1024;
const empty = Buffer.alloc(0);
const failure = status => serialize({status});

// Enforce the budget on both sides of IPC. In particular, a guest writing
// directly to the port cannot make Nightline do work on each port write.
function budget() {
  let tokens = 64, last = performance.now();
  return () => {
    const now = performance.now();
    tokens = Math.min(64, tokens + (now - last) * 0.064);
    last = now;
    if (tokens < 1) return false;
    tokens--;
    return true;
  };
}

// Host only. A synchronous adapter handles one request for the live caller.
// Exceptions and invalid results never leak diagnostics into the guest.
export function createApiDispatcher(binding,context=()=>({})) {
  const sdk=openDosApi(binding,context);
  const handler=sdk??binding;
  if (handler !== undefined && typeof handler !== 'function') throw TypeError('Invalid DOS door API');
  const take = budget();
  return request => {
    if (!handler) return failure(2);
    if (!take()) return failure(6);
    try {
      if (!Number.isInteger(request?.code) || !operations[request.code] ||
          (!sdk && request.code>16)) return failure(1);
      const {code, data, capacity} = request;
      if (!(data instanceof Uint8Array) || data.length > MAX_INPUT ||
          !Number.isInteger(capacity) || capacity < 0 || capacity > MAX_OUTPUT) return failure(3);
      const result = handler({op:operations[code], data:Buffer.from(data), capacity});
      if (!Number.isInteger(result?.status) || result.status < 0 || result.status > 7) return failure(7);
      if (result.status) return failure(result.status);
      const reply = result.data ?? empty;
      if (!(reply instanceof Uint8Array) || reply.length > MAX_OUTPUT) return failure(7);
      if (reply.length > capacity) return failure(4);
      return serialize({status:0, data:Buffer.from(reply)});
    } catch { return failure(7); }
  };
}

// Only the guest CPU worker waits. Sequential file and door calls on this
// CPU can share one wakeup slot. An expired reply must never be reused.
function rpc({port,signal}, doorApi) {
  Atomics.store(signal, 0, 0);
  port.postMessage({doorApi});
  const deadline = performance.now() + 10000;
  let size;
  while (!(size = Atomics.load(signal, 0))) {
    const left = deadline - performance.now();
    if (left <= 0) throw Error('DOS door API timeout');
    Atomics.wait(signal, 0, 0, left);
  }
  return deserialize(Buffer.from(new Uint8Array(signal.buffer, 4, size)));
}

export function installDoorApi(vm, channel) {
  const cpu = vm.v86.cpu, take = budget();
  cpu.io.register_write(0x508, {}, undefined, undefined, address => {
    const mem = Buffer.from(cpu.mem8.buffer, cpu.mem8.byteOffset, cpu.mem8.length);
    const limit = Math.min(0xa0000, mem.length);
    if (!Number.isInteger(address) || address < 0x500 || address + 36 > limit) return;
    // push ds / push es / pushad leaves 32-bit DI..AX, then ES and DS.
    const reg = offset => mem.readUInt16LE(address + offset);
    const complete = (status, length = 0) => {
      mem.writeUInt16LE(status, address + 28);
      mem.writeUInt16LE(length, address + 24);
    };
    const code = reg(28) & 255, size = reg(24), capacity = reg(20);
    if ((reg(28) >> 8) !== 0xd6 || reg(16) !== 0x4154 || !operations[code]) return complete(1);
    if (size > MAX_INPUT || capacity > MAX_OUTPUT) return complete(3);
    const input = reg(34) * 16 + reg(4), output = reg(32) * 16 + reg(0);
    const valid = (base, offset, length) => !length ||
      (offset + length <= 0x10000 && base >= 0x500 && base + length <= limit &&
       (base + length <= address || base >= address + 42));
    if (!valid(input, reg(4), size) || !valid(output, reg(0), capacity)) return complete(3);
    if (!take()) return complete(6);
    const reply = rpc(channel, {code, data:Uint8Array.from(mem.subarray(input, input + size)), capacity});
    if (reply.status) return complete(reply.status);
    if (reply.data.length > capacity) return complete(4);
    if (reply.data.length) mem.set(reply.data, output);
    complete(0, reply.data.length);
  });
}

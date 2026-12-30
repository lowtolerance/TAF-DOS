// TAFIDLE.COM asks once per 64 empty key checks whether it may halt the CPU.
// Agree only if the checks ran back to back and the screen is not changing.
// A game drawing between checks, or a chess engine thinking between them,
// keeps its full speed.
export { idleKeysDriver } from './idle-keys-driver.js';

export const IDLE_PORT = 0x50a;
const INSTRUCTIONS = 64 * 2000;

export function installKeyIdle(cpu, quiet) {
  let last;
  cpu.io.register_read(IDLE_PORT, {}, () => {
    const now = cpu.instruction_counter[0];
    const tight = last !== undefined && ((now - last) >>> 0) <= INSTRUCTIONS;
    last = now;
    return tight && quiet() ? 1 : 0;
  });
}

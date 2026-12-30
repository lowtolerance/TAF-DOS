// v86 0.5.530 samples host time on OUT 43h. During DOS delay calibration
// JIT warmup and host scheduling can make a longer instruction sequence
// appear shorter than the overhead just measured. Usurper then converts a
// wrapped unsigned interval to a signed microsecond count (runtime error 207).
//
// Give closely spaced channel-zero latches a stable instruction clock.
// Leave the live counter, IRQ0, BIOS time and all other channels to v86.
const MAX_BURST = 128;
const INSTRUCTIONS_PER_TICK = 10; // ~12 MIPS at the PC timer's 1.193 MHz
export function installCalibrationClock(cpu) {
  const control=cpu.io.ports[0x43], pit=cpu.devices.pit;
  const write=control.write8;
  // The opening overhead/work pair identifies the 20-pair calibration.
  // The next phase includes ~840-instruction reference measurements.
  // Never mix those with wall time, even across a host scheduling pause.
  let programmed=false, prefix=0, remaining=0;
  let lastInstruction, lastRaw, lastValue, wrapped=false;
  function latch(command,port) {
    write.call(this,command,port);
    if (command>=0x40) return;
    if (command!==0 || pit.counter_mode[0]!==2 || pit.counter_reload[0]!==0xffff) {
      prefix=remaining=0;
      programmed=command===0x34;
      lastInstruction=undefined;
      wrapped=false;
      return;
    }
    const raw=pit.counter_latch_value[0], now=cpu.instruction_counter[0];
    // Usurper treats a wrapped measurement as a negative duration. Give
    // a newly programmed counter room for all 160 samples.
    // Keep the smaller margin for ordinary short bursts.
    let value=Math.max(raw,programmed?16384:256);
    programmed=false;
    if (lastInstruction!==undefined) {
      const elapsed=(now-lastInstruction)>>>0;
      if (prefix===1 && elapsed>=55 && elapsed<=60) {
        prefix=2;
        remaining=158;
      } else if (!remaining) prefix=elapsed===40 ? 1 : 0;
      if (elapsed>1024 || !elapsed) remaining=0;
      const calibration=remaining>0;
      if (calibration) remaining--;
      // A host time slice can straddle a hardware wrap in the middle of
      // a short measurement. Both endpoints must use the same time base.
      // Remember the wrap and rejoin the hardware clock between bursts.
      if (elapsed && (elapsed<=MAX_BURST || calibration)) {
        wrapped ||= raw>lastRaw;
        const ticks=Math.ceil(elapsed/INSTRUCTIONS_PER_TICK);
        value=(lastValue-ticks) & 0xffff;
      } else {
        if (!wrapped && raw<=lastRaw) value=Math.min(lastValue,value);
        wrapped=false;
      }
    }
    lastInstruction=now;
    lastRaw=raw;
    pit.counter_latch_value[0]=lastValue=value;
  }
  control.write8=latch;
  return ()=>{ if (control.write8===latch) control.write8=write; };
}

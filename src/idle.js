// Both stock games busy-poll the COM1 modem status register at prompts.
// v86 0.5.530 yields after each CPU slice. Back off only on repeated MSR
// reads after serial output has gone quiet, never on startup or teardown.
export function paceSerial(machine,now=()=>performance.now(),lowMemory=false) {
  // A guest in interpreter mode can take a whole time slice to poll the
  // UART. Allow a longer quiet interval there, while continuing to wake on
  // input, carrier changes and an unread byte in the virtual UART.
  const activeMs=lowMemory ? 15 : 120;
  const maxDelay=lowMemory ? 240 : 50;
  const ports=machine.cpu.io.ports;
  const port=ports[0x3fe], read=port?.read8, schedule=machine.yield;
  const line=ports[0x3fd], readLine=line?.read8;
  if (!read || !schedule || !machine.next_tick || !machine.yield_callback) return;
  let activeUntil=Infinity, timer, polls=0;
  port.read8=function(address) {
    polls++;
    return read.call(this,address);
  };
  // Some DOS libraries spin on the line status register instead of MSR.
  // Pending RX always cancels backoff, even on the same CPU slice.
  let delay=0;
  if (readLine) line.read8=function(address) {
    const status=readLine.call(this,address);
    if (status&1) { activeUntil=now()+activeMs; delay=0; }
    else polls++;
    return status;
  };
  machine.yield=function(ms,tick) {
    const polling=polls>=4;
    polls=0;
    clearTimeout(timer);
    timer=undefined;
    if (!polling || ms>=1 || this.stopping || now()<activeUntil) {
      delay=0;
      return schedule.call(this,ms,tick);
    }
    delay=Math.min(maxDelay,delay?delay*2:(lowMemory?24:4));
    timer=setTimeout(()=>{
      timer=undefined;
      this.yield_callback(tick);
    },delay);
  };
  return {
    output(){delay=0;activeUntil=now()+activeMs;},
    wake(drop=false){
      delay=0;
      activeUntil=now()+(lowMemory?20:200);
      if (drop) {
        machine.yield=schedule;
        port.read8=read;
        if (readLine) line.read8=readLine;
      }
      if (timer) {
        clearTimeout(timer);
        timer=undefined;
        machine.next_tick(0);
      }
    },
  };
}

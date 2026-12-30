// A two-axis, four-button PC game adapter at 201h. OUT charges the axis
// timers together. A polling guest sees each bit drop at its own deadline.
// Use the CPU's instruction clock to keep host scheduling and JIT stalls out
// of joystick calibration. This model is tuned for DOS polling loops.
export function gamePort(cpu) {
  const port=cpu.io.ports[0x201];
  const {read8,write8}=port;
  let connected=false, x=0, y=0, buttons=0, charged, xDelay=0, yDelay=0;

  function write() {
    if (!connected) return;
    charged=cpu.instruction_counter[0];
    // 24..280 polls for a six-instruction measurement loop. Latch the
    // analog state only at OUT. The buttons remain live throughout a read.
    xDelay=912+Math.round(768*x);
    yDelay=912+Math.round(768*y);
  }
  function read() {
    if (!connected) return 0xff;
    const elapsed=charged===undefined ? Infinity : (cpu.instruction_counter[0]-charged)>>>0;
    if (elapsed>=Math.max(xDelay,yDelay)) charged=undefined;
    return ((buttons^15)<<4) | 12 | Number(elapsed<xDelay) | (Number(elapsed<yDelay)<<1);
  }
  function update({x:a=0,y:b=0,buttons:mask=0,connected:live=true}={}) {
    if (typeof live!=='boolean' || !Number.isFinite(a) || !Number.isFinite(b) ||
        Math.abs(a)>1 || Math.abs(b)>1 || !Number.isInteger(mask) || mask<0 || mask>15) return;
    connected=live;
    x=a; y=b; buttons=mask;
    if (!live) charged=undefined;
  }
  function release() { x=y=buttons=0; charged=undefined; }
  function dispose() {
    if (port.read8===read) port.read8=read8;
    if (port.write8===write) port.write8=write8;
  }
  port.read8=read;
  port.write8=write;
  return {update,release,dispose};
}

// v86 0.5.530 implements the SB16 DSP but leaves the FM ports as stubs.
// Use only the register-level chip core, with one chip per guest.
import { OPL3 } from 'iyagimusic/opl';

// AdLib detection programs start timer 1 at FFh, poll status, then reset it.
// Keep the flags latched until a reset or mask write. Account for at least
// one microsecond of ISA bus time per poll, even in a hot translated loop.
function oplTimers(now) {
  const timers=[{tick:0.08,flag:0x40},{tick:0.32,flag:0x20}];
  let time=0, status=0;
  function update() {
    time=Math.max(time+0.001,now());
    for (const t of timers) {
      if (!t.running || time<t.next) continue;
      if (!t.masked) status|=t.flag;
      t.next+=t.period*(1+Math.floor((time-t.next)/t.period));
    }
  }
  return {
    read() { update(); return status ? status|0x80 : 0; },
    write(reg,value) {
      update();
      if (reg!==4) {
        const t=timers[reg-2];
        t.period=(256-value)*t.tick;
      } else if (value&0x80) status=0;
      else timers.forEach((t,i)=>{
        t.masked=!!(value&t.flag);
        if (t.masked) status&=~t.flag;
        const run=!!(value&(1<<i));
        if (run && !t.running) {
          t.period??=256*t.tick;
          t.next=time+t.period;
        }
        t.running=run;
      });
    },
  };
}

// onWrite sees every register write that reaches the chip, just after it.
export function installOpl(replace,advance,now,rate,frame,onWrite) {
  const chip=new OPL3(), timers=oplTimers(now);
  const ratio=chip.sampleRate/rate;
  const left=new Float32Array(Math.ceil(frame*ratio)), right=new Float32Array(left.length);
  const address=[0,0];
  let fraction=0, quiet=rate;
  function data(bank,value) {
    const reg=address[bank]|(bank<<8);
    if (reg>=2 && reg<=4) return timers.write(reg,value);
    advance();
    chip.write(reg,value);
    onWrite?.(reg,value);
    quiet=0;
  }
  // SB16 aliases, AdLib and the OPL3 upper bank. Word OUT has its own
  // v86 dispatch entry and otherwise bypasses the byte handlers.
  for (const [port,bank] of [[0x388,0],[0x38a,1],[0x220,0],[0x222,1],[0x228,0]]) {
    if (!bank) replace(port,'read8',timers.read);
    replace(port,'write8',value=>address[bank]=value);
    replace(port+1,'write8',value=>data(bank,value));
    replace(port,'write16',word=>{
      address[bank]=word&255;
      data(bank,word>>>8);
    });
  }

  return {
    active:()=>quiet<rate,
    mix(out,start,count,volume) {
      if (quiet>=rate) return;
      // Integrate each output sample over 2 or 3 native chip samples.
      // Carry the fractional clock across frame and register boundaries.
      const end=fraction+count*ratio;
      chip.generateStereo(left,right,0,Math.floor(end));
      let next=0;
      for (let i=0;i<count;i++) {
        const stop=Math.floor(fraction+(i+1)*ratio);
        const n=stop-next;
        let sum=0;
        while (next<stop) {
          sum+=left[next]+right[next];
          next++;
        }
        out[start+i]+=sum*volume/(2*n);
        quiet=sum===0 ? quiet+1 : 0;
      }
      fraction=end-Math.floor(end);
    },
  };
}

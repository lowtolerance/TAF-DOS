import { installMidi } from './audio-midi.js';
import { installOpl } from './audio-opl.js';

const RATE=22050, FRAME=441; // 20 ms, mono signed 16-bit little-endian

// The browser's WebAudio adapter is disabled. Pull PCM through the same
// synchronous v86 bus. Each pull also advances the guest DMA and its IRQ.
function installDac(vm,sb,listen,replace,wake) {
  let block, cursor=0, step=1, pulls=0;
  function pending() {
    return sb.dac_buffers[0].length || (sb.dma_bytes_left && !sb.dma_paused);
  }
  listen('dac-enable',wake);
  listen('dac-send-data',channels=>{
    const hz=Math.max(4000,Math.min(48000,sb.sampling_rate));
    step=hz/RATE;
    block=channels;
    // A burst of direct DAC writes can fill v86's 65536-sample queue.
    // Keep at most a quarter second (or one 1024-sample DMA block).
    cursor=Math.max(cursor,channels[0].length-Math.max(1024,Math.floor(hz/4)));
  });
  const reset=vm.v86.cpu.io.ports[0x226].write8;
  replace(0x226,'write8',function(value) {
    if (value && !sb.dsp_highspeed) { block=undefined; cursor=0; }
    reset.call(this,value);
  });
  function request() {
    const {dma,dma_channel:ch,dma_bytes_block:limit}=sb;
    if (!sb.dma_bytes_left || sb.dma_paused) return vm.bus.send('dac-request-data');
    // v86 masks (count + 1) to 16 bits. FFFFh becomes a zero-length
    // transfer and auto-init can recurse without consuming any bytes.
    // Limit each synchronous request to the current DMA span. A full
    // span is always larger than a v86 block, so hide and restore one
    // count around that transfer without changing the resulting address.
    const counts=dma.channel_count, full=counts[ch]===0xffff;
    if (full) counts[ch]--;
    sb.dma_bytes_block=Math.min(limit,(counts[ch]+1)*(ch>=5?2:1));
    try { vm.bus.send('dac-request-data'); }
    finally {
      sb.dma_bytes_block=limit;
      if (full) counts[ch]++;
    }
  }
  return {
    active:()=>block || pending(),
    mix(out,start,count,volume) {
      if (!start) pulls=0;
      for (let i=start;i<start+count;i++) {
        // No recursive requests. Bound work even on one-byte auto-init
        // blocks, bad DMA programming or an empty reply.
        while (!block || cursor>=block[0].length) {
          if (block) cursor-=block[0].length;
          block=undefined;
          if (!pending()) { cursor=0; return; }
          if (++pulls>128) return;
          request();
          if (!block?.[0].length) return;
        }
        const index=Math.floor(cursor);
        out[i]+=(block[0][index]+(block[1][index]??block[0][index]))*volume/2;
        cursor+=step;
      }
    },
  };
}

// Install only after v86 has loaded or restored its clean checkpoint.
// The monotonic clock is injectable for deterministic port/timing tests.
export function installAudio(vm,onPcm,now=()=>performance.now(),dacOnly=false) {
  const {io,devices:{pit,sb16}}=vm.v86.cpu;
  const undo=[];
  function listen(event,fn) {
    vm.add_listener(event,fn);
    undo.push(()=>vm.remove_listener(event,fn));
  }
  function replace(port,key,fn) {
    const entry=io.ports[port], original=entry[key];
    entry[key]=fn;
    undo.push(()=>{ if (entry[key]===fn) entry[key]=original; });
  }

  const mix=new Float32Array(FRAME);
  let used=0, timer, last, fraction=0;
  let gate=0, phase=0, increment=0;
  function wake() {
    if (timer) return;
    last=now();
    fraction=0;
    timer=setInterval(tick,20).unref();
  }
  function tune() {
    const hz=1193181.6667/(pit.counter_reload[2]||65536);
    increment=gate===3 && pit.counter_mode[2]===3 && hz<RATE/2 ? hz/RATE : 0;
    if (increment) wake();
    else phase=0;
  }
  // v86 signals PIT channel 2 changes, but treats the counter gate alone
  // as audible and omits both low bits on IN 61h. Preserve its status bits.
  const {read8,write8}=io.ports[0x61];
  replace(0x61,'read8',function(){ return (read8.call(this)&~3)|gate; });
  replace(0x61,'write8',function(data) {
    if (gate!==(data&3)) {
      if (timer) advance();
      gate=data&3;
      tune();
    }
    write8.call(this,data);
  });
  listen('pcspeaker-update',()=>{
    if (gate!==3) return;
    if (timer) advance();
    tune();
  });
  const dac=installDac(vm,sb16,listen,replace,wake);
  const opl=installOpl(replace,advance,now,RATE,FRAME);
  const midi=installMidi(replace,advance,RATE);

  function volume(reg) {
    const mixer=sb16.mixer_registers;
    return (mixer[reg]+mixer[reg+1])/510;
  }
  function deliver() {
    // Never expose pooled backing storage or send idle silence.
    const bytes=Buffer.alloc(FRAME*2);
    let audible=false;
    for (let i=0;i<used;i++) {
      const value=Math.max(-32768,Math.min(32767,Math.round(mix[i]*32767)));
      bytes.writeInt16LE(value,i*2);
      if (value) audible=true;
    }
    mix.fill(0);
    used=0;
    if (audible) onPcm(bytes);
  }
  function advance() {
    if (!timer) return wake();
    const time=now(), elapsed=(time-last)*RATE/1000+fraction;
    last=time;
    fraction=elapsed-Math.floor(elapsed);
    // A busy guest or host can miss ticks. Drop stale time instead of
    // accumulating unbounded catch-up work and queued audio.
    let due=Math.min(Math.floor(elapsed),3*FRAME);
    while (due>0) {
      const count=Math.min(FRAME-used,due);
      if (!dacOnly && increment) for (let i=used;i<used+count;i++) {
        mix[i]+=phase<0.5 ? 0.15 : -0.15;
        phase+=increment;
        if (phase>=1) phase--;
      }
      const master=volume(0x30);
      const music=master*volume(0x34);
      opl.mix(mix,used,count,music);
      midi.mix(mix,used,count,music);
      if (dacOnly) mix.fill(0,used,used+count);
      dac.mix(mix,used,count,master*volume(0x32));
      used+=count;
      due-=count;
      if (used===FRAME) deliver();
    }
  }
  function tick() {
    advance();
    if (!increment && !opl.active() && !midi.active() && !dac.active()) {
      if (used) deliver();
      clearInterval(timer);
      timer=undefined;
    }
  }
  return ()=>{
    if (timer) {
      advance();
      clearInterval(timer);
      timer=undefined;
      if (used) deliver();
    }
    for (const fn of undo.splice(0)) fn();
  };
}

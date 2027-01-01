// Only loaded inside an opted-in VM. v86 renders into WASM memory when an
// ImageData constructor is present. No canvas or browser APIs are needed.
import { glyphs, scanCodes } from '../scripts/console-tty.js';
import { gamePort } from './gameport.js';
import { captureVga } from './vga-capture.mjs';

const clip=(n,min,max)=>Math.max(min,Math.min(Math.trunc(n),max));
export function inputFor(vm) {
  const held=new Map(), counts=new Map();
  const special=new Map([['ctrl',29],['shift',42],['alt',56],['capslock',58],['numlock',69],['scrolllock',70]]);
  // Do not collapse the numeric keypad into E0 navigation codes.
  const physical=new Map(Object.entries({
    numpad0:82,numpad1:79,numpad2:80,numpad3:81,numpad4:75,
    numpad5:76,numpad6:77,numpad7:71,numpad8:72,numpad9:73,
    decimal:83,divide:256+53,multiply:55,subtract:74,add:78,numpadenter:256+28,
  }));
  special.set('rightctrl',256+29);
  special.set('rightshift',54);
  special.set('rightalt',256+56);
  function key({name,ctrl,shift,alt,down}) {
    if (typeof name!=='string') return;
    const id=name.toLowerCase();
    let codes=held.get(id);
    if (down===false && !codes) return;
    if (!codes) {
      // A real modifier is already held. Its release must be immediate,
      // even when a simultaneously pressed ordinary key is still down.
      ctrl=ctrl && !held.has('ctrl') && !held.has('rightctrl');
      shift=shift && !held.has('shift') && !held.has('rightshift');
      alt=alt && !held.has('alt') && !held.has('rightalt');
      const scans=scanCodes(name,{name:id,ctrl,shift,meta:alt});
      codes=special.has(id)?[special.get(id)]:scans.slice(0,scans.length/2);
      if (physical.has(id)) {
        codes=[physical.get(id)];
        if (shift) codes.unshift(42);
        if (alt) codes.unshift(56);
        if (ctrl) codes.unshift(29);
      }
      if (!codes.length) return;
    }
    const events=[];
    // Modifiers may be delivered both as physical keys and as chord flags.
    const parts=codes.at(-2)===224 ? [...codes.slice(0,-2),256+codes.at(-1)] : codes;
    function send(code,breaking) {
      if (code>=256) events.push(224);
      events.push((code&255)|(breaking?128:0));
    }
    if (down!==false) {
      if (held.has(id)) send(parts.at(-1),false);
      else {
        for (const c of parts) {
          if (!counts.get(c)) send(c,false);
          counts.set(c,(counts.get(c)??0)+1);
        }
        held.set(id,codes);
      }
    }
    if (down!==true) {
      held.delete(id);
      for (const c of parts.toReversed()) {
        counts.set(c,counts.get(c)-1);
        if (!counts.get(c)) send(c,true);
      }
    }
    if (events.length) vm.keyboard_send_scancodes(events);
  }
  let buttons=0;
  function pointer({dx=0,dy=0,left=false,middle=false,right=false,wheel=0}={}) {
    if (dx || dy) vm.bus.send('mouse-delta',[clip(dx,-255,255),-clip(dy,-255,255)]);
    const mask=+left|middle<<1|right<<2;
    if (mask!==buttons) {
      vm.bus.send('mouse-click',[left,middle,right]);
      buttons=mask;
    }
    if (wheel) vm.bus.send('mouse-wheel',[clip(wheel,-1,1),0]);
  }
  function release() {
    for (const name of [...held.keys()].reverse()) key({name,down:false});
    pointer();
  }
  return {key,pointer,release};
}

export function installVideo(vm,fps,emit,includeFont=false,paddedVesa=false) {
  const capture=captureVga(vm,includeFont,paddedVesa), input=inputFor(vm), pad=gamePort(vm.v86.cpu);
  let pending=false, timer, acknowledged, changed=performance.now(), settle=300;
  function inspect() {
    const frame=capture.current();
    if (!frame) return null;
    const {width:w,height:h,bytes,rgba}=frame;
    if (bytes) return Array.from({length:h},(_,y)=>Array.from(bytes.subarray(y*w,y*w+w),b=>glyphs[b]).join(''));
    const levels=' .:-=+*#%@';
    return [w+'x'+h+' graphics', ...Array.from({length:24},(_,y)=>
      Array.from({length:80},(_,x)=>{
        const i=4*(Math.floor(y*h/24)*w+Math.floor(x*w/80));
        return levels[Math.floor((rgba[i]+2*rgba[i+1]+rgba[i+2])*levels.length/1024)];
      }).join(''))];
  }
  function tick() {
    if (pending) return;
    const frame=capture.read();
    if (!frame) return;
    pending=true;
    changed=performance.now();
    emit(frame);
  }
  function rate(n) {
    clearInterval(timer);
    // A slow capture rate needs longer to notice that the guest is drawing.
    settle=Math.max(300,2000/n);
    timer=setInterval(tick,Math.ceil(1000/n));
  }
  return {
    start(originalFont) {
      const baseline=capture.start(originalFont);
      tick();
      rate(fps);
      return baseline;
    },
    inspect,
    quiet(){ return !pending && performance.now()-changed>=settle; },
    handle(m) {
      if (m.videoAck) {
        pending=false;
        acknowledged?.();
      }
      if (m.releaseInput) { input.release(); pad.release(); }
      if (m.gamepad) pad.update(m.gamepad);
      if (m.key) input.key(m.key);
      if (m.pointer) input.pointer(m.pointer);
      if (m.fps) rate(m.fps);
    },
    async finish() {
      // A short command may complete between the first frame and the
      // next tick. Drain at most one outstanding frame before the last
      // read. A disconnected display must never hold disk commit forever.
      clearInterval(timer);
      if (pending) await new Promise(resolve=>{
        const deadline=setTimeout(resolve,1000);
        acknowledged=()=>{clearTimeout(deadline);resolve();};
      });
      acknowledged=undefined;
      tick();
    },
    stop(){ clearInterval(timer); pad.dispose(); capture.dispose(); },
  };
}

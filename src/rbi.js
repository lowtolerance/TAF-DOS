import {surface1} from './surface.js';
// Optional host adapter. Keep the reference encoder out of ANSI-only installs.
import {pixelsFor} from './dos-render.mjs';
import {crc32} from 'node:zlib';

const colors=Array.from({length:65536},(_,p)=>
  (Math.floor((p>>11)*255/31)<<16)|(Math.floor((p>>5&63)*255/63)<<8)|Math.floor((p&31)*255/31));

export function dosSurface(rbi,frame,audio) {
  const {width:w,height:h}=pixelsFor(frame);
  const config={size:[w,h],colors,surfaces:[[w,h]]};
  if(audio) {config.sound=audio.sound;audio.reset();}
  const surfaces=[{w,h,b:new Uint16Array(w*h)}],encoder=new rbi.Encoder();
  const list=rbi.quantize([['sheet',0,-1,0,h,0,0,256,0,0,256,0,-1,0,0,0]],1,w,h);
  return {config,encode(next,view) {
    const {width,height,pixels}=pixelsFor(next);
    if(width!==w || height!==h) return null;
    const edit=rbi.repaint(surfaces,0,pixels);
    const packet=encoder.frame({groups:[edit?[edit]:[]],list,sound:audio?.frame()});
    surfaces[0].b.set(pixels);
    // Relay stores opaque BGRA pixels. State is a fresh public snapshot,
    // never a serialization of the profile, memory or input history.
    const bgra=Buffer.allocUnsafe(pixels.length*4);
    for(let i=0;i<pixels.length;i++) bgra.writeUInt32LE(colors[pixels[i]]+0xff000000,i*4);
    const snapshot={crc:crc32(bgra),title:view?.title??'',v:1,ui:view?.ui??[],
      hud:(view?.hud??[]).slice(0,16).map(({label,value})=>[label,value]),
      controls:(view?.actions??[]).slice(0,8).map(({key,label})=>[key,label]),
      lines:(view?.lines??[]).slice(0,10)};
    const state={kind:'snapshot',bytes:Buffer.from(JSON.stringify(snapshot))};
    return {packet,state,snapshot};
  }};
}

// One instance per authenticated viewer. Only coalesce before encoding.
export function dosStream(rbi,{write,ansi,key,audio,native=false,onProfile,timeout=2500}) {
  const {terminal:t}=rbi;
  let negotiated=false,latest,surface,id=0,seq=0,phase='probe',pending='',timer,blocked=false,dirty=false,resets=0;
  function fallback() {
    clearTimeout(timer);
    if(id) write(t.end(id));
    phase='ansi';
    if(latest) ansi(...latest);
  }
  function setup() {
    clearTimeout(timer);
    if(id) write(t.end(id));
    if(++id>16) {id=0;return fallback();}
    surface=negotiated && latest[0].indices ? surface1(latest[0],audio) : dosSurface(rbi,latest[0],audio);
    seq=0;phase='setup';
    timer=setTimeout(fallback,timeout);
    write(t.setup(surface.config,[],id));
  }
  function flush() {
    if(!dirty || !latest || blocked) return;
    if(phase==='supported') return setup();
    if(phase==='ansi') {dirty=false;return ansi(...latest);}
    if(phase!=='ready') return;
    const out=surface.encode(...latest);
    if(!out) return setup();
    dirty=false;
    blocked=write(t.frame(out.packet,id,++seq,out.state))===false;
  }
  function receive(chunk) {
    pending+=chunk.toString('latin1');
    if(pending.length>8192) {pending='';return;}
    while(pending) {
      if(pending[0]!=='\x1b') {
        const c=pending[0];pending=pending.slice(1);
        if((phase==='ansi'||phase==='ready') && /^[a-z0-9 ]$/i.test(c)) key(c);
        continue;
      }
      if(pending.length<2) return;
      if(!['P','_'].includes(pending[1])) {pending='';return;}
      const end=pending.indexOf('\x1b\\');
      if(end<0) return;
      const msg=pending.slice(0,end+2);pending=pending.slice(end+2);
      if(phase==='probe' && t.advertised(msg)) {
        negotiated=native && msg.slice(0,-2).split(" ").includes("SURFACE1");
        onProfile?.(negotiated);
        clearTimeout(timer);phase='supported';flush();continue;
      }
      const reply=t.reply(msg);
      if(!reply || reply.session!==id || phase==='ansi') continue;
      if(reply.type==='reset') {
        dirty=true;
        if(++resets>2) fallback();else setup();
      } else if(phase==='setup') {clearTimeout(timer);phase='ready';flush();}
    }
  }
  timer=setTimeout(fallback,timeout);
  write(t.probe);
  return {receive,drain(){blocked=false;flush();},
    present(frame,view){latest=[frame,view];dirty=true;flush();},
    close(){clearTimeout(timer);phase='closed';latest=null;surface=null;pending='';}};
}

// Two fixed, trusted FreeDOS fixtures. Never accept paths or commands over SSH.
import {startTafDos} from '../src/index.js';
import {dosAudio} from '../src/rbi-audio.js';
import {dosStream} from '../src/rbi.js';
import {cpSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps,nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {paintDosCells} from '../src/dos-render.mjs';

export function marker(game,{rgba:b}) {
  if(game==='VERTIGO'){
    let canopy=0;
    for(let i=0;i<130*640*4;i+=4)
      if((b[i]===80 || b[i]===64) && b[i]===b[i+1] && b[i]===b[i+2])canopy++;
    return canopy>10000?1:0;
  }
  // Densest continuous band of cyan pixels along the player's row.
  const counts=new Uint16Array(640);
  for(let i=392*640;i<431*640;i++)
    if(b[4*i+2]>90 && b[4*i+2]-b[4*i]>45) counts[i%640]++;
  let best=0,x=-1,n=0;
  for(let i=0;i<640;i++){
    n+=counts[i]-(counts[i-44]??0);
    if(n>best){best=n;x=i-22;}
  }
  return best>=60?x:-1;
}
// Nearest-neighbour half size samples original pixels for the transport.
export function half(f){
  const rgba=Buffer.alloc(320*240*4);
  for(let y=0;y<240;y++)for(let x=0;x<320;x++){
    const a=4*(y*1280+2*x),b=4*(y*320+x);
    rgba[b]=f.rgba[a];rgba[b+1]=f.rgba[a+1];rgba[b+2]=f.rgba[a+2];rgba[b+3]=255;
  }
  return {width:320,height:240,mode:'graphics',layout:'svga',rgba};
}

export function flight(channel,rbi,game,observe=()=>{},compact=process.env.DOS_HALF!=='0') {
  if(!['WING','VERTIGO'].includes(game))throw Error('Unknown demo');
  const wing=game==='WING',audio=dosAudio(),timers=[];
  const caps=makeCaps('ansi'),wire=new MemoryTransport({caps,cols:80,rows:25});
  const session=new TerminalSession(wire);
  const root=mkdtempSync(join(tmpdir(),'dos-flight-')),directory=join(root,'media');
  let sentAt=-Infinity,guest,stream,closed=false,started=false,live=false,star=[];
  const later=(ms,cb)=>timers.push(setTimeout(()=>{if(!closed)cb();},ms));
  function press(name,ms=130){
    guest.key(name,{down:true});
    later(ms,()=>guest.key(name,{down:false}));
  }
  const finish=()=>{
    if(closed)return;
    closed=true;
    timers.forEach(clearTimeout);
    stream?.close();session.close();guest?.kill();
    Promise.resolve(guest?.done).catch(()=>{}).finally(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  };
  channel.once('close',finish);channel.on('error',finish);
  try{
    cpSync(resolve('../GAMES',game),directory,{recursive:true});
    stream=dosStream(rbi,{audio,native:true,onProfile:ok=>{if(ok)compact=false;},write:s=>channel.write(s),ansi:f=>{
      paintDosCells(session.screen,f,caps,nearest16);session.flush();channel.write(Buffer.concat(wire.take()));
    },key:c=>{
      if(!live||closed)return;
      if(!wing && (c==='1'||c==='2'))return press('d',70);
      if(c==='1')press('left');
      if(c==='2')press('right');
    }});
    channel.on('data',stream.receive);channel.on('drain',stream.drain);
    guest=startTafDos({directory,command:game+'.EXE',display:'vga',paddedVesa:true,
      before:['CTMOUSE.EXE /P'],xms:true,baselineWasm:true,memsize:32,fps:30,warmBoot:true,sound:true,dacOnly:true,
      onAudio:b=>{if(live)audio.push(b);},onFrame:f=>{
        if(closed||f.width!==640||f.height!==480||!f.indices)return;
        if(!started){
          started=true;
          later(2600,()=>guest.pointer(wing?{dx:-60,dy:-108}:{dx:-43,dy:45}));
          later(3100,()=>guest.pointer({left:true}));
          later(3400,()=>guest.pointer({}));
          if(!wing){later(5300,()=>press('f4'));later(5700,()=>press('w'));}
          else for(let i=0;i<30;i++)later(8100+i*800,()=>press('ctrl',480));
          later(wing?7900:6200,()=>{live=true;});
        }
        if(!live)return;
        if(compact && performance.now()-sentAt<73)return;
        sentAt=performance.now();
        const m=marker(game,f);
        let shift=0;
        if(wing){
          const points=[];
          for(let y=2;y<360;y++)for(let x=2;x<638;x++){
            const i=y*640+x,p=i*4,b=f.rgba;
            if(b[p]>30 && b[p]===b[p+1] && b[p]===b[p+2] &&
              !(b[p-4]|b[p+4]|b[p-2560]|b[p+2560]))points.push(i);
          }
          const hist=new Uint16Array(33),next=new Set(points);
          for(const i of star)for(let d=1;d<=32;d++)if(next.has(i+d*640))hist[d]++;
          const peak=Math.max(...hist);
          if(peak>=4)shift=hist.indexOf(peak);
          star=points;
        }
        observe(f,m,shift);
        stream.present(compact?half(f):{...f,scrollY:shift},{title:m+','+shift});
      }});
    guest.done.catch(e=>{if(!closed)console.error(e.message);}).finally(()=>{channel.end();finish();});
  }catch(e){finish();throw e;}
  return finish;
}

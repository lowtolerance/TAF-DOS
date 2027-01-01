import {createDosCatalog} from '../src/catalog.js';
import {dosAudio} from '../src/rbi-audio.js';
import {dosStream} from '../src/rbi.js';
import {programPackage} from './designer/automatic.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps,nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {paintDosCells} from '../src/dos-render.mjs';

export function arcade(channel,rbi,path,observe=()=>{}) {
  const root=mkdtempSync(join(tmpdir(),'arcade-'));
  const caps=makeCaps('ansi'),wire=new MemoryTransport({caps,cols:80,rows:25});
  const session=new TerminalSession(wire),audio=dosAudio();
  let guest,stream,closed=false,last;
  const finish=()=>{
    if(closed)return;
    closed=true;
    stream?.close();session.close();guest?.kill();
    Promise.resolve(guest?.done).catch(()=>{}).finally(()=>rmSync(root,{recursive:true,force:true,maxRetries:4}));
  };
  channel.once('close',finish);channel.on('error',finish);
  try {
    const catalog=createDosCatalog({root}),bytes=programPackage(path);
    const app=catalog.install(bytes,catalog.plan(bytes).reviewId);
    stream=dosStream(rbi,{audio,write:s=>channel.write(s),ansi:f=>{
      paintDosCells(session.screen,f,caps,nearest16);
      session.flush();channel.write(Buffer.concat(wire.take()));
    },key:c=>{if(!closed && /^[12]$/.test(c))guest.key(c);}});
    channel.on('data',stream.receive);channel.on('drain',stream.drain);
    guest=catalog.launch(app.manifest.id,{expected:app.sha256,fps:30,sound:true,onAudio:audio.push,onFrame:f=>{
      if(closed || f.width!==320 || f.height!==200 || !f.indices)return;
      const x=f.indices.subarray(184*320,185*320).indexOf(11);
      if(x<0 || x>288 || x%16)return;
      // Ignore captures during a partial erase or redraw of the paddle.
      for(let y=180;y<188;y++) {
        const row=f.indices.subarray(y*320+x,y*320+x+32);
        if(!row.every(pixel=>pixel===11))return;
      }
      last=x;
      observe(f,last);
      stream.present(f,{title:String(last)});
    }});
    guest.done.catch(e=>console.error(e.message)).finally(()=>{channel.end();finish();});
  } catch(e){finish();throw e;}
  return finish;
}

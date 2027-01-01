import {inspectDosPackage,profilePackage} from '../src/package.js';
// One authenticated channel, one isolated FreeDOS process. Signal Run is
// an original scratch-only COM package. This demo accepts only its choices.
import {createDosCatalog} from '../src/catalog.js';
import {dosStream} from '../src/rbi.js';
import {demoPackages} from './catalog-demo.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps,nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {paintDosCells} from '../src/dos-render.mjs';

export function play(channel,rbi,report=()=>{}) {
  const root=mkdtempSync(join(tmpdir(),'signal-'));
  const caps=makeCaps('ansi'),wire=new MemoryTransport({caps,cols:80,rows:25});
  const session=new TerminalSession(wire);
  let guest,stream,active,closed=false;
  const finish=()=>{
    if(closed) return;
    closed=true;
    stream?.close();
    session.close();
    guest?.kill();
    Promise.resolve(guest?.done).catch(()=>{}).finally(()=>rmSync(root,{recursive:true,force:true,maxRetries:4}));
  };
  channel.once('close',finish);
  channel.on('error',finish);
  try {
    const catalog=createDosCatalog({root});
    const original=demoPackages()[0].bytes;
    const profile=inspectDosPackage(original).manifest.enhancement;
    for(const scene of profile.scenes) {
      scene.ui=true;
      scene.actions=[];
    }
    const bytes=profilePackage(original,profile,'1.0.1');
    const app=catalog.install(bytes,catalog.plan(bytes).reviewId);
    stream=dosStream(rbi,{
      write:s=>channel.write(s),
      ansi:f=>{
        paintDosCells(session.screen,f,caps,nearest16);
        session.flush();channel.write(Buffer.concat(wire.take()));
      },
      key:c=>{
        if(!closed && /^[12]$/.test(c) && active?.actions.some(a=>a.key===c)) guest.key(c);
      }
    });
    channel.on('data',stream.receive);
    channel.on('drain',stream.drain);
    guest=catalog.launch(app.manifest.id,{expected:app.sha256,includeFont:true,onFrame:(f,v)=>{
      if(closed || !v?.actions.length || !f.font || v.title===active?.title) return;
      active=v;
      try {stream.present(f,v);report(v.title);}
      catch {channel.end();finish();}
    }});
    guest.done.catch(()=>{}).finally(()=>{channel.end();finish();});
  } catch(e) {finish();throw e;}
  return finish;
}

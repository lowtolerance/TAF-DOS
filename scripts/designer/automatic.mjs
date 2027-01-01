// Passive observation in the local designer only. No input synthesis, no AI.
import {basename,dirname,resolve} from 'node:path';
import {packDosPackage} from '../../src/package.js';
import {generate} from './generate.mjs';
import {describeFrame,validateEnhancement} from '../../src/enhancement.js';
import {recognize} from './recognize.mjs';
import {findProportional} from './scan.mjs';

export function programPackage(path) {
  const source=resolve(path),entry=basename(source);
  if(!/^[a-z0-9_-]{1,8}\.(com|exe)$/i.test(entry)) throw Error('Choose a standalone DOS 8.3 COM or EXE file.');
  const name=entry.toLowerCase().replace(/[^a-z0-9]/g,'');
  return packDosPackage({directory:dirname(source),files:[entry],manifest:{
    schema:1,id:'local.app'+name,entry,title:entry,author:'Local import',
    description:'Standalone DOS program',version:'1.0.0',display:'vga',storage:'scratch'}});
}

const plane=f=>f.mode==='text'?f.bytes:f.indices;
export function observer(samples) {
  let pending,at,last,active=false;
  function keep(f) {
    const pixels=f && plane(f);
    if(!pixels || pixels.length!==f.width*f.height || !pixels.some(n=>n!==0 && n!==32)) return;
    if(samples.length>=16 || samples.reduce((n,s)=>n+s.width*s.height,0)+pixels.length>8388608) return;
    if(samples.some(s=>s.mode===f.mode && s.width===f.width && s.height===f.height &&
      Buffer.compare(plane(s),pixels)===0)) return;
    if(f.mode==='graphics' && !pixels.some(n=>n!==pixels[0])) return;
    samples.push(f);
  }
  function observe(f,now=performance.now()) {
    if(!active) return;
    if(pending && now-at>=180) {keep(pending);last=now;}
    // Moving graphics may never settle. Periodically take a fresh frame.
    if(f.mode==='graphics' && now-last>=650) {keep(f);last=now;}
    if(!pending || now-at>=180 || f.mode!==pending.mode || f.width!==pending.width ||
       f.height!==pending.height || !plane(f) || !plane(pending) ||
       Buffer.compare(plane(f),plane(pending))!==0) {
      pending=f;at=now;
    }
  }
  return {
    observe,
    start(f,now=performance.now()) {active=true;pending=f;at=last=now;keep(f);},
    stop() {if(active) keep(pending);pending=null;active=false;},
    cancel() {active=false;pending=null;},
    get active(){return active;}
  };
}

export function automaticProfile(frames) {
  if(!frames.length) throw Error('No visible screen collected. Start after the application loads.');
  if(frames.length>16 || frames.some(f=>!plane(f) || plane(f).length!==f.width*f.height ||
    (f.mode==='graphics' && !plane(f).some(n=>n!==plane(f)[0]))))
    throw Error('Remove blank or unsupported captures and try again.');
  // A failed launch can leave a perfectly stable error and DOS prompt.
  for(const f of frames) if(f.mode==='text') {
    const lines=[];
    for(let y=0;y<f.height;y++) {
      const line=Buffer.from(f.bytes.subarray(y*f.width,(y+1)*f.width)).toString('latin1').replaceAll('\0',' ').trim();
      if(line) lines.push(line);
    }
    if(lines.length<=3 && /^(?:fatal )?error:\s*(?:no mouse detected|failed to load|cannot open|unable to load)\b/i.test(lines[0]))
      throw Error('Application launch failed. Check required files and devices before studying the screen.');
  }
  const result=generate(frames,{single:true});
  for(const [i,s] of result.profile.scenes.entries()) {
    const group=frames.filter((_,k)=>result.matches[k]===i);
    const proposals=[...(s.hud??[])];
    if(s.mode==='graphics' && s.width*s.height<=1048576) {
      const scans=group.map(findProportional);
      for(const r of scans[0]) {
        const matches=scans.map(scan=>scan.find(q=>q.role===r.role && q.x===r.x && q.y===r.y &&
          q.adaptive.h===r.adaptive.h && q.adaptive.inks.join()===r.adaptive.inks.join()));
        if(matches.every(Boolean)) proposals.push({...r,length:Math.max(...matches.map(q=>q.length))});
      }
    }
    if(s.mode==='text') {
      // Also recognize labels separated by whitespace, e.g. SCORE  123.
      for(const f of group) proposals.push(...recognize(f,true));
    }
    const kept=[],seen=new Set();
    for(const rule of proposals) {
      if(kept.length===8) break;
      const id=[rule.role,rule.x,rule.y].join('/');
      if(seen.has(id)) continue;
      seen.add(id);
      const candidate={scenes:[{...s,hud:[rule]}]};
      if(group.every(f=>describeFrame(f,candidate)?.hud?.length===1)) kept.push(rule);
    }
    if(kept.length) s.hud=kept;
    else delete s.hud;
    result.reports[i].fields=kept.map(r=>r.role);
  }
  result.profile=validateEnhancement(result.profile);
  return result;
}

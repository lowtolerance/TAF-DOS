import {phraseFont} from './phrases.mjs';
import {pixelWords} from './pixel-font.mjs';
import {identify,visibleInterface} from '../../src/interface.js';
import {tile} from '../../src/visual-hud.js';
import {discoverItems} from './discover-items.mjs';
import {itemList,namePack,findCaption,automaticNames} from './item-names.mjs';
import {textPack} from '../../src/inventory.js';
import {iconRows,learnInventory} from './icons.mjs';
import {inferMeaning} from './semantics.mjs';
import {learnCounters,counters,readShapes} from './numbers.mjs';
import {detectSlots} from './slots.mjs';
// Passive observation in the local designer only. No input synthesis, no AI.
import {basename,dirname,resolve} from 'node:path';
import {packDosPackage} from '../../src/package.js';
import {generate} from './generate.mjs';
import {describeFrame,validateEnhancement} from '../../src/enhancement.js';
import {recognize,gauges} from './recognize.mjs';
import {findProportional} from './scan.mjs';

export function programPackage(path) {
  const source=resolve(path),entry=basename(source);
  if(!/^[a-z0-9_-]{1,8}\.(com|exe)$/i.test(entry)) throw Error('Choose a standalone DOS 8.3 COM or EXE file.');
  const name=entry.toLowerCase().replace(/[^a-z0-9]/g,'');
  return packDosPackage({directory:dirname(source),files:[entry],manifest:{
    schema:1,id:'local.app'+name,entry,title:entry,author:'Local import',
    description:'Standalone DOS program',version:'1.0.0',display:'vga',storage:'scratch'}});
}

const clocks=new WeakMap();
const plane=f=>f.mode==='text'?f.bytes:f.indices;
export function observer(samples) {
  let pending,at,last,active=false,fields;
  const values=new Set();
  function sampleNumbers(f,now) {
    if(!f || f.width!==pending.width || f.height!==pending.height || !f.indices) return;
    const key=fields.map(r=>readShapes(f,r)?.value??'').join('/');
    if(!key.replaceAll('/','') || values.has(key)) return;
    clocks.get(samples).set(f,now);
    values.add(key);
    keep(f);
  }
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
    if(!active || samples.length>=16) return;
    if(fields) return sampleNumbers(f,now);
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
    start(f,now=performance.now(),numbers=false) {
      fields=numbers && f?.indices?counters(f):undefined;
      if(numbers && !fields?.length) throw Error('No isolated bitmap digits found. Wait for the HUD and try again.');
      active=true;pending=f;at=last=now;
      clocks.set(samples,new WeakMap());
      values.clear();
      if(fields) sampleNumbers(f,now);
      else keep(f);
    },
    stop() {if(active && !fields) keep(pending);pending=null;active=false;},
    cancel() {active=false;pending=null;},
    get active(){return active;}
  };
}

export function automaticProfile(frames,inventory,fonts=[]) {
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
  const learnedFont=!fonts.some(f=>f.pixel) && !inventory ? phraseFont(frames) : undefined;
  if(learnedFont) fonts=[learnedFont,...fonts];
  for(const [i,s] of result.profile.scenes.entries()) {
    const group=frames.filter((_,k)=>result.matches[k]===i);
    const alphabet=fonts.find(f=>f.pixel);
    if(s.mode==='graphics' && alphabet && s.width<=640 && s.width*s.height<=1048576) {
      const ui=[];
      for(const {y,ink,line} of pixelWords(group[0],alphabet)) {
        if(!identify(line) || ui.some(a=>a.y===y)) continue;
        const h=alphabet.h,pixels=tile(group[0],0,y,s.width,h);
        if(group.every(f=>tile(f,0,y,s.width,h)===pixels))
          ui.push({y,h,pixels,ink,line});
        if(ui.length===10) break;
      }
      if(ui.length) s.ui=ui;
      if(learnedFont) result.reports[i].phrases=learnedFont.evidence;
    }
    if(s.mode==='text' && group.every(f=>visibleInterface(true,f).length)) {
      s.ui=true;
      const keys=new Set(visibleInterface(true,group[0]).map(a=>a.key));
      s.actions=s.actions.filter(a=>!keys.has(a.key));
    }
    let slots;
    const proposals=[...(s.hud??[])];
    if(s.mode==='graphics' && s.width*s.height<=1048576) {
      // On sparse screens the normal grid can hit only the backdrop.
      // Require a stable foreground witness across distinct samples.
      if(group.length>1 && s.anchors.every(a=>a.value===s.anchors[0].value)) {
        const bg=s.anchors[0].value, data=group[0].indices;
        let common=0, witness=-1;
        for(let j=0;j<data.length;j++) {
          if(data[j]===bg) common++;
          else if(witness<0 && group.every(f=>f.indices[j]===data[j])) witness=j;
        }
        if(common>data.length*.95 && witness>=0 && s.anchors.length<8)
          s.anchors.push({x:witness%s.width,y:Math.floor(witness/s.width),value:data[witness]});
      }
      // A full bar has no visible split. Another sample can supply it.
      const bars=[],rows=[];
      for(const frame of group) {
        const found=gauges(frame);
        rows.push(...iconRows(frame,found));
        bars.push(...found);
      }
      rows.sort((a,b)=>b.visual.count-a.visual.count);
      // Retire the old single-scanline proposal when a full gauge is present.
      for(const bar of bars) if(!bar.visual.vertical) {
        const at=proposals.findIndex(r=>r.role==='meter' && r.x===bar.x &&
          r.y>=bar.y && r.y<bar.y+bar.visual.thickness && r.length===bar.length);
        if(at>=0) proposals.splice(at,1);
      }
      proposals.unshift(...rows.filter(r=>r.meaning==='inventory' && learnInventory(r,group)));
      proposals.push(...rows.filter(r=>r.meaning!=='inventory'),...bars);
      if(inventory?.icon) {
        const list=itemList(group,inventory);
        if(list) proposals.unshift(list);
      } else if(inventory?.caption) {
        for(const r of proposals) if(r.visual?.names) namePack(r,group,inventory.caption);
      } else if(proposals.some(r=>r.visual?.highlight!==undefined)) {
        const field=findCaption(group[0]);
        for(const r of proposals) if(r.visual?.names) automaticNames(r,group,field);
      }
      if(!inventory) {
        const list=discoverItems(group,fonts);
        if(list) {
          proposals.unshift(list);
          result.reports[i].inventory='Detected '+list.items.count+' inventory row(s) at '+list.x+','+list.y+
            ' with '+list.items.step+' pixel pitch. Check the learned names.';
        }
      }
      const learned=learnCounters(group);
      result.reports[i].meanings=learned.map(r=>{
        const {reason,...binding}=inferMeaning(group,r,clocks.get(frames)??new WeakMap());
        Object.assign(r,binding);
        return {x:r.x,y:r.y,reason};
      });
      proposals.push(...learned);
      slots=detectSlots(group);
      if(slots) proposals.unshift(slots.rule);
      const scans=group.map(findProportional);
      for(const r of scans[0]) {
        const matches=scans.map(scan=>scan.find(q=>q.role===r.role && q.x===r.x && q.y===r.y &&
          q.adaptive.h===r.adaptive.h && q.adaptive.inks.join()===r.adaptive.inks.join()));
        if(matches.every(Boolean)) proposals.push({...r,length:Math.max(...matches.map(q=>q.length))});
      }
    }
    if(s.mode==='text') {
      if(group.every(f=>textPack(f).length)) {
        proposals.splice(0,proposals.length,{role:'pack'});
        s.lines=[];
      }
      // Also recognize labels separated by whitespace, e.g. SCORE  123.
      if(proposals[0]?.role!=='pack') for(const f of group) proposals.push(...recognize(f,true));
    }
    const kept=[],seen=new Set();
    for(const rule of proposals) {
      if(kept.length===8) break;
      if(rule.visual && kept.some(a=>a.visual && a.role===rule.role && a.x===rule.x &&
          Math.abs(a.y-rule.y)<=2)) continue;
      if(rule.role==='counter' && kept.some(a=>a.font && a.x===rule.x && a.y===rule.y)) continue;
      const id=[rule.role,rule.x,rule.y].join('/');
      if(seen.has(id)) continue;
      const candidate={scenes:[{...s,ui:undefined,hud:[rule]}]};
      if(group.every((f,j)=>{
        const hud=describeFrame(f,candidate)?.hud;
        if(rule.items || rule.role==='pack') return hud?.length>0;
        if(rule.visual?.names) return hud?.[0]?.label==='PACK';
        if(rule!==slots?.rule) return hud?.length===1;
        const expected=slots.selected[j];
        return expected ? hud?.[0]?.value===String(expected) : hud?.length===0;
      })) {seen.add(id);kept.push(rule);}
    }
    if(kept.some(r=>r.visual?.names || r.items) && group[0].palette)
      result.reports[i].palette=Array.from(group[0].palette);
    if(kept.length) s.hud=kept;
    else delete s.hud;
    result.reports[i].fields=kept.map(r=>r.role);
  }
  result.profile=validateEnhancement(result.profile);
  return result;
}

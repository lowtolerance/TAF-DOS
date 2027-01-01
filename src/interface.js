// Recognized controls describe visible choices only. Do not execute guest text.
import {tile} from './visual-hud.js';

const control=/^(?:press\s+)?(enter|space|esc|escape|up|down|left|right)\b(?:\s*[-:]?\s*(.*))?$/i;
export function identify(text) {
  text=text.trim();
  if(!text || text.length>120 || !/^[ -~]+$/.test(text)) return;
  const choice=/^(?:\[([a-z0-9])\]|\(([a-z0-9])\)|([a-z0-9])[.)])\s+(.{1,36})$/i.exec(text);
  if(choice) return {role:'menu',key:(choice[1]||choice[2]||choice[3]).toLowerCase(),value:choice[4]};
  const button=control.exec(text);
  if(button && (/^press /i.test(text) || /^(?:enter|space|esc|escape|up|down|left|right)\s*[-:]/i.test(text))) {
    const key=button[1].toLowerCase();
    return {role:'control',key:key==='esc'?'escape':key,value:(button[2]||text).slice(0,36)};
  }
  if(/^(?:dialogue|talk|say|message)\s*:?\s+\S|^[a-z ]{1,18}:\s*["']|^".+"$/i.test(text))
    return {role:'dialogue',value:text};
  if(/^(?:main menu|new game|start game|load game|save game|resume game|continue|options|inventory|equipment|return to menu|quit game|exit game|settings|controls|help|back|yes|no|cancel)$/i.test(text))
    return {role:'menu',value:text};
}

export function interfaceSpec(input,text,width,height) {
  const check=ok=>{if(!ok) throw Error('Invalid visible interface binding');};
  if(text) {check(input===true);return true;}
  check(Array.isArray(input) && input.length>0 && input.length<=10);
  return Array.from(input,item=>{
    const {y,h,line,pixels,ink}=item;
    check(Object.keys(item).every(k=>['y','h','line','pixels','ink'].includes(k)) &&
      [y,h,ink].every(Number.isInteger) && y>=0 && h>0 && h<=24 && y+h<=height &&
      width<=640 && ink>=0 && ink<=255 && typeof line==='string' && identify(line) &&
      typeof pixels==='string' && pixels.length===width*h*2 && /^[0-9a-f]+$/.test(pixels));
    return {y,h,line,pixels,ink};
  });
}

export function visibleInterface(spec,f) {
  const rows=[];
  if(spec===true) {
    for(let y=0;y<f.height && rows.length<10;y++) {
      const row=Buffer.from(f.bytes.subarray(y*f.width,(y+1)*f.width)).toString('latin1')
        .replace(/^[\x00-\x20\xb3\xba]+|[\x00-\x20\xb3\xba]+$/g,'');
      const entry=identify(row);
      if(entry) rows.push(entry);
    }
  } else if(f.indices) for(const {y,h,line,pixels,ink} of spec) {
    if(tile(f,0,y,f.width,h)!==pixels) continue;
    const paper=parseInt(pixels.slice(0,2),16);
    if(f.palette && ![0,1,2].some(k=>Math.abs(f.palette[3*ink+k]-f.palette[3*paper+k])>=16)) continue;
    rows.push(identify(line));
  }
  const keys=rows.map(a=>a.key);
  return rows.filter(a=>!a.key || keys.indexOf(a.key)===keys.lastIndexOf(a.key));
}

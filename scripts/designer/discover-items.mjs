import {pixelWords} from './pixel-font.mjs';
import {standard} from './atlas.mjs';
import {tile} from '../../src/visual-hud.js';

function words(f,font,paper) {
  const {indices:d,width:W,height:H}=f,{w,h,table}=font;
  const columns=new Uint16Array(W),hits=[];
  let budget=12000;
  function glyph(x,y,ink) {
    let bits='';
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) bits+=d[(y+j)*W+x+i]===ink?'1':'0';
    return table.get(bits);
  }
  for(let bottom=0;bottom<H;bottom++) {
    for(let x=0;x<W;x++) {
      if(d[bottom*W+x]!==paper) columns[x]++;
      if(bottom>=h && d[(bottom-h)*W+x]!==paper) columns[x]--;
    }
    if(bottom<h-1) continue;
    const y=bottom-h+1;
    let gap=0;
    for(let left=0;left<W;left++) {
      if(!columns[left]) {gap++;continue;}
      const before=gap;
      gap=0;
      if(before<4 || left+3*w>W) continue;
      const colors=new Set();
      for(let j=0;j<h;j++) {
        const c=d[(y+j)*W+left];
        if(c!==paper) colors.add(c);
      }
      for(const ink of colors) for(let offset=0;offset<=Math.min(3,before-2);offset++) {
        if(--budget<0) return [];
        const x=left-offset;
        let line='',end=false;
        for(let i=x;i+w<=W && line.length<48;i+=w) {
          const ch=glyph(i,y,ink);
          if(!ch || (!line && !/[a-z]/i.test(ch))) break;
          if(ch===' ') {
            if(columns.subarray(i,i+w).some(Boolean)) break;
            if(line.endsWith(' ')) {end=true;break;}
          }
          line+=ch;
        }
        if(end && line.trim().length>=3) hits.push({x,y,ink,line:line.trim()});
        if(hits.length>256) return [];
      }
    }
  }
  return hits;
}

// Bound the picture by blank columns beside the first word and blank
// scanlines above and below. Refuse a clipped or text-sized component.
function picture(f,{x,y},font,paper) {
  const {indices:d,width:W,height:H}=f;
  const mid=y+Math.floor(font.h/2);
  const occupied=i=>{
    for(let j=y;j<y+font.h;j++) if(d[j*W+i]!==paper) return true;
    return false;
  };
  let right=x-1;
  while(right>=0 && x-right<=32 && !occupied(right)) right--;
  if(right<1 || x-right>32) return;
  let left=right;
  while(left>0 && occupied(left-1)) left--;
  if(!left || right-left+1>32) return;
  const row=j=>d.subarray(j*W+left,j*W+right+1).some(c=>c!==paper);
  if(!row(mid)) return;
  let top=mid,bottom=mid;
  while(top>0 && row(top-1)) top--;
  while(bottom<H-1 && row(bottom+1)) bottom++;
  const w=right-left+1,h=bottom-top+1;
  if(!top || bottom===H-1 || h<=font.h || h>32 || w<4 || Math.abs(top+bottom-2*mid)>5) return;
  return {x:left,y:top,w,h};
}

function discover(f,font,paper) {
  const hits=font.pixel?pixelWords(f,font):words(f,font,paper);
  const rows=[];
  for(const hit of hits) {
    const name=hit.line.replace(/\s+\[\d+g\]$/i,'').replace(/^(an?|the) +/i,'');
    if(!/^[a-z][a-z0-9 ._-]{1,31}$/i.test(name)) continue;
    const box=picture(f,hit,font,paper);
    if(!box) continue;
    if(rows.some(r=>r.y===box.y && r.x===box.x && r.name===name)) continue;
    rows.push({...box,name,base:hit.x,baseline:hit.y});
  }
  if(!rows.length || rows.length>16) return;
  const {base,baseline}=rows[0];
  const step=rows.length===1?rows[0].h:rows[1].baseline-baseline;
  if(rows.some((r,i)=>r.base!==base || r.baseline!==baseline+i*step)) return;
  if(rows.length===1 && !hits.some(a=>a.y<baseline && /\binventory\b/i.test(a.line))) return;
  // Use the union of the aligned pictures, including padding for small icons.
  const x=Math.min(...rows.map(r=>r.x))-1,y=Math.min(...rows.map((r,i)=>r.y-i*step));
  const w=Math.max(...rows.map(r=>r.x+r.w))-x;
  const h=Math.max(...rows.map((r,i)=>r.y+r.h-i*step))-y;
  if(w>32 || h>32 || step<h || y<0 || y+(rows.length-1)*step+h>f.height) return;
  return {x,y,w,h,step,rows};
}

export function discoverItems(frames,fonts=[]) {
  const f=frames[0],counts=new Uint32Array(256);
  for(const c of f.indices) counts[c]++;
  const paper=counts.indexOf(Math.max(...counts));
  if(counts[paper]<f.indices.length/4) return;
  const candidates=new Map();
  for(const font of [standard,...fonts.slice(0,6)]) {
    const first=discover(f,font,paper);
    if(!first) continue;
    const {x,y,w,h,step,rows}=first;
    const names=new Map();
    let valid=true;
    for(const frame of frames) {
      const layout=frame===f?first:discover(frame,font,paper);
      if(!layout || layout.rows.length!==rows.length || layout.step!==step || layout.x!==x || layout.y!==y || layout.w!==w || layout.h!==h) {valid=false;break;}
      for(const [i,r] of layout.rows.entries()) {
        const key=tile(frame,x,y+i*step,w,h);
        if(new Set(Buffer.from(key,'hex')).size<2 ||
           (names.has(key) && names.get(key)!==r.name)) {valid=false;break;}
        names.set(key,r.name);
      }
      if(!valid) break;
    }
    if(!valid || names.size>16 || new Set([...names.values()].map(n=>n.toLowerCase())).size!==names.size) continue;
    const rule={role:'items',x,y,length:w,items:{h,step,count:rows.length,tiles:[...names.keys()],names:[...names.values()]}};
    candidates.set(JSON.stringify(rule),rule);
  }
  if(candidates.size===1) return [...candidates.values()][0];
}

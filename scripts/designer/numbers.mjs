// Designer only. Classify isolated strokes, then save the exact observed
// masks. There is no shape classifier or counter prediction at runtime.
import {counterBoundary,maskAt} from '../../src/bitmap-font.js';

function digit(mask,pitch,h) {
  if(!mask) return;
  const rows=Array.from({length:h},(_,j)=>mask.slice(j*pitch,(j+1)*pitch));
  while(rows.length && !rows[0].includes('1')) rows.shift();
  while(rows.length && !rows.at(-1).includes('1')) rows.pop();
  h=rows.length;
  if(h<6) return;
  const left=Math.min(...rows.map(r=>r.indexOf('1')));
  if(left<0) return;
  const w=Math.max(...rows.map(r=>r.lastIndexOf('1')))-left+1;
  if(w<3 || w>h+1) return;
  const spans=rows.map(r=>[r.indexOf('1')-left,r.lastIndexOf('1')-left]);
  const full=j=>spans[j][1]-spans[j][0]>=w*.53;
  const reach=(start,end,k)=>spans.slice(Math.round(h*start),Math.round(h*end))
    .filter(s=>k?s[1]===w-1:s[0]===0).length;
  const top=full(0),bottom=full(h-1);
  if(w<=h*.56 && !top && bottom && spans.slice(3,-1).every(([l,r])=>r-l<w/2)) return '1';
  const ul=reach(.2,.46,0),ur=reach(.2,.46,1),ll=reach(.56,.81,0),lr=reach(.56,.81,1);
  const mid=rows.slice(Math.floor(h*.33),Math.ceil(h*.66));
  const bar=mid.some(r=>r.includes('1'.repeat(Math.ceil(w*.7))));
  if(!top && !bottom && bar && spans.at(-1)[0]>0) return '4';
  if(!top) return;
  if(!bottom && !ll && !lr && spans.at(-1)[1]<w-1) return '7';
  if(!bottom) return;
  if(!bar && ur && lr && !spans.slice(3,-3).some(([l])=>l===0)) return '3';
  if(ul && ur && ll && lr) return bar?'8':'0';
  if(ul && !ur && lr && bar) return ll?'6':'5';
  if(ur && !ll && lr && ul && bar) return '9';
  if(ur && !ll && lr && !bar) return '3';
  if(ur && !lr && spans.at(-2)[0]===0) return '2';
}

// Find compact, separated, two-colour components and group adjacent
// components on the same baseline. Bound scanning even on noisy scenes.
export function counters(f) {
  const {indices:d,width:w,height:h}=f;
  if(!d || w*h>1048576) return [];
  const seen=new Uint8Array(d.length),parts=[],q=new Int32Array(d.length);
  for(let i=0;i<d.length;i++) {
    if(seen[i]) continue;
    let n=1,x=i%w,end=x,bottom=Math.floor(i/w);
    const y=bottom,ink=d[i];
    seen[i]=1;q[0]=i;
    for(let j=0;j<n;j++) {
      const k=q[j],a=k%w,b=Math.floor(k/w);
      x=Math.min(x,a);end=Math.max(end,a);bottom=Math.max(bottom,b);
      for(let v=Math.max(0,b-1);v<=Math.min(h-1,b+1);v++)
        for(let u=Math.max(0,a-1);u<=Math.min(w-1,a+1);u++){
          const p=v*w+u;
          if(!seen[p] && d[p]===ink) {seen[p]=1;q[n++]=p;}
        }
    }
    const width=end-x+1,height=bottom-y+1;
    if(width<3 || width>14 || height<7 || height>24 || !x || !y || end+1>=w || bottom+1>=h) continue;
    const paper=d[y*w+x-1];
    if(paper===ink) continue;
    let clear=true;
    for(let b=y-1;b<=bottom+1 && clear;b++) for(let a=x-1;a<=end+1;a++) {
      const p=d[b*w+a];
      if(p!==paper && (p!==ink || b<y || b>bottom || a<x || a>end)) {clear=false;break;}
    }
    if(clear) parts.push({x,y,width,height,ink,paper});
    if(parts.length>512) return [];
  }
  const out=[];
  parts.sort((a,b)=>a.y-b.y || a.x-b.x);
  for(let i=0;i<parts.length;i++) {
    const {x,y,width,height:h,ink,paper}=parts[i];
    const next=parts[i+1];
    const pitch=next && next.y===y?next.x-x:Infinity;
    let length=1;
    if(pitch>width && pitch<=Math.min(16,width+4)) {
      while(i+length<parts.length) {
        const p=parts[i+length];
        if(p.x!==x+pitch*length || p.y!==y || p.height!==h || p.ink!==ink ||
           p.paper!==paper || p.width>pitch) break;
        length++;
      }
    }
    i+=length-1;
    if(length>9) continue;
    const font={w:length===1?width+1:pitch,h,ink,paper,scale:1};
    if(length===1 && h<24) font.h++;
    const rule={x,y:y-(font.h-h),length,font,role:'counter'};
    if(x+length*font.w>w || !counterBoundary(f,rule)) continue;
    if(readShapes(f,rule)) out.push(rule);
    if(out.length>=16) break;
  }
  return out;
}

export function readShapes(f,rule) {
  const {x,y,length,font}=rule;
  if(!f.indices || !counterBoundary(f,rule)) return;
  const glyphs={};
  let value='';
  for(let i=0;i<length;i++) {
    const mask=maskAt(f,x+i*font.w,y,font);
    const ch=digit(mask,font.w,font.h);
    if(!ch || (glyphs[ch] && glyphs[ch]!==mask)) return;
    glyphs[ch]=mask;
    value+=ch;
  }
  return {value,glyphs};
}

export function learnCounters(frames) {
  if(frames.length<2) return [];
  const result=[];
  for(const rule of counters(frames[0])) {
    const glyphs={},values=new Set();
    let valid=true;
    for(const f of frames) {
      const r=readShapes(f,rule);
      if(!r) {valid=false;break;}
      for(const [ch,mask] of Object.entries(r.glyphs)) {
        if(glyphs[ch] && glyphs[ch]!==mask) valid=false;
        glyphs[ch]=mask;
      }
      values.add(r.value);
    }
    if(valid && values.size>=2)
      result.push({...rule,font:{...rule.font,glyphs}});
  }
  return result;
}

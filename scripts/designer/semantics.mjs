import {captions,captionVisible} from '../../src/counter-caption.js';
import {readBitmap} from '../../src/bitmap-font.js';

// A caption may use a different colour and font from the learned digits.
// Search only the same baseline and reject suffixes and intervening ink.
function adjacent(f,r) {
  const {indices:d,width:w}=f,found=[];
  for(const scale of [1,2,3]) {
    const h=7*scale;
    if(h>r.font.h*2 || h*2<r.font.h) continue;
    const center=r.y+Math.floor((r.font.h-h)/2);
    for(let y=Math.max(0,center-2);y<=Math.min(center+2,f.height-h);y++) {
      const paper=d[y*w+r.x-1];
      for(let gap=0;gap<=16*scale;gap++) {
        const end=r.x-gap;
        if(end<12*scale) break;
        let blank=true;
        for(let j=0;j<h;j++) if(d[(y+j)*w+end-1]!==paper) {blank=false;break;}
        if(!blank) break;
        for(const word of Object.keys(captions)) for(const text of [word,word+':']) {
          const x=end-6*scale*text.length;
          if(x<0) continue;
          const ink=d[y*w+x]===paper?d[(y+scale)*w+x]:d[y*w+x];
          if(ink===paper) continue;
          const c={x,y,ink,paper,scale,text};
          if(!captionVisible(f,c)) continue;
          // Require a full character break before the label.
          let clear=true;
          for(let j=0;j<h;j++) for(let k=Math.max(0,x-2*scale);k<x;k++)
            if(d[(y+j)*w+k]!==paper) clear=false;
          if(clear) found.push(c);
        }
      }
    }
  }
  return found;
}

export function inferMeaning(frames,rule,clock) {
  const hits=frames.map(f=>adjacent(f,rule));
  if(hits.some(a=>a.length)) {
    const c=hits[0][0];
    if(!hits.every(a=>a.length===1 && JSON.stringify(a[0])===JSON.stringify(c)))
      return {reason:'Caption changed or was ambiguous'};
    return {meaning:captions[c.text.replace(':','')],caption:c,reason:'Visible caption '+c.text};
  }
  const values=frames.map(f=>Number(readBitmap(f,rule)));
  const dt=frames.slice(1).map((f,i)=>clock.get(f)-clock.get(frames[i]));
  const changes=values.slice(1).map((v,i)=>v-values[i]);
  if(dt.length>=4 && dt.every(t=>t>=800 && t<=1200) &&
      Math.abs(changes[0])===1 && changes.every(n=>n===changes[0]))
    return {meaning:'timer',reason:'One step per second across '+dt.length+' intervals'};
  if(rule.length>=6 && values[0]===0 && dt.length>=5 &&
      dt.every(t=>t>0) && dt.filter(t=>t<500).length>=3 &&
      Math.max(...dt)>Math.max(750,4*Math.min(...dt)) && changes.every(n=>n>0))
    return {meaning:'score',reason:'Wide zero-padded value increasing in bursts'};
  return {reason:'Insufficient evidence for a specific label'};
}

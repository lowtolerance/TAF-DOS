import {validateEnhancement,createFrameReader} from '../../src/enhancement.js';
import {proportionalSpec,splitRow,readProportional} from '../../src/proportional.js';
import {validateHud} from '../../src/hud.js';

function check(ok,message) {if(!ok) throw Error(message);}
function rectangle(f,box) {
  const {x,y,w,h}=box??{};
  check(f.mode==='graphics' && f.indices && [x,y,w,h].every(Number.isInteger) &&
    x>=0 && y>=0 && w>0 && h>0 && w<=640 && h<=32 && x+w<=f.width && y+h<=f.height,
    'Select one indexed row up to 640 × 32 pixels.');
  return {x,y,w,h};
}

// Keep frames with identical text and moving scenery. Return candidate
// palette indices, never a capture. Authors review the list before binding.
export function inferInks(frame,box,samples) {
  const {x,y,w,h}=rectangle(frame,box);
  const peers=samples.filter(f=>f!==frame && f.indices && f.width===frame.width && f.height===frame.height);
  check(peers.length,'Keep a matching capture first.');
  const stable=new Map(),moving=new Set();
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const k=(j+y)*frame.width+x+i,v=frame.indices[k];
    if(peers.every(f=>f.indices[k]===v)) stable.set(v,(stable.get(v)??0)+1);
    else {moving.add(v);for(const f of peers) moving.add(f.indices[k]);}
  }
  const inks=[...stable.keys()].filter(v=>!moving.has(v) && stable.get(v)>=2).sort((a,b)=>a-b);
  check(moving.size && inks.length && inks.length<=8,'No clear separation. Keep the lettering still or specify ink indices.');
  return {inks};
}

export function bindProportional(frame,{box,role,adaptive,sample,scene},sequence=[]) {
  const {x,y,w,h}=rectangle(frame,box);
  check(adaptive && adaptive.h===h,'The selected height must match the alphabet.');
  if(sample) {
    check(typeof sample==='string' && /^[!-~]{1,40}$/.test(sample),'Label 1–40 glyphs without spaces.');
    const glyphs={...adaptive.glyphs};
    const base=proportionalSpec({...adaptive,glyphs:adaptive.glyphs??{'!':'1'.repeat(h)}});
    const parts=splitRow(frame,{x,y,length:w,adaptive:base});
    check(parts.length===sample.length,'Label each separated glyph once. Check ink indices and spacing.');
    parts.forEach(({mask},i)=>{
      const ch=sample[i];
      check(!glyphs[ch] || glyphs[ch]===mask,'Conflicting masks for one character.');
      glyphs[ch]=mask;
    });
    adaptive={...adaptive,glyphs};
  }
  const [rule]=validateHud([{role,x,y,length:w,adaptive}],'graphics',frame.width,frame.height);
  const result=readProportional(frame,rule);
  if(!result.accepted && !sample && scene && adaptive.frames && sequence.length) {
    const read=createFrameReader(validateEnhancement({version:1,scenes:[{...scene,hud:[rule]}]}));
    let view;
    for(const item of sequence) view=read(item.frame,item.time);
    const row=view?.hud?.[0];
    if(row?.temporal) return {rule,value:row.value,confidence:row.confidence,temporal:true};
  }
  check(result.accepted,(result.reason||'No match')+' at '+result.confidence+'%. Check the selection.');
  return {rule,value:result.value,confidence:result.confidence};
}

import {iconRows} from './icons.mjs';
import {detectBitmap} from './ocr.mjs';
// Designer only. Prefer labeled DOS values and bounded, uniform bars.
// Unlabeled bars stay generic until the author assigns a role.
import {validateHud} from '../../src/hud.js';

const names={hp:'health',health:'health',life:'health',lives:'lives',tries:'tries',time:'timer',timer:'timer',sequence:'sequence',points:'score',armor:'armor',armour:'armor',
  ammo:'ammo',ammunition:'ammo',score:'score',fuel:'fuel',mp:'mana',mana:'mana',
  inventory:'inventory',items:'inventory',pack:'inventory',dialogue:'dialogue',says:'dialogue',menu:'menu'};
const pattern=new RegExp('\\b('+Object.keys(names).join('|')+')\\s*[:=]\\s*','gi');
const spaced=/\b(hp|health|life|lives|tries|time|timer|sequence|points|armor|armour|ammo|ammunition|score|fuel|mp|mana)\b\s+(?=\d)/gi;
function textBindings(f,automatic) {
  const items=[];
  for(let y=0;y<f.height && items.length<8;y++) {
    const row=Array.from(f.bytes.subarray(y*f.width,(y+1)*f.width),b=>b>=32&&b<=126?String.fromCharCode(b):' ').join('');
    function endOfField(start) {
      for(let i=start;i<f.width;i++) if([179,186].includes(f.bytes[y*f.width+i])) return i;
      return f.width;
    }
    const matches=[...row.matchAll(pattern)];
    if(automatic) matches.push(...row.matchAll(spaced));
    matches.sort((a,b)=>a.index-b.index);
    for(const [i,m] of matches.entries()) {
      const role=names[m[1].toLowerCase()],x=m.index+m[0].length;
      if(x>=f.width) continue;
      const start=m[0].trimEnd();
      const numeric=!['inventory','dialogue','menu'].includes(role);
      if(numeric && !/^\d/.test(row.slice(x))) continue;
      const pos=m.index+start.length;
      const length=Math.min(matches[i+1]?.index??f.width,endOfField(pos))-pos;
      if(length>0 && start.length<=32) items.push({role,x:pos,y,prefix:start,length});
    }
    if(!matches.length) {
      const menu=/^\s*\[[a-z0-9]\]\s*\S/i.test(row);
      const talk=/^\s*(?:[A-Za-z]{2,18}:\s*["']|["'].+["']\s*$)/.test(row);
      if(menu||talk) {
        const x=row.search(/\S/);
        items.push({role:menu?'menu':'dialogue',x,y,length:endOfField(x)-x});
      }
    }
  }
  return items.slice(0,8);
}

function indexedBindings(f,full=false,vertical=false) {
  const {indices,width:w,height:h}=f,items=[];
  if(!indices) return items;
  // A filled and an empty run, enclosed by the same contrasting index on
  // all four sides. Require at least three identical interior scanlines.
  for(let y=1;y<h-3 && items.length<4;y++) {
    let x=1;
    while(x<w-12 && items.length<4) {
      const start=x,base=y*w,fill=indices[base+x],border=indices[base+x-1];
      while(x<w && indices[base+x]===fill) x++;
      if(fill===border || x>=w || x-start<2) continue;
      const empty=indices[base+x];
      if(empty===border) continue;
      let end=x;
      while(end<w && indices[base+end]===empty) end++;
      if(end>=w || end-x<2 || end-start<12 || indices[base+end]!==border) continue;
      const flat=r=>indices.subarray(r*w+start-1,r*w+end+1).every(v=>v===border);
      if(!flat(y-1)) continue;
      let bottom=y+1;
      const sample=indices.subarray(base+start-1,base+end+1);
      while(bottom<h && bottom-y<=32 && sample.every((v,i)=>indices[bottom*w+start-1+i]===v)) bottom++;
      if(bottom<h && bottom-y>=3 && bottom-y<=32 && flat(bottom)) {
        if(!full) items.push({role:'meter',x:start,y:Math.floor((bottom+y-1)/2),length:end-start,fill,empty});
        else if(end-start<=1024) items.push({role:'gauge',x:vertical?y:start,y:vertical?w-end:y,
          length:end-start,meaning:'meter',visual:{vertical,thickness:bottom-y,border,fill,empty}});
      }
    }
  }
  return items;
}

export function recognize(f,automatic=false) {
  const rules=f.mode==='text'?textBindings(f,automatic):[...detectBitmap(f),...indexedBindings(f)].slice(0,8);
  return rules.length?validateHud(rules,f.mode,f.width,f.height):[];
}

// Rotate the scan so bottom-up fill becomes left-to-right.
export function gauges(f) {
  const indices=new Uint8Array(f.indices.length);
  for(let y=0;y<f.height;y++) for(let x=0;x<f.width;x++)
    indices[x*f.height+f.height-1-y]=f.indices[y*f.width+x];
  return [...indexedBindings(f,true),...indexedBindings({width:f.height,height:f.width,indices},true,true)];
}

// Single-frame designer action. Keep established OCR before optional visuals.
export function detectFields(f) {
  if(f.mode!=='graphics' || !f.indices || f.indices.length>1048576) return recognize(f);
  const bars=gauges(f),rows=iconRows(f,bars);
  const rules=[...detectBitmap(f),...rows,...bars].slice(0,8);
  return rules.length?validateHud(rules,f.mode,f.width,f.height):[];
}

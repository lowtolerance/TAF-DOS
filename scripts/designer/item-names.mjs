import {fontSpec,readBitmap} from '../../src/bitmap-font.js';
import {tile,readVisual} from '../../src/visual-hud.js';

function check(ok) {if(!ok) throw Error('Check inventory caption grid, font and icon bounds.');}
function caption(f,c,dy=0) {
  const {x,length,shadow}=c,y=c.y+dy,font=fontSpec(c.font);
  const w=length*font.w*font.scale,h=font.h*font.scale;
  check([x,y,length].every(Number.isInteger) && length>=2 && length<=48 &&
    x>=0 && y>=0 && x+w<=f.width && y+h<=f.height);
  const data=Buffer.alloc(w*h);
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const b=f.indices[(y+j)*f.width+x+i];
    data[j*w+i]=b===shadow?font.paper:b;
  }
  const raw=readBitmap({width:w,height:h,indices:data},{x:0,y:0,font,length})?.trim();
  const name=raw?.replace(/\s+\[\d+g\]$/i,'').replace(/^(an?|the) +/i,'');
  if(name && /^[a-z][a-z0-9 ._-]{1,31}$/i.test(name)) return name;
}

// Only a one-to-one mapping survives. Don't guess from observation order.
function unique(pairs) {
  return pairs.filter(([k,n])=>!pairs.some(([a,b])=>
    (a===k)!==(b.toLowerCase()===n.toLowerCase())));
}
export function namePack(rule,frames,grid) {
  const pairs=[];
  for(const f of frames) {
    const r=readVisual(f,rule);
    if(!r || r.active<0) continue;
    const name=caption(f,grid);
    if(name) pairs.push([r.ids[r.active],name]);
  }
  applyNames(rule,pairs);
}
function applyNames(rule,pairs) {
  const names=rule.visual.names.slice();
  for(const [id,name] of unique(pairs)) if(name.length<=12) names[id]=name;
  if(new Set(names.map(n=>n.toLowerCase())).size===names.length) rule.visual.names=names;
}

export function itemList(frames,{icon,caption:grid}) {
  const {x,y,w,h,step,count}=icon;
  check([x,y,w,h,step,count].every(Number.isInteger) && x>=0 && y>=0 &&
    w>=2 && w<=32 && h>=2 && h<=32 && step>=h && count>=1 && count<=16 &&
    frames.every(f=>x+w<=f.width && y+h+(count-1)*step<=f.height));
  const pairs=[];
  for(const f of frames) for(let i=0;i<count;i++) {
    const name=caption(f,grid,i*step);
    const key=tile(f,x,y+i*step,w,h);
    if(name && new Set(Buffer.from(key,'hex')).size>1) pairs.push([key,name]);
  }
  const items=[...new Map(unique(pairs))];
  if(!items.length || items.length>16) return;
  return {role:'items',x,y,length:w,items:{h,step,count,tiles:items.map(p=>p[0]),names:items.map(p=>p[1])}};
}

// Look for one fixed-pitch ITEM: field. A second label is ambiguous.
export function findCaption(f) {
  const {width:w,height:h,indices:d}=f;
  let found;
  for(let y=0;y<=h-7;y++) for(let x=0;x<=w-48;x++) {
    const i=y*w+x,paper=d[i],ink=d[i+1];
    if(ink===paper || d[i+2]!==ink || d[i+3]!==ink || d[i+4]!==paper ||
       d[i+w+1]!==paper || d[i+w+2]!==ink || d[i+w+3]!==paper) continue;
    const font={w:6,h:7,ink,paper,scale:1};
    if(readBitmap(f,{x,y,font,length:5})!=='ITEM:') continue;
    if(found) return;
    found={x:x+30,y,font};
  }
  return found;
}

export function automaticNames(rule,frames,field) {
  if(!field) return;
  // Require a complete printable run ending at a blank cell, never a prefix.
  const pairs=[];
  for(const f of frames) {
    const r=readVisual(f,rule);
    if(!r || r.active<0 || readBitmap(f,{...field,x:field.x-30,length:5})!=='ITEM:') continue;
    let name='';
    for(let j=0;j<14;j++) {
      const ch=readBitmap(f,{...field,x:field.x+j*6,length:1});
      if(!ch) break;
      if(ch===' ' && name) {
        const next=readBitmap(f,{...field,x:field.x+(j+1)*6,length:1});
        if(next===' ' || field.x+(j+1)*6===f.width) {
          if(/^[A-Z][A-Z0-9 ._-]{1,11}$/.test(name)) pairs.push([r.ids[r.active],name]);
          break;
        }
      }
      if(ch!==' ' || name) name+=ch;
    }
  }
  if(new Set(pairs.map(p=>p[0])).size>=2) applyNames(rule,pairs);
}

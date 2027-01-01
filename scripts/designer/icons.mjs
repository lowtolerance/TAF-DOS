import {normalizeSlot} from '../../src/inventory.js';
import {tile} from '../../src/visual-hud.js';

// Search the top and bottom HUD bands for separated components on a
// uniform backing. Ignore partial regions, touching icons and dense scenes.
function components(f) {
  const {indices:d,width:w,height:h}=f;
  const seen=new Uint8Array(d.length),q=new Int32Array(d.length),parts=[];
  const band=Math.ceil(h/4);
  for(const top of [0,h-band]) {
    const freq=new Uint32Array(256);
    for(let k=top*w;k<(top+band)*w;k++) freq[d[k]]++;
    const paper=freq.indexOf(Math.max(...freq));
    if(freq[paper]<w*band/3) continue;
    for(let i=top*w;i<(top+band)*w;i++) {
      if(seen[i] || d[i]===paper) continue;
      let x=i%w,y=Math.floor(i/w),r=x,b=y,n=1;
      seen[i]=1;q[0]=i;
      for(let j=0;j<n;j++) {
        const k=q[j],a=k%w,c=Math.floor(k/w);
        x=Math.min(x,a);r=Math.max(r,a);b=Math.max(b,c);
        for(let v=Math.max(top,c-1);v<=Math.min(top+band-1,c+1);v++)
          for(let u=Math.max(0,a-1);u<=Math.min(w-1,a+1);u++) {
            const p=v*w+u;
            if(!seen[p] && d[p]!==paper) {seen[p]=1;q[n++]=p;}
          }
      }
      const width=r-x+1,height=b-y+1;
      if(width<3 || height<4 || width>32 || height>32 || y===top || b===top+band-1) continue;
      if(parts.some(p=>p.x<=x && p.y<=y && p.x+p.w>r && p.y+p.h>b)) continue;
      const key=tile(f,x,y,width,height);
      parts.push({x,y,w:width,h:height,paper,key,kind:shape(key,width,height,paper)});
      if(parts.length>256) return [];
    }
  }
  return parts;
}

function shape(key,w,h,paper) {
  const bytes=Buffer.from(key,'hex'),rows=[];
  let framed=w>=6 && h>=6;
  for(let j=0;j<h;j++) {
    const row=bytes.subarray(j*w,(j+1)*w);
    if(row.some((v,i)=>(!j || !i || j===h-1 || i===w-1) && v!==bytes[0])) framed=false;
    rows.push(Array.from(row,c=>c===paper?'0':'1').join(''));
  }
  if(framed && bytes[0]!==paper) return 'inventory';
  const span=i=>rows[i].lastIndexOf('1')-rows[i].indexOf('1')+1;
  if(h>=5 && w>=5 && /1+0+1/.test(rows[0]) && span(h-1)<=w/3 &&
      rows.slice(1,Math.ceil(h/2)+1).includes('1'.repeat(w)) &&
      span(h-2)>span(h-1)) return 'health';
  if(h>=7 && h>=w*1.6 && span(0)<w && span(h-1)===w &&
      rows.slice(Math.floor(h/3)).every(row=>!row.includes('0'))) return 'ammo';
  if(w>=8 && Math.abs(w-h)<=2 && span(0)<=w/2 && span(h-1)<=w/2 &&
      span(Math.floor(h/2))===w && new Set(bytes).size>=4) return 'lives';
}

export function iconRows(f,bars=[]) {
  const parts=components(f),rules=[];
  for(const bar of bars) {
    const icons=parts.filter(p=>p.kind==='health' && p.x+p.w<=bar.x && bar.x-p.x-p.w<=12 &&
      Math.abs((p.y+p.h/2)-(bar.y+(bar.visual.vertical?bar.length:bar.visual.thickness)/2))<=p.h/2);
    if(icons.length===1) bar.meaning='health';
  }
  for(let i=0;i<parts.length;i++) {
    const {x,y,w,h,paper,key,kind}=parts[i];
    if(!kind) continue;
    const row=parts.filter(p=>p.y===y && p.h===h && p.w===w &&
      p.x>=x && p.kind===kind && (kind==='inventory' || p.key===key)).sort((a,b)=>a.x-b.x);
    if(row.length<2) continue;
    const step=row[1].x-x;
    if(step<=w || step>Math.min(w+12,48) || rules.some(r=>r.y===y && x<r.x+r.visual.count*r.visual.step)) continue;
    let count=2;
    while(count<row.length && row[count].x===x+count*step) count++;
    if(count>16) continue;
    let empty=Buffer.alloc(w*h,paper).toString('hex'),tiles=[key];
    if(kind==='inventory') {
      const keys=[...new Set(row.slice(0,count).map(p=>p.key))];
      const blanks=keys.filter(k=>{
        const d=Buffer.from(k,'hex');
        return d[0]!==d[w+1] && d.every((v,j)=>j<w || j>=w*(h-1) || !(j%w) || j%w===w-1 || v===d[w+1]);
      });
      if(blanks.length!==1 || keys.length<2 || count<3) continue;
      empty=blanks[0];tiles=keys.filter(k=>k!==empty);
    }
    rules.push({role:'icons',x,y,length:w,meaning:kind,visual:{h,step,count,paper,empty,tiles}});
    if(rules.length===4) break;
  }
  return rules;
}


// Pool artwork across captures, including full packs without a blank slot.
export function learnInventory(rule,frames) {
  const {visual:v,x,y,length:w}=rule;
  const border=parseInt(v.empty.slice(0,2),16),items=new Set(),colors=new Set();
  for(const f of frames) {
    let marked=false;
    for(let i=0;i<v.count;i++) {
      const slot=normalizeSlot(tile(f,x+i*v.step,y,w,v.h),w,border);
      if(!slot) return false;
      if(slot.color!==border) {
        if(marked || slot.color===v.paper || slot.key===v.empty) return false;
        marked=true;
        colors.add(slot.color);
      }
      if(slot.key!==v.empty) items.add(slot.key);
    }
  }
  if(colors.size>1 || !items.size || items.size>16) return false;
  v.tiles=[...items];
  v.names=v.tiles.map((_,i)=>'Item '+(i+1));
  if(colors.size) v.highlight=[...colors][0];
  return true;
}

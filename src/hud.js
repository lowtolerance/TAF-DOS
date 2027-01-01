import {inventoryHud,textPack} from './inventory.js';
import {visualSpec,readVisual,itemSpec,readItems} from './visual-hud.js';
import {captions,captionVisible} from './counter-caption.js';
import {temporalReading} from './temporal.js';
import {proportionalSpec,readProportional} from './proportional.js';
import {counterBoundary,fontSpec,readBitmap,endsAtGap} from './bitmap-font.js';
// D20 runtime. All coordinates and role assignments come from the reviewed
// package. No inference, provider, host callbacks or cross-frame state.
export const roles=Object.freeze(['health','armor','ammo','score','fuel','mana','meter','inventory','dialogue','menu','healthMax','slot','counter','lives','timer','tries','sequence']);
const labels=['HP','ARM','AMMO','SCORE','FUEL','MP','LEVEL','PACK','TALK','MENU','MAX HP','SLOT','NUMBER','LIVES','TIME','TRIES','SEQUENCE'];
const numeric=role=>roles.indexOf(role)<7 || role==='healthMax' || roles.indexOf(role)>=roles.indexOf('counter');
function check(ok) {if(!ok) throw Error('Invalid HUD binding');}
export function validateHud(items,mode,width,height) {
  check(Array.isArray(items) && items.length>0 && items.length<=8);
  const text=mode==='text';
  return Array.from(items,item=>{
    if(text && item?.role==='pack' && Object.keys(item).length===1) return {role:'pack'};
    if(!text && item?.role==='items') return itemSpec(item,width,height);
    if(!text && ['icons','gauge'].includes(item?.role)) return visualSpec(item,width,height);
    if(!text && item?.role==='slot') {
      const {x,y,length,slots}=item;
      check(Object.keys(item).every(k=>['x','y','length','role','slots'].includes(k)) &&
        slots && Object.keys(slots).every(k=>['h','step','tiles'].includes(k)));
      const {h,step,tiles}=slots;
      check([x,y,length,h,step].every(Number.isInteger) && x>=0 && y>=0 &&
        length>=4 && length<=32 && h>=4 && h<=32 && step>h && x+length<=width &&
        Array.isArray(tiles) && tiles.length>=3 && tiles.length<=16 &&
        y+(tiles.length-1)*step+h<=height);
      const pairs=Array.from(tiles,pair=>{
        check(Array.isArray(pair) && pair.length===2 && pair[0]!==pair[1] &&
          Array.from(pair).every(t=>typeof t==='string' && t.length===2*h*length && /^[0-9a-f]+$/.test(t)));
        return [...pair];
      });
      return {role:'slot',x,y,length,slots:{h,step,tiles:pairs}};
    }
    check(item && item.role!=='slot' && Object.getPrototypeOf(item)===Object.prototype && Object.keys(item).every(k=>
      ['role','x','y','length',...(text?['prefix']:Object.hasOwn(item,'adaptive')?['adaptive']:item.font?['font','prefix',...(item.role==='counter'?['meaning','caption']:[])]:['fill','empty'])].includes(k)));
    const {role,x,y,length,prefix,fill,empty}=item;
    check(roles.includes(role) && [x,y,length].every(Number.isInteger) &&
      x>=0 && y>=0 && y<height && length>0 && x+length<=width);
    if(role==='counter') check(!text && item.font && !item.adaptive && prefix===undefined &&
      length<=9 && (item.font.scale??1)===1 && item.font.glyphs && Object.keys(item.font.glyphs).every(k=>/^[0-9]$/.test(k)));
    if(!text && Object.hasOwn(item,'adaptive')) {
      const adaptive=proportionalSpec(item.adaptive);
      check(length<=640 && y+adaptive.h<=height);
      if(adaptive.revision) {
        const [u,v]=adaptive.revision;
        const outside=(a,b)=>u+2<=a || u>=a+length || v<b || v>=b+adaptive.h;
        check(u+2<=width && v<height && outside(x,y) &&
          (!adaptive.copy || outside(...adaptive.copy)));
      }
      if(adaptive.copy) {
        const [u,v]=adaptive.copy;
        check(u+length<=width && v+adaptive.h<=height &&
          (u+length<=x || x+length<=u || v+adaptive.h<=y || y+adaptive.h<=v));
      }
      if(adaptive.tile) {
        const [u,v,w,h]=adaptive.tile;
        check(u+w<=width && v+h<=height &&
          (u+w<=x || x+length<=u || v+h<=y || y+adaptive.h<=v));
      }
      return {role,x,y,length,adaptive};
    }
    if(!text && item.font) {
      const font=fontSpec(item.font);
      check(length<=40 && x+length*font.w*font.scale<=width && y+font.h*font.scale<=height);
      if(prefix!==undefined) check(typeof prefix==='string' && /^[ -~]{1,12}$/.test(prefix) &&
        x>=prefix.length*font.w*font.scale);
      if(role==='counter') {
        const {meaning,caption:c}=item;
        check(meaning===undefined || Object.values(captions).includes(meaning));
        if(c!==undefined) {
          check(c && Object.getPrototypeOf(c)===Object.prototype &&
            Object.keys(c).every(k=>['x','y','ink','paper','scale','text'].includes(k)) &&
            typeof c.text==='string' && /^[A-Z]+:?$/.test(c.text) &&
            Object.hasOwn(captions,c.text.replace(':','')) &&
            [c.x,c.y,c.ink,c.paper,c.scale].every(Number.isInteger) &&
            c.x>=0 && c.y>=0 && c.ink>=0 && c.paper>=0 && c.ink<256 && c.paper<256 &&
            c.ink!==c.paper && c.scale>=1 && c.scale<=3 &&
            c.x+c.text.length*6*c.scale<=x && c.y+7*c.scale<=height);
        }
        return {role,x,y,length,font,...(meaning?{meaning}:{}),...(c?{caption:{...c}}:{})};
      }
      return {role,x,y,length,font,...(prefix!==undefined?{prefix}:{})};
    }
    if(text) {
      if(prefix!==undefined) check(typeof prefix==='string' && /^[ -~]{1,32}$/.test(prefix) && prefix.length<=x);
      return {role,x,y,length,...(prefix!==undefined?{prefix}:{})};
    }
    check(numeric(role) && length>=2 && fill!==empty &&
      [fill,empty].every(i=>Number.isInteger(i) && i>=0 && i<256));
    return {role,x,y,length,fill,empty};
  });
}

export function readHud(rules,frame,read,diagnostics=[],history) {
  const result=[];
  for(const rule of rules) {
    const {role,x,y,length,prefix,fill,empty,font,adaptive}=rule;
    if(role==='pack') {result.push(...textPack(frame));continue;}
    if(rule.items) {result.push(...readItems(frame,rule));continue;}
    if(rule.visual) {
      const reading=readVisual(frame,rule);
      if(rule.visual.names) result.push(...inventoryHud(rule,reading,history));
      else if(reading) result.push({role:rule.meaning,label:labels[roles.indexOf(rule.meaning)],...reading});
      continue;
    }
    if(rule.slots) {
      const {h,step,tiles}=rule.slots;
      let selected=0;
      for(const [i,pair] of tiles.entries()) {
        let key='';
        for(let j=0;j<h;j++) {
          const k=(y+i*step+j)*frame.width+x;
          key+=Buffer.from(frame.indices.subarray(k,k+length)).toString('hex');
        }
        if(key===pair[0]) continue;
        if(selected || key!==pair[1]) {selected=0;break;}
        selected=i+1;
      }
      if(selected) result.push({role,label:'SLOT',value:String(selected)});
      continue;
    }
    let report,decoded;
    if(adaptive) {
      const result=history && adaptive.frames?temporalReading(history,frame,rule):readProportional(frame,rule);
      report={role,x,y,confidence:result.confidence,accepted:false,reason:result.reason??'Invalid value'};
      if(result.temporal) Object.assign(report,{temporal:true,expires:result.expires});
      diagnostics.push(report);
      if(!result.accepted) continue;
      decoded=result.value;
    }
    let value,ratio;
    if(frame.mode==='graphics' && !font && !adaptive) {
      const offset=y*frame.width+x;
      let i=0;
      while(i<length && frame.indices[offset+i]===fill) i++;
      const filled=i;
      while(i<length && frame.indices[offset+i]===empty) i++;
      if(i!==length) continue;
      ratio=filled/length;
      value=Math.round(ratio*100)+'%';
    } else {
      if(role==='counter' && (!counterBoundary(frame,rule) || (rule.caption && !captionVisible(frame,rule.caption)))) continue;
      if(font && prefix) {
        const pitch=font.w*font.scale;
        if(readBitmap(frame,{font,x:x-pitch*prefix.length,y,length:prefix.length})!==prefix) continue;
        // A new glyph after the captured field could turn 9 into 10. Never
        // show a truncated number when the next cell is also a digit.
        if(!endsAtGap(frame,{x,y,length,font})) continue;
      } else if(prefix && read(x-prefix.length,y,prefix.length)!==prefix) continue;
      value=decoded??(font?readBitmap(frame,{x,y,length,font}):read(x,y,length))?.trim();
      if(!value) continue;
      if(numeric(role)) {
        const m=/^(\d{1,9})(?:\s*\/\s*(\d{1,9})|(%))?(?=\s|$|[|║│])/.exec(value);
        if (!m || ((font||adaptive) && m[0]!==value) || (m[2] && !Number(m[2]))) continue;
        value=m[0].replaceAll(' ','');
        if(m[2]||m[3]) ratio=Math.min(1,Number(m[1])/Number(m[2]||100));
      }
    }
    if(report) {report.accepted=true;delete report.reason;}
    const displayRole=rule.meaning??role;
    result.push({role:displayRole,...(report?{confidence:report.confidence}:{}),...(report?.temporal?{temporal:true,expires:report.expires}:{}),
      label:labels[roles.indexOf(displayRole)]+(report?.temporal?'~':''),value,...(ratio!==undefined?{ratio}:{})});
  }
  return result;
}

// Each run is printable native text. A host can reserve these rows under
// a bitmap or paint the same runs into a cell-only terminal.
export function hudRows(view,cols) {
  if(!view?.hud?.length || !Number.isInteger(cols) || cols<20) return [];
  const rows=[];
  let x=0;
  for(const {role,label,value,ratio} of view.hud) {
    const wide=!numeric(role) || value.length>11;
    const width=wide?cols:Math.floor(cols/(cols>=76?3:cols>=40?2:1));
    if(!x || x+width>cols) {rows.push([]);x=0;}
    const row=rows.at(-1);
    const put=(pos,text,fg)=>row.push({x:x+pos,text,fg,bg:4});
    put(0,' '+label+' ',11);
    const start=label.length+2, room=width-start-1;
    const shown=value.length<=room?value.slice(0,room):value.slice(0,room-3)+'...';
    const color=ratio!==undefined && ratio<=.25 && role!=='score'?14:15;
    put(start,shown,color);
    const size=Math.min(12,room-shown.length-1);
    if(ratio!==undefined && size>=3) {
      const count=Math.round(size*ratio);
      put(start+shown.length+1,'█'.repeat(count)+'░'.repeat(size-count),color===14?14:10);
    }
    x=(x+width)%cols;
  }
  return rows;
}

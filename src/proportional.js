// D22. Indexed color separation, column segmentation and deterministic
// template matching. All masks are column-major so a glyph carries its width.
import {builtIn} from './bitmap-font.js';

const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
function check(ok) {if(!ok) throw Error('Invalid proportional OCR settings');}

export function proportionalSpec(input) {
  check(input && Object.getPrototypeOf(input)===Object.prototype &&
    Object.keys(input).every(k=>['inks','h','threshold','space','glyphs'].includes(k)));
  const {inks,h,threshold=95,space=0,glyphs}=input;
  check(Array.isArray(inks) && integer(inks.length,1,8) &&
    new Set(inks).size===inks.length && Array.from(inks).every(i=>integer(i,0,255)));
  check(integer(h,1,32) && integer(threshold,75,100) && integer(space,0,64));
  const spec={inks:[...inks],h,threshold,space};
  if(glyphs===undefined) {
    check([7,14,21,28].includes(h));
    return spec;
  }
  check(glyphs && Object.getPrototypeOf(glyphs)===Object.prototype &&
    integer(Object.keys(glyphs).length,1,94));
  const seen=new Set();
  spec.glyphs={};
  for(const ch of Object.keys(glyphs).sort()) {
    const mask=glyphs[ch];
    check(/^[!-~]$/.test(ch) && typeof mask==='string' && integer(mask.length/h,1,32) &&
      /^[0-8]+$/.test(mask) && !seen.has(mask));
    for(let i=0;i<mask.length;i+=h) {
      const col=mask.slice(i,i+h);
      check(/[1-8]/.test(col) && [...col].every(c=>Number(c)<=inks.length));
    }
    seen.add(mask);
    spec.glyphs[ch]=mask;
  }
  return spec;
}

export function splitRow(frame,{x,y,length,adaptive}) {
  const {indices,width,height}=frame;
  const {h,inks}=adaptive;
  if(!indices || indices.length!==width*height || !integer(length,1,640) ||
    !integer(x,0,width-length) || !integer(y,0,height-h)) return [];
  const colors=new Uint8Array(256);
  inks.forEach((v,i)=>{colors[v]=i+1;});
  const parts=[];
  let gap=0;
  for(let i=0;i<length;i++) {
    let col='',ink=false;
    for(let j=0;j<h;j++) {
      const c=colors[indices[(y+j)*width+x+i]];
      col+=c;
      if(c) ink=true;
    }
    if(!ink){gap++;continue;}
    if(!parts.length || gap) parts.push({gap,mask:''});
    const part=parts.at(-1);
    part.mask+=col;
    if(parts.length>40 || part.mask.length>32*h) return [];
    gap=0;
  }
  return parts;
}

const stock=new Map();
function alphabet(h) {
  if(!stock.has(h)) {
    const table={},scale=h/7;
    for(const [ch,bits] of Object.entries(builtIn)) {
      if(ch===' ') continue;
      let mask='';
      for(let x=0;x<5;x++) {
        let col='';
        for(let y=0;y<7;y++) col+=bits[y*6+x].repeat(scale);
        if(col.includes('1')) mask+=col.repeat(scale);
      }
      table[ch]=mask;
    }
    stock.set(h,table);
  }
  return stock.get(h);
}

// Foreground intersection over union. Custom masks also distinguish color
// classes. Empty background never inflates a score.
function similarity(mask,template,custom) {
  let hit=0,total=0;
  for(let i=0;i<mask.length;i++) {
    const a=mask[i],b=template[i];
    if(a==='0' && b==='0') continue;
    total++;
    if(a!=='0' && b!=='0' && (!custom || a===b)) hit++;
  }
  return Math.floor(100*hit/total);
}
export function readProportional(frame,rule) {
  const {glyphs,h,space,threshold}=rule.adaptive;
  const parts=splitRow(frame,rule);
  const reject=(reason,confidence=0)=>({accepted:false,confidence,reason});
  if(!parts.length) return reject('No usable glyphs');
  const table=Object.entries(glyphs??alphabet(h));
  let value='',confidence=100;
  for(const {mask,gap} of parts) {
    let best=0,second=0,char='';
    for(const [ch,t] of table) {
      if(mask.length!==t.length) continue;
      const score=similarity(mask,t,!!glyphs);
      if(score>best) {second=best;best=score;char=ch;}
      else second=Math.max(second,score);
    }
    confidence=Math.min(confidence,best);
    if(best<threshold) return reject('Below threshold',confidence);
    if(best-second<4) return reject('Ambiguous glyph',confidence);
    if(space && gap>=space && value) value+=' ';
    value+=char;
  }
  return {accepted:true,value,confidence};
}

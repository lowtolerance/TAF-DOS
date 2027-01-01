import {readKerned} from './kerned.js';
import {readLayers} from './layers.js';
// D22. Indexed color separation, column segmentation and deterministic
// template matching. All masks are column-major so a glyph carries its width.
import {builtIn} from './bitmap-font.js';

const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
function check(ok) {if(!ok) throw Error('Invalid proportional OCR settings');}

export function proportionalSpec(input) {
  check(input && Object.getPrototypeOf(input)===Object.prototype &&
    Object.keys(input).every(k=>['inks','h','threshold','space','glyphs','joined','overlap','tile','kerning','count','covers','copy','frames','revision','confirm'].includes(k)));
  const {inks,h,threshold=95,space=0,glyphs}=input;
  check(Array.isArray(inks) && integer(inks.length,1,8) &&
    new Set(inks).size===inks.length && Array.from(inks).every(i=>integer(i,0,255)));
  check(integer(h,1,32) && integer(threshold,75,100) && integer(space,0,64));
  const spec={inks:[...inks],h,threshold,space};
  if(input.joined!==undefined) {check(typeof input.joined==='boolean');spec.joined=input.joined;}
  if(['kerning','count','covers','copy','frames','revision','confirm'].some(k=>Object.hasOwn(input,k))) {
    const {kerning,count,covers,copy}=input;
    if(covers!==undefined) {
      check(Array.isArray(covers) && integer(covers.length,1,8) &&
        new Set(covers).size===covers.length &&
        Array.from(covers).every(n=>integer(n,0,255) && !inks.includes(n)));
      spec.covers=[...covers];
    }
    if(input.frames!==undefined) {
      check((covers || input.confirm===true) && integer(input.frames,2,8));
      spec.frames=input.frames;
    }
    if(input.confirm!==undefined) {
      check(input.confirm===true && spec.frames && input.revision===undefined);
      spec.confirm=true;
    }
    if(input.revision!==undefined) {
      const {revision}=input;
      check(spec.frames && Array.isArray(revision) && revision.length===2 &&
        Array.from(revision).every(n=>integer(n,0,65535)));
      spec.revision=[...revision];
    }
    if(copy!==undefined) {
      check(covers && Array.isArray(copy) && copy.length===2 &&
        Array.from(copy).every(n=>integer(n,0,65535)));
      spec.copy=[...copy];
    }
    check(!space && !input.joined && input.tile===undefined && input.overlap===undefined &&
      (integer(count,1,40) || (Array.isArray(count) && count.length===2 &&
        integer(count[0],1,40) && integer(count[1],count[0],40))) && Array.isArray(kerning) && kerning.length===2 &&
      integer(kerning[0],-4,8) && integer(kerning[1],kerning[0],8));
    spec.kerning=[...kerning];
    spec.count=Array.isArray(count)?[...count]:count;
  }
  if(input.tile!==undefined || input.overlap!==undefined) {
    const {tile,overlap=0}=input;
    check(!space && !input.joined && integer(overlap,0,4) && (overlap || tile));
    spec.overlap=overlap;
    if(tile!==undefined) {
      check(Array.isArray(tile) && tile.length===4 &&
        Array.from(tile).every((n,i)=>integer(n,i<2?0:1,i<2?65535:64)));
      spec.tile=[...tile];
    }
  }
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
  if(rule.adaptive.kerning)
    return readKerned(frame,rule,rule.adaptive.glyphs??alphabet(rule.adaptive.h));
  if(rule.adaptive.overlap!==undefined)
    return readLayers(frame,rule,rule.adaptive.glyphs??alphabet(rule.adaptive.h));
  if(rule.adaptive.joined) return readJoined(frame,rule);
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

// Walk the row backwards. Keep the best two distinct suffix readings at
// each column so a locally attractive split cannot hide a competing parse.
function readJoined({indices,width,height},{x,y,length,adaptive}) {
  const {h,inks,space,glyphs,threshold}=adaptive;
  const reject=(reason,confidence=0)=>({accepted:false,confidence,reason});
  if(!indices || indices.length!==width*height || !integer(length,1,640) ||
    !integer(x,0,width-length) || !integer(y,0,height-h)) return reject('Invalid row');
  const colors=new Uint8Array(256),row=new Uint8Array(length*h);
  inks.forEach((v,i)=>{colors[v]=i+1;});
  const counts=[0];
  for(let i=0;i<length;i++) {
    let n=0;
    for(let j=0;j<h;j++) {
      const c=colors[indices[(y+j)*width+x+i]];
      row[i*h+j]=c;
      if(c) n++;
    }
    counts.push(counts[i]+n);
  }
  const table=Object.entries(glyphs??alphabet(h)).map(([ch,t])=>{
    const strokes=[];
    for(let k=0;k<t.length;k++) if(t[k]!=='0') strokes.push(k);
    return {ch,t,strokes,w:t.length/h};
  });
  const paths=Array.from({length:length+1},()=>[]);
  paths[length].push({value:'',covered:0,cost:0,score:100,gap:0,size:0});
  for(let i=length-1;i>=0;i--) {
    const list=paths[i];
    function offer(p) {
      const old=list.findIndex(q=>q.value===p.value);
      if(old>=0 && list[old].cost<=p.cost) return;
      if(old>=0) list.splice(old,1);
      list.push(p);
      list.sort((a,b)=>a.cost-b.cost);
      if(list.length>2) list.pop();
    }
    // Allow isolated speckles in the margins and inter-letter gaps.
    const n=counts[i+1]-counts[i];
    if(!n || (n===1 && h>=4)) for(const p of paths[i+1]) offer({...p,gap:p.gap+1,cost:p.cost+4*n});
    if(!n) continue;
    candidate: for(const {ch,t,w,strokes} of table) {
      const end=i+w;
      if(end>length || !paths[end].length) continue;
      const extra=counts[end]-counts[i]-strokes.length;
      if(extra<0 || extra*3>strokes.length) continue;
      for(const k of strokes) {
        const c=row[i*h+k];
        if(!c || (glyphs && c!==Number(t[k]))) continue candidate;
      }
      const score=Math.floor(400*strokes.length/(4*strokes.length+extra));
      for(const p of paths[end]) {
        if(p.size>=40) continue;
        const blank=space && p.gap>=space && p.size?' ':'';
        offer({value:ch+blank+p.value,size:p.size+1,covered:p.covered+strokes.length,gap:0,cost:p.cost+100*extra/strokes.length,score:Math.min(score,p.score)});
      }
    }
  }
  const [best,next]=paths[0];
  if(!best?.size || 4*best.covered<3*counts[length]) return reject('No complete reading');
  if(best.score<threshold) return reject('Below threshold',Math.max(0,best.score));
  if(next && next.cost-best.cost<4) return reject('Ambiguous reading',best.score);
  return {accepted:true,value:best.value,confidence:best.score};
}

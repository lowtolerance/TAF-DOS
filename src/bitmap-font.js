// D21. Fixed-pitch, two-index glyphs. Never infer an unsupported character.
const patterns={
  ' ':'00000000000000',0:'0e11131519110e',1:'040c040404040e',2:'0e11010204081f',
  3:'1e01010e01011e',4:'02060a121f0202',5:'1f101e0101110e',6:'0608101e11110e',
  7:'1f010204080808',8:'0e11110e11110e',9:'0e11110f01020c',
  A:'0e11111f111111',B:'1e11111e11111e',C:'0f10101010100f',D:'1e11111111111e',
  E:'1f10101e10101f',F:'1f10101e101010',G:'0f10101311110f',H:'1111111f111111',
  I:'0e04040404040e',J:'0702020202120c',K:'11121418141211',L:'1010101010101f',
  M:'111b1515111111',N:'11191513111111',O:'0e11111111110e',P:'1e11111e101010',
  Q:'0e11111115120d',R:'1e11111e141211',S:'0f10100e01011e',T:'1f040404040404',
  U:'1111111111110e',V:'11111111110a04',W:'1111111515150a',X:'11110a040a1111',
  Y:'11110a04040404',Z:'1f01020408101f','/':'01010204081010','%':'19190204081313',
  ':':'00040000000400','-':'0000001f000000','.':'00000000000404','!':'04040404040004'
};
export const builtIn=Object.freeze(Object.fromEntries(Object.entries(patterns).map(([ch,hex])=>
  [ch,hex.match(/../g).map(h=>parseInt(h,16).toString(2).padStart(5,'0')+'0').join('')])));
const lookup=new WeakMap();
function requireValid(ok) {if(!ok) throw Error('Invalid bitmap font or OCR region');}
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;

export function fontSpec(input) {
  requireValid(input && Object.getPrototypeOf(input)===Object.prototype &&
    Object.keys(input).every(k=>['w','h','ink','paper','glyphs','scale'].includes(k)));
  const {w,h,ink,paper,glyphs,scale=1}=input;
  requireValid(integer(ink,0,255)&&integer(paper,0,255)&&ink!==paper&&integer(scale,1,3));
  if(glyphs===undefined) {
    requireValid(w===6 && h===7);
    return {w,h,ink,paper,scale};
  }
  requireValid(integer(w,1,16)&&integer(h,1,24)&&Object.getPrototypeOf(glyphs??{})===Object.prototype &&
    glyphs && Object.keys(glyphs).length>0 && Object.keys(glyphs).length<=95);
  const table={},seen=new Set();
  for(const [ch,mask] of Object.entries(glyphs).sort(([a],[b])=>a.charCodeAt(0)-b.charCodeAt(0))) {
    requireValid(/^[ -~]$/.test(ch)&&typeof mask==='string'&&mask.length===w*h&&/^[01]+$/.test(mask) &&
      (ch===' '? !mask.includes('1'):mask.includes('1')) && !seen.has(mask));
    seen.add(mask);
    table[ch]=mask;
  }
  return {w,h,ink,paper,scale,glyphs:table};
}

export function maskAt(frame,x,y,font) {
  const {ink,paper,w,h,scale}=font;
  const data=frame.indices;
  if(!data || x<0 || y<0 || x+w*scale>frame.width || y+h*scale>frame.height) return null;
  let mask='';
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const pos=(y+j*scale)*frame.width+x+i*scale;
    const v=data[pos];
    if(v!==ink && v!==paper) return null;
    if(scale>1) for(let dy=0;dy<scale;dy++) for(let dx=0;dx<scale;dx++)
      if(data[pos+dy*frame.width+dx]!==v) return null;
    mask+=v===ink?'1':'0';
  }
  return mask;
}

export function readBitmap(frame,{x,y,font,length}) {
  const table=font.glyphs??builtIn;
  let map=lookup.get(table);
  if(!map) {
    map=new Map(Object.entries(table).map(([ch,mask])=>[mask,ch]));
    lookup.set(table,map);
  }
  let value='';
  for(let i=0;i<length;i++) {
    const ch=map.get(maskAt(frame,x+i*font.w*font.scale,y,font));
    if(!ch) return null;
    value+=ch;
  }
  return value;
}

// Automatic fields need a visible boundary. Check for a half-cell of
// background, including when a damaged extra digit isn't in the alphabet.
export function endsAtGap(frame,{x,y,length,font}) {
  const end=x+length*font.w*font.scale;
  if(end===frame.width) return true;
  const gap=Math.ceil(font.w*font.scale/2);
  if(end+gap>frame.width) return false;
  for(let j=0;j<font.h*font.scale;j++)
    for(let i=0;i<gap;i++)
      if(frame.indices[(y+j)*frame.width+end+i]!==font.paper) return false;
  return true;
}

// Reject adjacent or newly extended digits before reporting a partial value.
export function counterBoundary(f,{x,y,length,font:{w,h,ink,paper}}) {
  if(f.palette && ![0,1,2].some(c=>Math.abs(f.palette[3*ink+c]-f.palette[3*paper+c])>=16))
    return false;
  const end=x+length*w,gap=Math.min(4,Math.ceil(w/2));
  if(x<gap || end+gap>f.width) return false;
  for(let j=y;j<y+h;j++) for(let k=0;k<gap;k++)
    if(f.indices[j*f.width+x-1-k]!==paper || f.indices[j*f.width+end+k]!==paper) return false;
  return true;
}

// Only read bounded 8-bit, single-plane PCX font sheets from the local package.
import {builtIn} from '../../src/bitmap-font.js';

function decode(bytes) {
  if(bytes.length<128 || bytes.length>524288 || bytes[0]!==10 || bytes[2]!==1 ||
      bytes[3]!==8 || bytes[65]!==1) return;
  const word=i=>bytes[i]+256*bytes[i+1];
  const width=word(8)-word(4)+1,height=word(10)-word(6)+1,stride=word(66);
  if(width<48 || height<24 || height>512 || stride<width || stride>512) return;
  const pixels=Buffer.alloc(height*stride);
  let cursor=128;
  for(let i=0;i<pixels.length;) {
    const b=bytes[cursor++],n=b>=192?b&63:1,color=b>=192?bytes[cursor++]:b;
    if(!n || n>stride-i%stride || color===undefined) return;
    pixels.fill(color,i,i+n);
    i+=n;
  }
  return {width,height,stride,pixels};
}

export function alphabet(w,h,glyphs) {
  const table=new Map();
  for(const [ch,mask] of Object.entries(glyphs))
    table.set(mask,table.has(mask)?null:ch);
  return {w,h,table};
}
export const standard=alphabet(6,7,builtIn);

export function localFonts(entries) {
  const fonts=[];
  for(const entry of entries.filter(e=>/font[^/]*\.pcx$/i.test(e.path)).slice(0,4)) {
    const sheet=decode(entry.data);
    if(!sheet) continue;
    const {width,height,stride,pixels}=sheet;
    const pitch=Math.ceil(width/16);
    if(pitch<4 || pitch>32) continue;
    // Test both printable-only sheets and full code-page sheets.
    for(const start of [32,0]) {
      if(height<(Math.floor((126-start)/16)*pitch+4)) continue;
      const counts=new Uint32Array(256);
      const pixel=(c,x,y)=>(c-start)%16*pitch+x>=width?undefined:pixels[(Math.floor((c-start)/16)*pitch+y)*stride+(c-start)%16*pitch+x];
      for(let c=32;c<127;c++) for(let y=0;y<pitch;y++) for(let x=0;x<pitch;x++) {
        const v=pixel(c,x,y);
        if(v!==undefined) counts[v]++;
      }
      const [paper,ink]=Array.from(counts.keys()).sort((a,b)=>counts[b]-counts[a]);
      if(!counts[ink] || pixel(32,0,0)!==paper) continue;
      let w=0,h=0;
      for(let c=32;c<127;c++) for(let y=0;y<pitch;y++) for(let x=0;x<pitch;x++)
        if(pixel(c,x,y)===ink) {w=Math.max(w,x+1);h=Math.max(h,y+1);}
      if(w<3 || w>16 || h<4 || h>16) continue;
      const glyphs={};
      for(let c=32;c<127;c++) {
        let mask='';
        for(let y=0;y<h;y++) for(let x=0;x<w;x++) mask+=pixel(c,x,y)===ink?'1':'0';
        if(c===32 || mask.includes('1')) glyphs[String.fromCharCode(c)]=mask;
      }
      if(glyphs[' '].includes('1') || Object.keys(glyphs).length<70) continue;
      for(const width of new Set([w,Math.min(w+1,pitch),pitch])) {
        if(width>16) continue;
        const padded={};
        for(const [ch,m] of Object.entries(glyphs)) {
          padded[ch]='';
          for(let i=0;i<h;i++) padded[ch]+=m.slice(i*w,i*w+w).padEnd(width,'0');
        }
        fonts.push(alphabet(width,h,padded));
      }
    }
  }
  return fonts;
}

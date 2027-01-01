import {paintDosCells,pixelsFor} from '../../src/dos-render.mjs';
import {contrastFrame,focusFrame,createFrameReader,describeFrame,validateEnhancement} from '../../src/enhancement.js';
import {hudCells,readerCells} from '../catalog-ui.mjs';
import {glyphs} from '../console-tty.js';
import {makeCaps,PALETTE16,nearest16,colorSgr} from '@lowtolerance/taf/term/caps';

const levels=[0,95,135,175,215,255];
const rgb=([r,g,b])=>r*65536+g*256+b;
const palette=PALETTE16.map(rgb);
for (const r of levels) for (const g of levels) for (const b of levels) palette.push(rgb([r,g,b]));
for (let n=8;n<=238;n+=10) palette.push(n*65793);

function cells(frame,color,cols,rows) {
  const caps=makeCaps(color===16?'ansi':'modern',{color});
  const data=Array(cols*rows).fill(null);
  function resolve(c,bg) {
    if (color==='truecolor') return c&0xffffff;
    if (color===16) {
      const i=c<16?c:nearest16(c);
      return palette[bg?i%8:i];
    }
    return palette[Number(colorSgr(c,bg,caps).split(';').at(-1))];
  }
  paintDosCells({cols,rows,clear(){},hideCursor(){},showCursor(){},
    set(x,y,ch,fg,bg) {
      data[y*cols+x]=[color===16?caps.decode(caps.encode(ch)):ch,resolve(fg,false),resolve(bg,true)];
    }},frame,caps,nearest16);
  return {cols,rows,data};
}

function bitmap(frame) {
  if (frame.mode==='text' && !frame.font) return cells(frame,'truecolor',frame.width,frame.height);
  const {width,height,pixels}=pixelsFor(frame);
  const buf=Buffer.alloc(3*pixels.length);
  let i=0;
  for (const p of pixels) {
    buf[i++]=(p>>11)*255/31;
    buf[i++]=(p>>5&63)*255/63;
    buf[i++]=(p&31)*255/31;
  }
  return {width,height,rgb:buf.toString('base64')};
}

export function preview(frame,{profile,mode='enhanced',narrow=false},sequence=[]) {
  const checked=profile?validateEnhancement(profile):null;
  let view;
  if(sequence.length && checked?.scenes.some(s=>s.hud?.some(r=>r.adaptive?.frames))) {
    const read=createFrameReader(checked);
    for(const sample of sequence) view=read(sample.frame,sample.time);
  } else view=describeFrame(frame,checked);
  const zoom=mode==='original'?frame:focusFrame(frame,view);
  const cols=narrow?40:80, rows=narrow?14:25;
  const reading=mode==='reader' && view;
  const source=reading?readerCells(view,cols,rows):zoom;
  const classic=reading || mode==='original'?source:contrastFrame(source,view);
  const strip=mode==='enhanced'?hudCells(view,cols):null;
  const hud=strip && [16,256,'truecolor','truecolor'].map(c=>cells(strip,c,cols,strip.height));
  return {hud,diagnostics:view?.diagnostics??[],plain:view?.plain??'',profile:checked,
    tiers:[cells(classic,16,cols,rows),cells(source,256,cols,rows),
      cells(source,'truecolor',cols,rows),reading?cells(source,'truecolor',cols,rows):bitmap(source)]};
}

export function region(frame,box) {
  const {x,y,w,h}=box??{};
  if (![x,y,w,h].every(Number.isInteger) || x<0 || y<0 || w<1 || h<1 ||
      x+w>frame.width || y+h>frame.height) throw Error('Selection outside capture');
  if (frame.mode==='text') {
    const lines=[];
    for (let row=y;row<y+h;row++) {
      const i=row*frame.width+x;
      lines.push(Array.from(frame.bytes.subarray(i,i+w),b=>glyphs[b]).join('').trimEnd());
    }
    return {kind:'document',text:lines.join('\n')};
  }
  if (w*h>1024*1024) throw Error('Select a smaller region for review');
  const rgba=Buffer.alloc(4*w*h);
  for (let row=0;row<h;row++) {
    const i=4*((y+row)*frame.width+x);
    rgba.set(frame.rgba.subarray(i,i+4*w),4*w*row);
  }
  return {kind:'image',image:{width:w,height:h,rgba}};
}

export function capture(frame) {
  const {mode,width,height,bytes,indices}=frame;
  const data=mode==='text'?bytes:indices;
  if (!data) throw Error('Choose text or indexed graphics');
  return {mode,width,height,values:Buffer.from(data).toString('base64'),source:bitmap(frame)};
}

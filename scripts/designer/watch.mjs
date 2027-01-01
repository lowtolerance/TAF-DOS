// Original mode 13h DOS exhibit. Two raster panels share one landscape.
// The program copies palette and pixels only. No text API or HUD metadata.
import {beacon} from './beacon.mjs';
import {builtIn} from '../../src/bitmap-font.js';

export const watchScene={title:'Coast Watch',description:'Press Enter to advance, then Enter to exit.',
  mode:'graphics',width:320,height:200,anchors:[{x:0,y:152,value:204},{x:319,y:175,value:204}]};

// Three variable-length fields over a shifting wave pattern. Their boxes
// are fixed in the profile, but there are no per-character positions.
export const tideScene={...watchScene,title:'Tide Watch',hud:[
  {role:'health',x:34,y:157,length:86,adaptive:{h:14,inks:[230,231]}},
  {role:'ammo',x:194,y:157,length:32,adaptive:{h:14,inks:[230,231]}},
  {role:'inventory',x:272,y:160,length:41,adaptive:{h:7,inks:[230,231]}}
]};
export const surfScene={...tideScene,title:'Surf Watch',hud:tideScene.hud.map(r=>({
  ...r,adaptive:{...r.adaptive,joined:true}
}))};
// Reuse Surf Watch without changing the guest or adding a revision marker.
export const confirmScene={...surfScene,hud:[
  {role:'healthMax',x:71,y:157,length:26,adaptive:{
    inks:[230,231],h:14,kerning:[0,0],count:3,frames:5,confirm:true,threshold:100}},
  {...surfScene.hud[0],x:35,length:26},...surfScene.hud.slice(1)
]};
// A two-tone alphabet preserves the distinction between otherwise
// indistinguishable strokes on top of another ink color.
const letters=Object.fromEntries(Object.entries(builtIn).filter(([c])=>/[A-Z]/.test(c)).map(([c,bits])=>{
  let mask='';
  for(let i=0;i<5;i++) {
    let col='';
    for(let j=0;j<7;j++) col+=bits[j*6+i]==='0'?'0':j<3?'2':'1';
    if(col!=='0000000') mask+=col;
  }
  return [c,mask];
}));
export const stormScene={...tideScene,title:'Storm Watch',hud:tideScene.hud.map(r=>({
  ...r,x:r.x+1,adaptive:{...r.adaptive,overlap:1,...(r.role==='inventory'?{glyphs:letters}:{}),tile:[0,153,13,4]}
}))};
export const driftScene={...tideScene,title:'Drift Watch',hud:tideScene.hud.map((r,i)=>({
  ...r,x:r.x+1,adaptive:{...r.adaptive,kerning:[-1,2],count:[7,2,3][i],threshold:75,
    ...(r.role==='inventory'?{glyphs:letters}:{})}
}))};
export const veilScene={...tideScene,title:'Veil Watch',hud:tideScene.hud.map((r,i)=>({
  ...r,x:r.x+1,adaptive:{...r.adaptive,kerning:[0,2],count:[[5,7],[1,3],[2,5]][i],
    covers:[205],threshold:85,...(i===1?{copy:[135,157]}:{}),...(i===2?{glyphs:letters}:{})}
}))};
export const blinkScene={...veilScene,title:'Blink Watch',hud:veilScene.hud.map(r=>r.role==='ammo'?
  {...r,adaptive:{inks:[230,231],h:14,kerning:[0,2],count:2,covers:[205],frames:6,revision:[190,154]}}:r)};
function tidePanel(pixels,second,joined) {
  const change=joined==='change';
  const blink=joined==='blink'||change;
  const veil=joined==='veil'||blink;
  const drift=joined==='drift';
  let seed=second?7391:2137;
  function scenery() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed>>>24<98 ? 230+((seed>>>16)&1) : 112+((seed>>>8)%42);
  }
  const storm=joined==='storm' || joined==='ambiguous';
  for(let y=1;y<23;y++) for(let x=0;x<320;x++)
    pixels[y*320+x]=veil ? 112+scenery()%42 : drift ? scenery() : storm ? [230,231,132,231,230,123,145][(x%13+3*(y%4)+(second?4:0))%7] :
      joined && (x+7*y+(second?13:0))%37===0 ? 230+(x%2) : 112+(x+3*y+(second?19:0))%42;
  function draw(x,y,text,scale) {
    let prior=0;
    for (const ch of text) {
      if(veil && prior) x+=(prior+ch.charCodeAt(0))%3;
      if(drift && prior) x+=((prior+ch.charCodeAt(0))%4)-1;
      prior=ch.charCodeAt(0);
      const mask=builtIn[ch];
      for(let i=0;i<5;i++) {
        const rows=Array.from({length:7},(_,j)=>mask[j*6+i]);
        if(!rows.includes('1')) continue;
        for(let j=0;j<7;j++) if(rows[j]==='1')
          for(let a=0;a<scale;a++) for(let b=0;b<scale;b++)
            pixels[(y+j*scale+a)*320+x+b]=j<3?231:230;
        x+=scale;
      }
      if(storm) x--;
      else if(!joined) x+=scale;
    }
  }
  if(veil) {
    pixels.set(second?[22,233]:[21,234],2*320+32);
    draw(2,5,'HP',2);
    draw(35,5,second?'9/100':'100/100',2);
    if(!blink) draw(135,5,second?'24':'7',2);
    draw(172,5,'A',2);
    draw(195,5,change && second?'54':blink||second?'24':'7',2);
    if(blink) {
      const revision=change && second?18:17;
      pixels.set([revision,255-revision],2*320+190);
    }
    draw(242,8,'PACK',1);
    draw(273,8,second?'ROPE':'OIL',1);
    // An opaque bar interrupts health. A second overlay obscures an
    // entire ammo digit, which also appears on the left instrument.
    pixels.fill(205,10*320+35,10*320+53);
    // Blink Watch alternately hides each digit. Neither frame is sufficient.
    if(change && !second) return;
    const cover=blink && !second ? 205 : 195;
    for(let y=5;y<19;y++) pixels.fill(205,y*320+cover,y*320+cover+10);
    return;
  }
  draw(2,5,'HP',2);draw(35,5,second?'019/100':'081/100',2);
  draw(136,5,'AMMO',2);draw(195,5,second?'08':'11',2);
  draw(242,8,'PACK',1);draw(273,8,second?(joined==='storm'||drift?'KEY':'MAP'):'OIL',1);
}
export function watch(adaptive=false) {
  const image=beacon().subarray(-64768, -48*320);
  const panel=(hp,ammo,item)=>{
    const pixels=Buffer.alloc(320*24,226);
    pixels.fill(204,0,320);
    pixels.fill(204,23*320);
    function write(x,str,ink) {
      for(const ch of str) {
        const bits=builtIn[ch];
        for(let i=0;i<bits.length;i++) if(bits[i]==='1') {
          const p=(5+2*Math.floor(i/6))*320+x+2*(i%6);
          pixels[p]=pixels[p+1]=pixels[p+320]=pixels[p+321]=ink;
        }
        x+=12;
      }
    }
    write(4,'HP:'+hp,230);
    write(132,'AMMO:'+ammo,231);
    // Compact 1x inventory on the last part of the panel.
    let x=247;
    for(const ch of 'PACK:'+item) {
      const bits=builtIn[ch];
      for(let i=0;i<bits.length;i++) if(bits[i]==='1') pixels[(8+Math.floor(i/6))*320+x+i%6]=229;
      x+=6;
    }
    if(adaptive) tidePanel(pixels,ammo==='09',adaptive===true?false:adaptive);
    pixels[23*320+1]=Number(ammo);
    return pixels;
  };
  // Set 13h, load DAC, copy the scene and first panel, wait for a key.
  // DS:SI then points at the second panel. Rewind only ES:DI.
  const code=Buffer.from([
    0xb8,19,0,0xcd,16,0xba,0xc8,3,0x30,0xc0,0xee,0x42,0xbe,0,0,
    0xb9,0,3,0xfc,0xf3,0x6e,0xb8,0,0xa0,0x8e,0xc0,0x31,0xff,
    0xb9,0,110,0xf3,0xa5,0x31,0xc0,0xcd,0x16,
    0xbf,0,190,0xb9,0,15,0xf3,0xa5,0x31,0xc0,0xcd,0x16,
    0xb8,3,0,0xcd,16,0xb8,0,76,0xcd,33]);
  code.writeUInt16LE(256+code.length,13);
  return Buffer.concat([code,image,panel('085/100','12','ROPE'),panel('020/100','09','LAMP')]);
}

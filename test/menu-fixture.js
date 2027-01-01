import {builtIn} from '../src/bitmap-font.js';
export function menuFrame(rows=['MAIN MENU','START GAME','LOAD GAME','OPTIONS','INVENTORY','PRESS ENTER']) {
  const width=320,height=200,indices=Buffer.alloc(width*height);
  function line(x,y,s) {
    for(const ch of s) {
      if(ch===' ') {x+=4;continue;}
      // Mirror the strokes and vary advances to avoid the built-in alphabet.
      const mask=builtIn[ch];
      for(let j=0;j<7;j++) for(let i=0;i<5;i++)
        if(mask[j*6+4-i]==='1') indices[(y+j)*width+x+i]=15;
      x+=6+(ch.charCodeAt(0)%2);
    }
  }
  rows.forEach((s,i)=>line(44,12+i*16,s));
  const palette=Buffer.alloc(768),rgba=Buffer.alloc(4*indices.length);
  palette.set([255,228,98],45);
  indices.forEach((v,i)=>{rgba.set(palette.subarray(3*v,3*v+3),4*i);rgba[4*i+3]=255;});
  return {mode:'graphics',width,height,indices,palette,rgba};
}

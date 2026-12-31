// Original mode 13h DOS exhibit. Two raster panels share one landscape.
// The program copies palette and pixels only. No text API or HUD metadata.
import {beacon} from './beacon.mjs';
import {builtIn} from '../../src/bitmap-font.js';

export const watchScene={title:'Coast Watch',description:'Press Enter to advance, then Enter to exit.',
  mode:'graphics',width:320,height:200,anchors:[{x:0,y:152,value:204},{x:319,y:175,value:204}]};

export function watch() {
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

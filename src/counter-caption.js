import {readBitmap} from './bitmap-font.js';

export const captions=Object.freeze({
  SCORE:'score',POINTS:'score',HP:'health',HEALTH:'health',
  AMMO:'ammo',AMMUNITION:'ammo',LIVES:'lives',TRIES:'tries',
  TIME:'timer',TIMER:'timer',SEQUENCE:'sequence'
});
export function captionVisible(frame,c) {
  const {x,y,ink,paper,scale,text}=c;
  const font={w:6,h:7,ink,paper,scale};
  if(frame.palette && ![0,1,2].some(i=>Math.abs(frame.palette[3*ink+i]-frame.palette[3*paper+i])>=16))
    return false;
  return readBitmap(frame,{font,x,y,length:text.length})===text;
}

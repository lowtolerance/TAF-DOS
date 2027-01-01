// Locate known two-tone labels without assuming screen positions or palette.
import {builtIn} from '../../src/bitmap-font.js';
import {validateHud} from '../../src/hud.js';
import {readProportional} from '../../src/proportional.js';

const labels={HP:'health',HEALTH:'health',LIVES:'lives',TIME:'timer',TIMER:'timer',TRIES:'tries',SEQUENCE:'sequence',AMMO:'ammo',MP:'mana',PACK:'inventory',SCORE:'score',FUEL:'fuel',ARM:'armor'};
const templates=Object.entries(labels).map(([label,role])=>{
  const pixels=[];
  for(let i=0;i<label.length;i++) for(let j=0;j<35;j++) {
    const x=j%5,y=Math.floor(j/5);
    if(builtIn[label[i]][y*6+x]==='1') pixels.push([6*i+x,y]);
  }
  return {label,role,pixels,width:label.length*6-1};
});

export function findProportional(f) {
  const {indices,width,height}=f,found=[];
  if(!indices || width*height>1048576) return found;
  let budget=3000000;
  for(const scale of [1,2,3]) {
    const stride=scale*width,h=7*scale;
    for(let y=0;y+h<=height;y++) for(let x=0;x+15*scale<=width;x++) {
      const base=y*width+x;
      // All supported labels have adjacent ink in the left stem.
      const first=indices[base+stride];
      if(first!==indices[base+2*stride] || first===indices[base+stride+5*scale]) continue;
      candidate: for(const {label,role,pixels,width:w} of templates) {
        if(x+(w+3)*scale>width) continue;
        const inks=[first];
        for(const [i,j] of pixels) {
          if(--budget<=0) return found;
          const c=indices[base+j*stride+i*scale];
          if(!inks.includes(c)) {
            if(inks.length===2) continue candidate;
            inks.push(c);
          }
        }
        const ink=col=>{
          for(let j=0;j<h;j++) if(inks.includes(indices[(y+j)*width+col])) return true;
          return false;
        };
        const end=x+w*scale;
        if(ink(end)) continue;
        const spec={inks,h,threshold:100,space:0};
        const match=readProportional(f,{x,y,length:w*scale,adaptive:spec});
        if(match.value!==label || match.confidence!==100) continue;
        let start=end;
        while(start<width && start-end<=20*scale && !ink(start)) start++;
        if(start>=width || start-end>20*scale) continue;
        let right=start,gap=0;
        while(right<width && right-start<640 && gap<3*scale) {
          gap=ink(right)?0:gap+1;
          right++;
        }
        if(right<width && gap<3*scale) continue;
        // Keep spare columns for wider values, stopping before the next field.
        while(right<width && right-start<640 && gap<18*scale && !ink(right)) {right++;gap++;}
        const [rule]=validateHud([{role,x:start,y,length:right-start,adaptive:spec}],'graphics',width,height);
        const value=readProportional(f,rule).value;
        if(!value || (role!=='inventory' && !/^\d{1,9}(?:\/\d{1,9}|%)?$/.test(value))) continue;
        found.push(rule);
        if(found.length===8) return found;
        x=right-1;
        break;
      }
    }
  }
  return found;
}

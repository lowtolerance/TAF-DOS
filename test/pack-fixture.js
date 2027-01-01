import {statusFrame} from './status-fixture.js';
import {automaticProfile} from '../scripts/designer/automatic.mjs';
import {validateEnhancement} from '../src/enhancement.js';

export function pack(items,active=-1) {
  const f=statusFrame();
  for(let i=0;i<4;i++) for(let y=0;y<13;y++) for(let x=0;x<13;x++) {
    const j=(100+y)*f.width+18+i*16+x;
    const edge=!x || !y || x===12 || y===12;
    const art=items[i]===1?(x===6 && y>=2 && y<=10 || y===8 && x>=4 && x<=8):
      items[i]===2?(y===5 && x>=3 && x<=9 || x===4 && y>=5 && y<=8):
      items[i]===3 && (x-6)**2+(y-6)**2<=9;
    const c=edge?(active===i?2:4):art?items[i]:0;
    f.indices[j]=c;
    f.rgba.set(f.palette.subarray(c*3,c*3+3),j*4);
  }
  return f;
}
export const frames=[pack([1],0),pack([1,2],0),pack([1,2],1),pack([2,1],0),pack([2,3],0)];
export const {profile}=automaticProfile(frames);
export const rule=profile.scenes[0].hud.find(r=>r.visual?.names);
export function reviewed() {
  const p=structuredClone(profile);
  const v=p.scenes[0].hud.find(r=>r.visual?.names).visual;
  v.names=['Sword','Pistol','Orb'];
  v.weapon=true;
  return validateEnhancement(p);
}

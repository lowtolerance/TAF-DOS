// Learn a shared uppercase alphabet by matching repeated letter positions
// in separate interface phrases. Spelling suggestions require human review.
import {splitRow} from '../../src/proportional.js';

const phrases=['MAIN MENU','START GAME','NEW GAME','LOAD GAME','SAVE GAME','RESUME GAME',
  'GAME OVER','GAME PAUSED','PRESS ENTER','PRESS SPACE','PRESS ESC','PRESS ANY KEY',
  'CONTINUE','OPTIONS','SETTINGS','INVENTORY','EQUIPMENT','CONTROLS','HIGH SCORES',
  'RETURN TO MENU','EXIT GAME','QUIT GAME','SOUND','MUSIC','DIFFICULTY','SELECT ITEM',
  'CHARACTER','HEALTH','ARMOR','WEAPON','SCORE','YES','NO','CANCEL','PLAYER ONE',
  'SINGLE PLAYER','MULTIPLAYER','INSTRUCTIONS','DIALOGUE','TALK','HELP','BACK'];
const byLength=new Map();
for(const phrase of phrases) {
  const text=phrase.replaceAll(' ','');
  const group=byLength.get(text.length)??[];
  group.push({phrase,text});
  byLength.set(text.length,group);
}

function candidates(f,ink) {
  const {indices:d,width:w,height:h}=f,lines=[];
  let top=-1;
  for(let y=0;y<=h;y++) {
    if(y<h && d.subarray(y*w,(y+1)*w).includes(ink)) {
      if(top<0) top=y;
      continue;
    }
    const start=top;
    top=-1;
    const height=y-start;
    if(start<0 || height<4 || height>24) continue;
    const adaptive={h:height,inks:[ink]};
    let left=w,right=-1;
    for(let j=start;j<y;j++) {
      const row=d.subarray(j*w,(j+1)*w);
      left=Math.min(left,row.indexOf(ink));right=Math.max(right,row.lastIndexOf(ink));
    }
    if(right-left>=640) continue;
    const parts=splitRow(f,{x:left,y:start,length:right-left+1,adaptive});
    for(const {text,phrase} of byLength.get(parts.length)??[]) {
      const map=new Map(),rev=new Map();
      let space=Infinity,gap=0,ok=true;
      for(let i=0,k=0;i<parts.length;i++,k++) {
        const p=parts[i],ch=text[i];
        if(phrase[k]===' ') {space=Math.min(space,p.gap);k++;}
        else if(i) gap=Math.max(gap,p.gap);
        if((map.has(p.mask)&&map.get(p.mask)!==ch) || (rev.has(ch)&&rev.get(ch)!==p.mask)) {ok=false;break;}
        map.set(p.mask,ch);rev.set(ch,p.mask);
      }
      if(ok && gap<space && gap<=6 && (space===Infinity || space<=16))
        lines.push({map,rev,height,ink,phrase,gap,space,start,left,right});
    }
    if(lines.length>96) return [];
  }
  return lines;
}

function overlap(a,b) {
  let n=0;
  for(const [mask,ch] of a.map) {
    if(b.map.has(mask) && b.map.get(mask)!==ch || b.rev.has(ch) && b.rev.get(ch)!==mask) return -1;
    if(b.map.has(mask)) n++;
  }
  return n;
}

export function phraseFont(frames) {
  const groups=new Map();
  for(const f of frames) {
    if(!f.indices || f.indices.length>1048576) continue;
    const counts=new Uint32Array(256);
    for(const c of f.indices) counts[c]++;
    const colors=Array.from(counts.keys()).filter(c=>counts[c]>=20).sort((a,b)=>counts[b]-counts[a]);
    for(const ink of colors.slice(1,5)) for(const line of candidates(f,ink)) {
      const key=ink+'/'+line.height;
      const group=groups.get(key)??[];
      if(group.length<192) group.push({...line,frame:f});
      groups.set(key,group);
    }
  }
  let best,ambiguous=false;
  for(const rows of groups.values()) for(const seed of rows) {
    if(seed.map.size===seed.phrase.replaceAll(' ','').length) continue;
    const current={map:new Map(seed.map),rev:new Map(seed.rev)};
    const evidence=new Set([seed.phrase]);
    let gap=seed.gap,space=seed.space;
    // Only extend with a uniquely compatible reading of the same line.
    for(let pass=0;pass<3;pass++) for(const row of rows) {
      if(evidence.has(row.phrase) || overlap(row,current)<2) continue;
      if(rows.some(r=>r!==row && r.frame===row.frame && r.start===row.start && overlap(r,current)>=0)) continue;
      if(Math.max(gap,row.gap)>=Math.min(space,row.space)) continue;
      for(const [m,c] of row.map) {current.map.set(m,c);current.rev.set(c,m);}
      gap=Math.max(gap,row.gap);space=Math.min(space,row.space);
      evidence.add(row.phrase);
    }
    if(evidence.size<3 || current.map.size<8 || space===Infinity) continue;
    const score=evidence.size*100+current.map.size;
    if(!best || score>best.score) {
      best={pixel:true,table:current.map,h:seed.height,ink:seed.ink,colorsUsed:[seed.ink],
        wordGap:space,score,evidence:[...evidence]};
      ambiguous=false;
    } else if(score===best.score && (best.h!==seed.height || best.ink!==seed.ink ||
      [...current.map].some(([m,c])=>best.table.get(m)!==c))) ambiguous=true;
  }
  return ambiguous?undefined:best;
}

// Design-time only. One local alphabet per designer session. Never store
// the source region, its transcription, or these masks in the DOS package.
import {splitRow} from '../../src/proportional.js';

function check(ok,message) {if(!ok) throw Error(message);}

export function learnPixels(f,{box,sample,ink,gap=0},previous) {
  const {x,y,w,h}=box??{};
  check(f.indices && [x,y,w,h].every(Number.isInteger) && x>=0 && y>=0 &&
    w>0 && w<=640 && h>=3 && h<=24 && x+w<=f.width && y+h<=f.height,
    'Select one indexed caption up to 640 pixels wide and 3–24 pixels high.');
  check(typeof sample==='string' && /^[!-~]+(?: [!-~]+)*$/.test(sample) && sample.length<=40,
    'Type the exact sample with single spaces, up to 40 characters.');
  check(Number.isInteger(gap) && gap>=0 && gap<=32,'Use a word gap of 0–32 pixels.');
  const counts=new Uint32Array(256);
  for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++) counts[f.indices[j*f.width+i]]++;
  const colors=Array.from(counts.keys()).filter(c=>counts[c]).sort((a,b)=>counts[b]-counts[a]);
  if(ink==null) {
    check(colors.length===2,'Choose the ink index for a shaded sample.');
    ink=colors[1];
  }
  check(Number.isInteger(ink) && ink>=0 && ink<256 && counts[ink] && colors.length>=2,
    'The chosen ink must appear in the sample alongside the background.');
  const colorsUsed=[...new Set([...(previous?.colorsUsed??[]),ink])];
  check(!previous || previous.h===h,'Match the earlier selection height or reset the inventory font.');
  check(colorsUsed.length<=4,'Use up to four separate text colors per alphabet.');
  const hasInk=(i,j)=>i>=0 && i<f.width && j>=0 && j<f.height && f.indices[j*f.width+i]===ink;
  for(let j=y;j<y+h;j++)
    check(!(hasInk(x-1,j) && hasInk(x,j)) && !(hasInk(x+w-1,j) && hasInk(x+w,j)),
      'The selection cuts through a letter. Include its full width.');
  for(let i=x;i<x+w;i++)
    check(!(hasInk(i,y-1) && hasInk(i,y)) && !(hasInk(i,y+h-1) && hasInk(i,y+h)),
      'The selection cuts through a letter. Include its full height.');
  const parts=splitRow(f,{x,y,length:w,adaptive:{inks:[ink],h}});
  const letters=sample.replaceAll(' ','');
  check(parts.length===letters.length,'Select complete letters separated by clear columns.');
  const table=new Map(previous?.table),reverse=new Map(Array.from(table,([k,v])=>[v,k]));
  let maxGap=previous?.maxGap??0,minSpace=previous?.minSpace??Infinity;
  for(let i=0,j=0;i<parts.length;i++,j++) {
    const space=sample[j]===' ';
    if(space) j++;
    const {mask,gap:distance}=parts[i],ch=letters[i];
    check((!table.has(mask)||table.get(mask)===ch) && (!reverse.has(ch)||reverse.get(ch)===mask),
      'A letter conflicts with an existing shape. Check the label and baseline.');
    if(space) minSpace=Math.min(minSpace,distance);
    else if(i) maxGap=Math.max(maxGap,distance);
    table.set(mask,ch);
    reverse.set(ch,mask);
  }
  const wordGap=gap || (Number.isFinite(minSpace)?minSpace:Math.max(4,maxGap+2));
  check(wordGap>maxGap && wordGap<=minSpace && wordGap<=32,'Letter and word spacing overlap. Check the sample.');
  return {pixel:true,table,h,ink,colorsUsed,wordGap,maxGap,minSpace};
}

export function pixelWords(f,font) {
  return font.colorsUsed.flatMap(ink=>linesInColor(f,font,ink));
}

function linesInColor(f,font,ink) {
  const {h,table,wordGap}=font,{width:W,height:H,indices:data}=f;
  const columns=new Uint8Array(W),hits=[];
  const boundary=Math.max(8,2*wordGap+1);
  let budget=12000;
  // Slide one line at a time. A mask match at the wrong vertical offset
  // must not cut off an ascender or descender outside the candidate band.
  for(let bottom=0;bottom<H;bottom++) {
    for(let x=0;x<W;x++) {
      if(data[bottom*W+x]===ink) columns[x]++;
      if(bottom>=h && data[(bottom-h)*W+x]===ink) columns[x]--;
    }
    if(bottom<h-1) continue;
    const y=bottom+1-h;
    for(let x=0;x<W;) {
      while(x<W && !columns[x]) x++;
      const start=x;
      let end=x;
      while(x<W && x-end<boundary) {
        if(columns[x]) end=x+1;
        x++;
      }
      if(end-start<3 || end-start>640) continue;
      if(--budget<0) return [];
      let clipped=false;
      for(let i=start;i<end;i++) if(data[(y-1)*W+i]===ink || data[(bottom+1)*W+i]===ink) {
        clipped=true;break;
      }
      if(clipped) continue;
      const parts=splitRow(f,{x:start,y,length:end-start,adaptive:{h,inks:[ink]}});
      if(parts.length<2) continue;
      let line='';
      for(const {gap,mask} of parts) {
        const ch=table.get(mask);
        if(!ch) {line='';break;}
        if(gap>=wordGap) line+=' ';
        line+=ch;
      }
      if(line) hits.push({x:start,y,ink,line});
      if(hits.length>256) return [];
    }
  }
  return hits;
}

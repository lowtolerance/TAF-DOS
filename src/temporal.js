import {readProportional} from './proportional.js';

export const maxAge=750;

// One history per launch. Keep raw ink classes and independent candidates. No
// reconstructed mask is saved. New frames cannot renew old pixels.
export function temporalReading(history,frame,rule) {
  const {x,y,length,adaptive}=rule;
  const {inks,covers=[],h,frames,copy,confirm}=adaptive;
  const {fields,now}=history;
  const current=readProportional(frame,rule);
  if(!frame.indices || frame.indices.length!==frame.width*frame.height ||
     current.reason==='Copies disagree') {
    fields.delete(rule);
    return current;
  }
  // Only a guest revision can authorize filling an unreadable value.
  // The adjacent inverse index guards against torn or obscured markers.
  const unconfirmed=reason=>{
    fields.delete(rule);
    return current.accepted?current:{...current,reason};
  };
  let revision,changed=false,candidate;
  if(confirm) {
    // Earlier observations may improve the mask, never choose the string.
    candidate=current.accepted?current:current.reason==='Below threshold'?
      readProportional(frame,{...rule,adaptive:{...adaptive,threshold:75}}):current;
    if(!candidate.accepted) return unconfirmed(current.reason);
    const prior=fields.get(rule);
    if(prior?.length && prior[0].value!==candidate.value) fields.delete(rule);
  } else {
    if(!adaptive.revision) return unconfirmed('No value revision');
    const [u,v]=adaptive.revision,offset=v*frame.width+u;
    revision=frame.indices[offset];
    const inverse=frame.indices[offset+1];
    if(u+1>=frame.width || v>=frame.height || !revision || revision===255 ||
       revision+inverse!==255 || covers.includes(revision) || covers.includes(inverse))
      return unconfirmed('Invalid value revision');
    const previous=fields.get(rule);
    changed=previous?.length && previous[0].revision!==revision;
    if(changed) fields.delete(rule);
  }
  const colors=new Uint8Array(256);
  inks.forEach((c,i)=>{colors[c]=i+1;});
  covers.forEach(c=>{colors[c]=255;});
  const raw=new Uint8Array(length*h);
  let covered=false;
  for(let j=0;j<h;j++) for(let i=0;i<length;i++) {
    let c=colors[frame.indices[(y+j)*frame.width+x+i]];
    if(c===255 && copy) c=colors[frame.indices[(copy[1]+j)*frame.width+copy[0]+i]];
    raw[j*length+i]=c;
    if(c===255) covered=true;
  }
  const past=fields.get(rule)??[];
  while(past.length && (past.length>=frames || now-past[0].time>=maxAge)) past.shift();
  const sample={pixels:raw,time:now,revision,value:candidate?.value};
  const merged=raw.slice();
  let oldest=now,used=0;
  for(let n=past.length-1;n>=0;n--) {
    const {pixels,time}=past[n];
    for(let k=0;k<raw.length;k++) {
      if(pixels[k]===255) continue;
      if(merged[k]===255) {
        merged[k]=pixels[k];
        oldest=time;
        used++;
      } else if(merged[k]!==pixels[k]) {
        if(confirm) {
          // Remove transient ink. Never add ink over visible background.
          if(merged[k]!==0) {merged[k]=0;oldest=time;used++;}
          continue;
        }
        fields.set(rule,[sample]);
        return current;
      }
    }
  }
  past.push(sample);
  fields.set(rule,past);
  if(changed && !current.accepted) return {...current,reason:'Value changed'};
  if(current.accepted || (!confirm && !covered) || !used || current.reason==='Search limit') return current;
  let paper=0;
  while(colors[paper]) paper++;
  for(let i=0;i<merged.length;i++) {
    const c=merged[i];
    merged[i]=c===255?covers[0]:c?inks[c-1]:paper;
  }
  const result=readProportional({width:length,height:h,indices:merged},
    {...rule,x:0,y:0,adaptive:{...adaptive,copy:undefined}});
  if(confirm && result.value!==candidate.value) return current;
  return result.accepted?{...result,temporal:true,expires:oldest+maxAge}:current;
}

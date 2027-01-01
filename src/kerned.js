// Match complete strings against the current row without a background sample.
// Ink outside a template can be scenery. Missing strokes cannot be invented.
export function readKerned({indices,width,height},{x,y,length,adaptive},alphabet) {
  const {h,inks,glyphs,kerning:[min,max],count,threshold}=adaptive;
  const reject=(reason,confidence=0)=>({accepted:false,confidence,reason});
  if(!indices || indices.length!==width*height || x<0 || y<0 ||
    x+length>width || y+h>height || length<1 || length>640) return reject('Invalid row');
  const colors=new Uint8Array(256),row=new Uint8Array(length*h);
  inks.forEach((v,i)=>{colors[v]=glyphs?i+1:1;});
  const {covers=[],copy}=adaptive;
  const variable=Array.isArray(count);
  const [least,most]=variable?count:[count,count];
  const sums=[0],blocked=[0];
  if(copy && (copy[0]+length>width || copy[1]+h>height)) return reject('Invalid copy');
  // Only a reviewed overlay color can erase a stroke. If there is a
  // synchronized duplicate, check that its visible pixels agree first.
  for(const c of covers) colors[c]=255;
  for(let i=0;i<length;i++) {
    let n=0,b=0;
    for(let j=0;j<h;j++) {
      row[i*h+j]=colors[indices[(y+j)*width+x+i]];
      if(copy) {
        const other=colors[indices[(copy[1]+j)*width+copy[0]+i]];
        if(row[i*h+j]===255) row[i*h+j]=other;
        else if(other!==255 && other!==row[i*h+j]) return reject('Copies disagree');
      }
      if(row[i*h+j]===255) b++;
      else if(row[i*h+j]) n++;
    }
    blocked.push(blocked[i]+b);
    sums.push(sums[i]+n);
  }
  // A covered alternative must not disappear from consideration just
  // because it hides more than half of a character. Run a separate
  // feasibility check after the ordinary reader picks its best string.
  const table=Object.entries(alphabet).map(([ch,s])=>({ch,mask:Uint8Array.from(s,Number),w:s.length/h}));
  const seen=new Map();
  let best=null,runner=0,budget=500000;
  function record(value,hits,confidence) {
    if(!best || hits>best.hits) {
      if(best && best.value!==value) runner=best.hits;
      best={value,hits,confidence};
    } else if(best.value!==value) runner=Math.max(runner,hits);
    else if(hits===best.hits) best.confidence=Math.min(best.confidence,confidence);
  }
  // Defer shared columns until the right-hand glyph is known. Its opaque
  // strokes replace the previous edge. Count each visible pixel only once.
  function visit(start,value,previous,left,total,weakest) {
    // Only the trailing overlap can affect the next glyph. Two distinct
    // highest-scoring prefixes suffice to preserve the ambiguity check.
    const key=[start,left,value.length,left?value.at(-1):''].join(',');
    const prefixes=seen.get(key)??[];
    const i=prefixes.findIndex(p=>p.value===value);
    if(i>=0) {
      const p=prefixes[i];
      if(p.total>total || (p.total===total && p.weakest<=weakest)) return;
      prefixes.splice(i,1);
    } else if(prefixes.length===2 && prefixes[1].total>=total) return;
    prefixes.push({value,total,weakest});
    prefixes.sort((a,b)=>b.total-a.total);
    if(prefixes.length>2) prefixes.pop();
    seen.set(key,prefixes);
    const final=value.length+1===most;
    const canEnd=value.length+1>=least;
    for(const {ch,mask,w} of table) {
      if(--budget<=0) return;
      if(start+w>length || left>w) continue;
      const low=final?0:Math.max(canEnd?Math.min(min,0):min,1-w,left-w);
      const limit=Math.min(max,length-start-w-1);
      const high=final?0:canEnd?Math.max(0,limit):limit;
      if(low>high) continue;
      let hits=0,own=0,hidden=0,k=0;
      // Test shorter advances first. Longer advances reuse the prefix.
      for(let gap=low;gap<=high;gap++) {
        const stop=(w+Math.min(0,gap))*h;
        for(;k<stop;k++) {
          if(--budget<=0) return;
          const c=mask[k] || (k<left*h ? previous[previous.length-left*h+k] : 0);
          if(!c) continue;
          if(row[start*h+k]===255) {hidden++;continue;}
          if(row[start*h+k]!==c) break;
          hits++;
          if(mask[k]) own++;
        }
        if(k<stop) break;
        if(!own || hidden>hits) continue;
        const end=start+w+gap;
        if(gap>0 && blocked[end]-blocked[end-gap]>=h) continue;
        const extra=sums[end-Math.max(0,gap)]-sums[start]-hits;
        const confidence=Math.min(weakest,Math.floor(100-40*extra/Math.max(1,stop-hits)
          -40*hidden/(hits+hidden)));
        // Never silently trim a trailing glyph or an unresolved overlay.
        if(canEnd && gap===0 && (!variable || sums[end]===sums[length]) &&
          blocked[end]===blocked[length]) record(value+ch,total+hits,confidence);
        if(!final && gap>=min && gap<=limit) visit(end,value+ch,mask,Math.max(0,-gap),total+hits,confidence);
        if(budget<=0) return;
      }
    }
  }
  visit(0,'',null,0,0,100);
  if(budget<=0) return reject('Search limit');
  if(!best) return reject('Missing strokes');
  if(runner && best.hits-runner<2) return reject('Ambiguous reading');
  if(adaptive.confirm && blocked[length]) {
    const explored=new Set();
    function alternative(start,value,previous,left,different) {
      const key=[start,left,value.length,left?value.at(-1):'',different].join(',');
      if(explored.has(key)) return false;
      explored.add(key);
      for(const {ch,mask,w} of table) {
        if(--budget<=0) return true;
        if(start+w>length || left>w) continue;
        const next=value+ch,other=different || ch!==best.value[value.length];
        let k=0;
        for(let gap=Math.min(0,Math.max(min,1-w,left-w));gap<=Math.max(0,max);gap++) {
          const stop=(w+Math.min(0,gap))*h;
          for(;k<stop;k++) {
            if(--budget<=0) return true;
            const c=mask[k] || (k<left*h ? previous[previous.length-left*h+k] : 0);
            if(c && row[start*h+k]!==255 && row[start*h+k]!==c) break;
          }
          if(k<stop) break;
          const end=start+w+gap;
          if(!gap && next.length>=least && (other || next.length!==best.value.length) &&
            (!variable || sums[end]===sums[length])) return true;
          if(next.length<most && gap>=min && gap<=max && end<length &&
            alternative(end,next,mask,Math.max(0,-gap),other)) return true;
        }
      }
      return false;
    }
    if(alternative(0,'',null,0,false)) return reject(budget<=0?'Search limit':'Ambiguous overlay');
  }
  if(best.confidence<threshold) return reject('Below threshold',best.confidence);
  return {accepted:true,value:best.value,confidence:best.confidence};
}

// Compare a proposed composite with the current indexed frame. A character
// owns its left edge and can overwrite the previous character's right edge.
export function readLayers({indices,width,height},{x,y,length,adaptive},alphabet) {
  const {h,inks,overlap:o,tile,glyphs}=adaptive;
  const reject=reason=>({accepted:false,confidence:0,reason});
  if(!indices || indices.length!==width*height || x<0 || y<0 ||
    x+length>width || y+h>height || length<1 || length>640) return reject('Invalid row');
  const [u,v,w,t]=tile??[0,0,1,1];
  if(tile && (u+w>width || v+t>height)) return reject('Invalid background');
  const colors=new Uint8Array(256);
  inks.forEach((ink,i)=>{colors[ink]=glyphs?i+1:1;});
  const ink=new Uint8Array(h*length),changed=new Uint8Array(h*length);
  let last=-1;
  for(let i=0;i<length;i++) for(let j=0;j<h;j++) {
    const k=i*h+j,pixel=indices[(y+j)*width+x+i];
    ink[k]=colors[pixel];
    const sx=u+((x+i-u)%w+w)%w,sy=v+((y+j-v)%t+t)%t;
    if(tile ? pixel!==indices[sy*width+sx] : ink[k]) {
      if(!ink[k]) return reject('Background mismatch');
      changed[k]=1;
      last=i;
    }
  }
  if(last<0) return reject('No visible text');
  const edge=o*h;
  const entries=Object.entries(alphabet).filter(([,s])=>s.length>=2*edge)
    .map(([ch,s])=>({ch,mask:Uint8Array.from(s,Number),advance:s.length-edge}));
  // Delay checking the last overlap columns until the next mask is known.
  // Bound work on repetitive or deliberately ambiguous profiles.
  let budget=250000,answer='',ambiguous=false;
  function visit(start,previous,value) {
    if(value.length>=40 || start>=ink.length || ambiguous || budget<=0) return;
    candidate: for(const {ch,mask,advance} of entries) {
      if(--budget<=0) return;
      if(start+mask.length>ink.length) continue;
      let visible=false;
      for(let k=0;k<advance;k++) {
        if(--budget<=0) return;
        const c=mask[k] || (previous && k<edge ? previous[previous.length-edge+k] : 0);
        if(c ? ink[start+k]!==c : changed[start+k]) continue candidate;
        if(mask[k] && changed[start+k]) visible=true;
      }
      if(!visible) continue;
      const next=start+advance;
      if(next+edge>last*h) {
        let ok=true;
        for(let k=0;k<edge;k++) {
          const c=mask[advance+k];
          if(c ? ink[next+k]!==c : changed[next+k]) {ok=false;break;}
        }
        if(ok) {
          if(answer && answer!==value+ch) {ambiguous=true;return;}
          answer=value+ch;
        }
      }
      if(next<=last*h) visit(next,mask,value+ch);
    }
  }
  visit(0,null,'');
  if(budget<=0) return reject('Search limit');
  if(ambiguous) return reject('Ambiguous composite');
  return answer?{accepted:true,value:answer,confidence:100}:reject('No exact composite');
}

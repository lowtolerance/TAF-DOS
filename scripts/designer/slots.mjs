// Infer an ordinal from a vertical bank of mutually exclusive highlights.
// Require a complete tour, repeated spacing and an exact two-state bitmap
// for each button. Never infer the meaning of the icons from their order.
export function detectSlots(frames) {
  const {width,height,indices}=frames[0];
  if(frames.length<3 || indices.length>1048576) return;
  const bands=[];
  for(let y=0;y<height;y++) {
    let l=width,r=-1;
    for(let x=0;x<width;x++) {
      const i=y*width+x;
      if(frames.some(f=>f.indices[i]!==indices[i])) {l=Math.min(l,x);r=x;}
    }
    if(r<0) continue;
    const b=bands.at(-1);
    if(b && b.bottom===y-1) {
      b.bottom=y;b.left=Math.min(b.left,l);b.right=Math.max(b.right,r);
    } else bands.push({left:l,right:r,top:y,bottom:y});
    if(bands.length>16) return;
  }
  if(bands.length<3) return;
  const {left:x,right,top:y,bottom}=bands[0];
  const length=right-x+1,h=bottom-y+1,step=bands[1].top-y;
  if(length<4 || length>32 || h<4 || h>32) return;
  const tiles=[],selected=frames.map(()=>0);
  for(const [i,b] of bands.entries()) {
    if(b.left!==x || b.right!==right || b.top!==y+i*step || b.bottom!==bottom+i*step) return;
    const counts=new Map(),keys=[];
    for(const f of frames) {
      let key='';
      for(let j=0;j<h;j++) {
        const k=(b.top+j)*width+x;
        key+=Buffer.from(f.indices.subarray(k,k+length)).toString('hex');
      }
      keys.push(key);
      counts.set(key,(counts.get(key)??0)+1);
    }
    if(counts.size!==2) return;
    const [[off,a],[on,c]]=[...counts].sort((u,v)=>v[1]-u[1]);
    if(a===c) return;
    for(const [j,key] of keys.entries()) if(key===on) {
      if(selected[j]) return;
      selected[j]=i+1;
    }
    tiles.push([off,on]);
  }
  // A neutral capture is useful negative evidence. It must produce no HUD.
  return {selected,rule:{role:'slot',x,y,length,slots:{h,step,tiles}}};
}

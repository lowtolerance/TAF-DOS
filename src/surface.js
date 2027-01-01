import {crc32,deflateSync} from 'node:zlib';

// SURFACE1 is opt-in. It transports indexed images at source precision.
export function differential(pcm){
  const n=pcm.length/2;
  if(!Number.isInteger(n)||n>2646)throw RangeError('PCM block');
  const out=Buffer.alloc(6+Math.ceil(n/2));
  out[0]=2;out.writeUInt16LE(n,1);out[3]=32;
  let value=n?pcm.readInt16LE(0):0,step=256;
  out.writeUInt16LE(value+32768,4);
  for(let i=0;i<n;i++){
    const d=pcm.readInt16LE(i*2)-value;
    const m=Math.min(7,Math.round(Math.abs(d)/step));
    out[6+(i>>1)]|=(m+(d<0?8:0))<<((i&1)*4);
    value=Math.max(-32768,Math.min(32767,value+(d<0?-1:1)*m*step));
    step=Math.max(16,Math.min(4096,step*(m>=6?16:m>=4?10:m<=1?6:8)>>3));
  }
  return out;
}

export function surface1({width:w,height:h},audio){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>2048||h>2048||w*h>524288)
    throw RangeError('Surface dimensions');
  const n=w*h,raw=Buffer.alloc(n+768),bgra=Buffer.alloc(n*4);
  const pixels=new Uint32Array(bgra.buffer,bgra.byteOffset,n),palette=new Uint32Array(256);
  let previous=Buffer.alloc(n);
  return {config:{surface1:[w,h]},encode(f,view){
    if(f.width!==w||f.height!==h||f.indices?.length!==n||f.palette?.length!==768)return null;
    const a=f.indices,p=f.palette;
    raw.set(p);
    for(let k=0;k<256;k++)palette[k]=0xff000000|(p[k*3]<<16)|(p[k*3+1]<<8)|p[k*3+2];
    for(let i=0;i<n;i++)pixels[i]=palette[a[i]];
    // Keep a local predictor per 32x16 block. Encode only residual runs.
    const stride=Math.ceil(w/32),tiles=stride*Math.ceil(h/16);
    const bits=Math.ceil(tiles/8);
    const pack=shift=>{
      const offset=w*shift,mask=Buffer.alloc(bits);
      let copied=false;
      if(shift){
        for(let y=0;y<h;y+=16)for(let x=0;x<w;x+=32){
          let saved=0;
          const bottom=Math.min(y+16,h),right=Math.min(x+32,w);
          for(let j=y;j<bottom;j++){
            const row=j*w;
            for(let i=row+x;i<row+right;i++){
              saved+=Number(a[i]!==previous[i])-Number(a[i]!== (previous[i-offset]??0));
            }
          }
          if(saved>0){
            const k=(y>>4)*stride+(x>>5);
            mask[k>>3]|=1<<(k&7);copied=true;
          }
        }
      }

      if(copied)header[3]+=shift;
      for(let y=0,i=0;y<h;y++){
        for(let x=0;x<w;x+=32){
          const k=(y>>4)*stride+(x>>5),end=i+Math.min(32,w-x);
          const delta=mask[k>>3]&(1<<(k&7))?offset:0;
          for(;i<end;i++)raw[768+i]=a[i]^(previous[i-delta]??0);
        }
      }
      // Alternate zero and literal runs, each up to 128 indices.
      const runs=Buffer.allocUnsafe(768+bits+2*n);
      runs.set(p);runs.set(mask,768);let pos=768+bits;
      for(let i=768;i<raw.length;){
        const first=i,literal=!!raw[i++];
        while(i<raw.length && i-first<128 && !!raw[i]===literal)i++;
        runs[pos++]=(literal?128:0)+i-first-1;
        if(literal){raw.copy(runs,pos,first,i);pos+=i-first;}
      }
      return deflateSync(runs.subarray(0,pos),{level:3});
    };
    const header=differential(audio?.pcm()??Buffer.alloc(0));
    const dy=f.scrollY;
    const bytes=pack(Number.isInteger(dy)&&Math.abs(dy)<=Math.min(32,h)?dy:0);
    previous=Buffer.from(a);
    const snapshot={crc:crc32(bgra),title:view?.title??'',v:1,dy:header[3]-32};
    return {packet:Buffer.concat([header,bytes]),state:{kind:'snapshot',bytes:Buffer.from(JSON.stringify(snapshot))},snapshot};
  }};
}

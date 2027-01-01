import {builtIn} from '../src/bitmap-font.js';

export function listFrame({x=12,y=34,step=21,size=12,labels=['SWORD','POTION','KEY'],damage=false}={}) {
  const width=256,height=128,indices=Buffer.alloc(width*height);
  function print(text,left,top) {
    for(const [i,c] of [...text].entries())
      for(const [j,b] of [...builtIn[c]].entries()) if(b==='1')
        indices[(top+Math.floor(j/6))*width+left+6*i+j%6]=1;
  }
  print('INVENTORY',x,8);
  for(const [i,name] of labels.entries()) {
    const top=y+i*step;
    const side=size-2*i;
    for(let j=0;j<side;j++) {
      const k=(top+i+j)*width+x+i;
      indices.fill(2+i,k,k+side);
    }
    print(name,x+size+10,top+Math.floor(size/2)-3);
  }
  if(damage) indices[(y+Math.floor(size/2))*width+x+size+11]^=1;
  const palette=Buffer.alloc(768),rgba=Buffer.alloc(4*indices.length);
  palette.set([0,0,0,220,230,240,250,60,40,32,195,90,88,88,248]);
  indices.forEach((v,i)=>{rgba.set(palette.subarray(3*v,3*v+3),4*i);rgba[4*i+3]=255;});
  return {mode:'graphics',indices,width,height,palette,rgba};
}

// A second, deliberately unfamiliar font sheet with an ASCII origin.
export function customSheet() {
  const data=Buffer.alloc(128+128*48);
  data.set([10,5,1,8,0,0,0,0,127,0,47,0]);
  data.set([1,128,0],65);
  for(let i=1;i<95;i++) {
    const x=i%16*8,y=Math.floor(i/16)*8;
    for(let j=0;j<8;j++) {
      const offset=128+(y+j)*128+x;
      data[offset]=data[offset+7]=1;
      if(i&(1<<j)) data[offset+3]=1;
    }
  }
  return {path:'ART/FONT.PCX',data};
}

export function customList() {
  const f=listFrame({size:16}),{data}=customSheet();
  const names=['SWORD','POTION','KEY'];
  for(let y=0;y<f.height;y++) f.indices.fill(0,y*f.width+38,(y+1)*f.width);
  names.forEach((name,row)=>{
    for(const [k,ch] of [...name].entries()) {
      const i=ch.charCodeAt(0)-32;
      for(let j=0;j<8;j++) {
        const p=128+(Math.floor(i/16)*8+j)*128+i%16*8;
        const at=(38+21*row+j)*f.width+38+8*k;
        f.indices.set(data.subarray(p,p+8),at);
      }
    }
  });
  f.indices.forEach((v,i)=>f.rgba.set(f.palette.subarray(3*v,3*v+3),4*i));
  return f;
}

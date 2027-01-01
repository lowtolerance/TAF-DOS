// Original in-program strokes. The learner sees only the frame and sample.
const strokes={
  I:['1','1','1','1','1','1','1'],
  L:['100','100','100','100','100','100','111'],
  O:['0110','1001','1001','1001','1001','1001','0110'],
  N:['10001','11001','11001','10101','10011','10011','10001'],
  R:['1110','1001','1001','1110','1010','1001','1001'],
  G:['01110','10001','10000','10111','10001','10001','01110'],
  D:['1110','1001','1001','1001','1001','1001','1110'],
  A:['010','101','101','111','101','101','101'],
  X:['10001','01010','01010','00100','01010','01010','10001']
};
export const sample='LONG ROAD I';
export function screen({fixed=false,ink=15,labels=['IRON RING','GOLD','OIL'],teach=true}={}) {
  const width=320,height=200,indices=Buffer.alloc(width*height);
  function write(x,y,text) {
    for(const ch of text) {
      if(ch===' ') {x+=fixed?6:4;continue;}
      const rows=strokes[ch];
      for(const [j,row] of rows.entries()) for(const [i,v] of [...row].entries())
        if(v==='1') indices[(y+j)*width+x+i]=ink;
      x+=fixed?6:rows[0].length+1;
    }
    return x;
  }
  const end=teach?write(12,12,sample):12;
  for(const [i,name] of labels.entries()) {
    const y=56+i*26;
    for(let j=-7;j<=7;j++) {
      const start=(y+j)*width+18;
      indices.fill(i+2,start,start+12);
      if(j===0) indices[start+4]=0;
    }
    write(46,y-3,name);
  }
  const palette=Buffer.alloc(768),rgba=Buffer.alloc(4*indices.length);
  palette.set([240,48,50,48,210,150,92,135,250],6);
  palette.set([255,255,255],ink*3);
  indices.forEach((v,i)=>{rgba.set(palette.subarray(3*v,3*v+3),4*i);rgba[i*4+3]=255;});
  return {frame:{mode:'graphics',width,height,indices,palette,rgba},box:{x:11,y:12,w:end-10,h:7}};
}

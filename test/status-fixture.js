// Original indexed fixture. The test and the wire check use the same
// screen, with no coordinates or role assignments sent to the designer.
export function statusFrame(low=false) {
  const width=240,height=120,indices=Buffer.alloc(width*height);
  function box(x,y,w,h,c) {
    for(let j=y;j<y+h;j++) indices.fill(c,j*width+x,j*width+x+w);
  }
  const heart=(x,y)=>{
    box(x+1,y,2,1,1);box(x+6,y,2,1,1);
    box(x,y+1,9,3,1);
    for(let i=1;i<=4;i++) box(x+i,y+3+i,9-i*2,1,1);
  };
  for(let i=0;i<(low?1:3);i++) heart(5+12*i,4);
  for(let i=0;i<(low?2:5);i++) {
    const x=60+7*i;
    box(x+1,4,1,1,2);box(x,5,3,7,2);box(x,11,3,1,3);
  }
  heart(108,4);
  box(121,4,42,8,4);box(122,5,40,6,3);box(122,5,low?10:30,6,1);
  box(220,35,8,42,4);box(221,36,6,40,3);box(221,low?66:46,6,low?10:30,2);
  for(let i=0;i<4;i++) {
    const x=18+16*i;
    box(x,100,13,13,4);box(x+1,101,11,11,0);
    if(i===0 || (i===2 && !low)) box(x+4,104,5,5,i===0?2:1);
  }
  const palette=Buffer.alloc(768),rgba=Buffer.alloc(4*indices.length);
  palette.set([0,0,0,255,75,75,255,213,40,53,80,105,235,240,255]);
  indices.forEach((v,i)=>{rgba.set(palette.subarray(3*v,3*v+3),4*i);rgba[4*i+3]=255;});
  return {mode:'graphics',width,height,indices,rgba,palette};
}

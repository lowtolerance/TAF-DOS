// A standalone DOS mode 13h postcard. One 64 KiB segment holds the code,
// 256 DAC triples, 320x200 indexed scene and a small BIOS stack.
export function beacon(meter=false) {
  const palette=Buffer.alloc(768),pixels=Buffer.alloc(64000);
  function color(i,r,g,b) {
    palette.set([r,g,b].map(v=>Math.round(v*63/255)),3*i);
  }
  function ramp(first,last,a,b) {
    for(let i=first;i<=last;i++) color(i,...a.map((v,k)=>v+(b[k]-v)*(i-first)/(last-first)));
  }
  ramp(0,64,[9,12,49],[107,57,153]);
  ramp(64,111,[107,57,153],[255,142,87]);
  ramp(112,175,[57,94,155],[5,15,47]);
  ramp(176,203,[255,247,163],[253,83,68]);
  ramp(204,225,[62,210,211],[31,57,112]);
  const ink=226,cliff=227,haze=228,pink=229,lamp=230,white=231,shadow=232;
  [[6,10,29],[22,23,64],[78,49,112],[255,91,122],[255,231,126],[211,237,233],[82,111,155]]
    .forEach((c,i)=>color(ink+i,...c));
  let seed=73;
  function random(n){seed=(1664525*seed+1013904223)>>>0;return Math.floor(n*seed/4294967296);}
  function bar(x,y,w,c) {
    if(y>=0 && y<200) pixels.fill(c,320*y+Math.max(0,x),320*y+Math.min(320,x+w));
  }
  for(let y=0;y<200;y++) bar(0,y,320,y<112?y:112+Math.floor((y-112)*63/88));
  for(let i=0;i<107;i++) bar(random(320),random(69),1,random(5)?shadow:white);
  for(let y=-27;y<=27;y++) {
    const r=Math.floor(Math.sqrt(729-y*y));
    if(y<7 || y%5) bar(107-r,78+y,2*r+1,176+Math.floor((27+y)/2));
  }
  for(let x=0;x<320;x++) {
    const far=91+Math.floor(11*Math.sin(x/47)+6*Math.sin(x/11)+3*Math.cos(x/5))+random(3);
    const near=103+Math.floor(9*Math.sin(x/52)+5*Math.sin(x/8))+random(3);
    for(let y=far;y<112;y++) pixels[y*320+x]=y>=near?cliff:haze;
  }
  for(let y=112;y<200;y++) {
    for(let i=0;i<13;i++) bar(random(320),y,1+random(14),205+random(21));
    const r=8+Math.floor((200-y)/3);
    for(let i=0;i<4;i++) bar(107-r+random(2*r),y,1+random(r),y<142?184+random(20):pink);
    bar(244-random(11),y,2+random(12),y%3?lamp:204);
  }
  for(let y=106;y<139;y++) {
    const left=233-(y-106)*2-random(9);
    bar(left,y,320-left,ink);
    bar(left,y,3+random(18),cliff);
  }
  for(let y=0;y<62;y++) {
    const r=6+Math.floor(y/12);
    bar(244-r,52+y,2*r,ink);
    bar(245-r,52+y,r+2,y%30<14?white:pink);
    bar(247,52+y,r-4,y%30<14?shadow:haze);
    if(y%19<6) bar(241,52+y,3,ink);
  }
  for(let y=0;y<12;y++) {
    bar(235,40+y,18,ink);
    bar(237,40+y,14,lamp);
    bar(246,40+y,2,ink);
    bar(244-y,28+y,2*y+1,ink);
  }
  for(let y=51;y<55;y++) bar(231,y,26,ink);
  for(let y=0;y<23;y++) bar(56-y,125+y,y+1,white);
  for(let y=0;y<32;y++) bar(57,120+y,2,ink);
  for(let y=0;y<7;y++) bar(30+y,150+y,47-2*y,y===0?pink:ink);
  if (meter) {
    for(let y=182;y<193;y++) bar(10,y,102,ink);
    for(let y=183;y<192;y++) {bar(11,y,75,lamp);bar(86,y,25,shadow);}
  }
  const code=Buffer.from([
    0xb8,19,0,0xcd,16,0xba,0xc8,3,0x30,0xc0,0xee,0x42,0xbe,0,0,
    0xb9,0,3,0xfc,0xf3,0x6e,0xb8,0,0xa0,0x8e,0xc0,0x31,0xff,0xb9,0,125,
    0xf3,0xa5,0x31,0xc0,0xcd,0x16,0xb8,3,0,0xcd,16,0xb8,0,76,0xcd,33]);
  code.writeUInt16LE(256+code.length,13);
  return Buffer.concat([code,palette,pixels]);
}

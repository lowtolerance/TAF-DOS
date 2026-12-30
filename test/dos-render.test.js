import test from 'node:test';
import assert from 'node:assert/strict';
import { paintDosCells, pixelsFor } from '../src/dos-render.mjs';

function screen(cols,rows) {
  return {
    cols,rows,
    clear(){ this.cells=new Array(cols*rows).fill(null); },
    set(x,y,ch,fg,bg,at) {
      assert.ok(x>=0 && x<cols && y>=0 && y<rows);
      this.cells[x+y*cols]={ch,fg,bg,at};
    },
    hideCursor(){ this.cursor=null; },
    showCursor(x,y){ this.cursor=[x,y]; },
  };
}
function grid(width,height) {
  const n=width*height;
  return {mode:'text',width,height,bytes:Buffer.alloc(n,32),flags:Buffer.alloc(n),
    fg:new Uint32Array(n).fill(0xffffff),bg:new Uint32Array(n),
    cursor:{visible:true,row:height-1,col:width-1}};
}
function image(width,height) {
  return {mode:'graphics',width,height,rgba:Buffer.alloc(width*height*4)};
}

test('40/80-column CP437 text clips around the caret, preserves color and blink',()=>{
  for (const [w,h] of [[40,25],[80,25],[80,50]]) {
    const f=grid(w,h), s=screen(40,14);
    f.bytes.set([27,0xc9,0xdb,65],w*h-4);
    f.flags[w*h-1]=1;
    paintDosCells(s,f);
    assert.deepEqual(s.cursor,[39,13]);
    assert.equal(s.cells.slice(-4).map(v=>v.ch).join(''),'←╔█A');
    assert.deepEqual(s.cells.at(-1),{ch:'A',fg:0x1ffffff,bg:0x1000000,at:16});
    f.cursor={row:255,col:255,visible:true};
    f.bytes[0]=66;
    paintDosCells(s,f);
    assert.equal(s.cursor,null);
    assert.equal(s.cells[0].ch,'B');
    const large=screen(100,60);
    paintDosCells(large,f);
    assert.equal(large.cells[Math.floor((60-h)/2)*100+Math.floor((100-w)/2)].ch,'B');
  }
});

test('both VGA font banks, line-graphics column, doubled clock, blink and scanline cursor',()=>{
  const f=grid(2,1), a=Buffer.alloc(8192), b=Buffer.alloc(8192);
  f.font={height:2,width:9,lineGraphics:true,a,b};
  f.bytes.set([0xc4,65]);
  f.flags.set([1,2]);
  a[0xc4*32]=1;
  b[65*32]=0x81;
  Object.assign(f.cursor,{start:1,end:1});
  const p=pixelsFor(f);
  assert.equal(p.width,18);
  assert.deepEqual([...p.pixels.slice(7,10)],[65535,65535,65535]);
  assert.deepEqual([...p.pixels.slice(16,18)],[65535,0]);
  assert.ok(p.pixels.slice(27).every(v=>v===65535));
  assert.ok(pixelsFor(f,false,false).pixels.slice(0,9).every(v=>!v));
  f.font.width=16;
  assert.deepEqual([...pixelsFor(f).pixels.slice(14,19)],[65535,65535,65535,65535,0]);
});

test('4:3 cell framing, bounded SVGA and legacy canvas wire dimensions',()=>{
  for (const [w,h] of [[320,200],[640,200],[640,350],[320,240],[640,480],[800,600],[2048,1536]]) {
    const f=image(w,h), s=screen(80,25);
    paintDosCells(s,f);
    assert.equal(s.cells.filter(Boolean).length,67*25);
    const p=pixelsFor(f);
    assert.ok(Math.abs(p.width/p.height-4/3)<0.01);
    assert.ok(p.pixels.length<=524288);
    const web=pixelsFor(f,true);
    assert.deepEqual([web.width,web.height],[320,200]);
  }
});

test('single-cell fitting samples all quadrants and preserves bright foreground on ANSI',()=>{
  const f=image(4,4), s=screen(1,1);
  for (let y=0;y<4;y++) for (let x=2;x<4;x++) f.rgba.fill(255,(y*4+x)*4,(y*4+x+1)*4);
  paintDosCells(s,f,{color:16,boldBright:true},c=>c===0x1ffffff?15:0);
  assert.deepEqual(s.cells[0],{ch:'▐',fg:15,bg:0,at:undefined});
  f.rgba.fill(0);
  f.rgba[4]=255;
  paintDosCells(s,f);
  assert.equal(s.cells[0].fg,0x1200000);
});

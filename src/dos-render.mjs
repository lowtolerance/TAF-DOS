// Present only printable cells and bounded RGB565 images. The host owns
// terminal encoding, diffing, capability checks, bitmap transport and cleanup.
import { glyphs } from '../scripts/console-tty.js';

const rgb = 0x1000000;
const limit = 524288;

function offset(n, available, focus) {
  if (n <= available) return Math.floor((available - n) / 2);
  return -Math.min(n-available, Math.max(0, focus-available+1));
}

function textCells(screen, f) {
  const {width, height, cursor} = f;
  const inBounds = cursor.col >= 0 && cursor.col < width && cursor.row >= 0 && cursor.row < height;
  const left = offset(width, screen.cols, inBounds ? cursor.col : 0);
  const top = offset(height, screen.rows, inBounds ? cursor.row : 0);
  for (let y=Math.max(0,-top); y<Math.min(height,screen.rows-top); y++) {
    for (let x=Math.max(0,-left); x<Math.min(width,screen.cols-left); x++) {
      const i = y*width+x;
      screen.set(left+x, top+y, glyphs[f.bytes[i]], rgb|f.fg[i], rgb|f.bg[i], f.flags[i]&1 ? 16 : 0);
    }
  }
  if (cursor.visible && inBounds) screen.showCursor(left+cursor.col, top+cursor.row);
}

// These PC modes target a 4:3 CRT with non-square pixels. Keep the reported
// aspect of unknown modes, user-supplied API rasters and square-pixel SVGA.
function aspect(f) {
  if (!f.squarePixels && [320,360,640,720].includes(f.width) &&
      [200,240,350,400,480].includes(f.height)) return 4/3;
  return f.width/f.height;
}

// Integrate each source rectangle instead of retaining one texel. When
// enlarged, every target sample still receives at least one source pixel.
function sample(f, x0, y0, x1, y1) {
  const {width,rgba} = f;
  let r=0, g=0, b=0;
  for (let y=y0; y<y1; y++) {
    for (let i=4*(y*width+x0), end=i+4*(x1-x0); i<end; i+=4) {
      r+=rgba[i]; g+=rgba[i+1]; b+=rgba[i+2];
    }
  }
  const count=(x1-x0)*(y1-y0);
  return rgb | Math.round(r/count)<<16 | Math.round(g/count)<<8 | Math.round(b/count);
}

function difference(a,b) {
  return 2*((a>>16)-(b>>16))**2 + 4*((a>>8&255)-(b>>8&255))**2 + 3*((a&255)-(b&255))**2;
}

function mean(a,b) {
  return rgb | (a&b) | ((a^b)&0xfefefe)>>1;
}

// Fit the two half-cell orientations available even on CP437. Use the
// higher-contrast split so narrow vertical lines survive reduction as well.
export function paintDosCells(screen, f, caps={}, nearest16) {
  screen.clear();
  screen.hideCursor();
  if (f.mode === 'text') return textCells(screen,f);
  const measured = caps.cellWidth > 0 && caps.cellHeight > 0;
  const ratio = aspect(f)*(measured ? caps.cellHeight/caps.cellWidth : 2);
  const cols = Math.max(1,Math.min(screen.cols,Math.round(screen.rows*ratio)));
  const rows = Math.max(1,Math.min(screen.rows,Math.round(screen.cols/ratio)));
  const left = offset(cols,screen.cols,0), top = offset(rows,screen.rows,0);
  const classic = caps.color===16 && nearest16;
  for (let y=0; y<rows; y++) {
    const y0=Math.floor(y*f.height/rows), ym=Math.floor((y+.5)*f.height/rows);
    const y1=Math.max(y0+1,ym), y2=Math.max(ym+1,Math.floor((y+1)*f.height/rows));
    for (let x=0; x<cols; x++) {
      const x0=Math.floor(x*f.width/cols), xm=Math.floor((x+.5)*f.width/cols);
      const x1=Math.max(x0+1,xm), x2=Math.max(xm+1,Math.floor((x+1)*f.width/cols));
      const a=sample(f,x0,y0,x1,y1), b=sample(f,xm,y0,x2,y1);
      const c=sample(f,x0,ym,x1,y2), d=sample(f,xm,ym,x2,y2);
      const upper=mean(a,b), lower=mean(c,d), west=mean(a,c), east=mean(b,d);
      const vertical=difference(west,east)>difference(upper,lower);
      let fg=vertical ? west : upper, bg=vertical ? east : lower;
      let ch=vertical ? '▌' : '▀';
      if (classic) {
        fg=nearest16(fg); bg=nearest16(bg);
        // Bold-as-bright clients cannot express a bright background.
        if (caps.boldBright && bg>=8) {
          if (fg===bg) { ch='█'; bg=0; }
          else if (fg<8) { ch=vertical?'▐':'▄'; [fg,bg]=[bg,fg]; }
          else bg-=8;
        }
      }
      screen.set(left+x,top+y,ch,fg,bg);
    }
  }
}

// VGA stores each glyph in a 32-byte slot. Nine-dot line drawing extends
// column eight only for C0h..DFh. Sixteen-dot clocks double each source bit.
function fontPixel(f,x,y,blink) {
  const {font,cursor}=f, width=font.width??8;
  const row=Math.floor(y/font.height), col=Math.floor(x/width), i=row*f.width+col;
  const sy=y%font.height, sx=width===16 ? (x%16)>>1 : x%width;
  const page=(f.flags[i]&2 && font.b) || font.a;
  const code=f.bytes[i], bits=page[code*32+sy];
  const ink=sx===8 ? font.lineGraphics && code>=0xc0 && code<=0xdf && (bits&1) : bits&(128>>sx);
  const caret=cursor.visible && row===cursor.row && col===cursor.col &&
    sy>=(cursor.start??font.height-2) && sy<=(cursor.end??font.height-1);
  return caret || (ink && (blink || !(f.flags[i]&1))) ? f.fg[i] : f.bg[i];
}

export function pixelsFor(f,web=false,blink=true) {
  const text=f.mode==='text';
  const w=text ? f.width*(f.font.width??8) : f.width, h=text ? f.height*f.font.height : f.height;
  // The web canvas has a fixed wire size. Native Kitty/Sixel use square
  // pixels, so expand the short axis before applying TAF's bitmap budget.
  const ratio=text ? w/h : aspect(f);
  const dw=Math.max(w,Math.round(h*ratio)), dh=Math.max(h,Math.round(w/ratio));
  const scale=Math.min(1,Math.sqrt(limit/(dw*dh)));
  const width=web?320:Math.max(1,Math.floor(dw*scale)), height=web?200:Math.max(1,Math.floor(dh*scale));
  const pixels=new Uint16Array(width*height);
  for (let row=0,k=0;row<height;row++) {
    const y=Math.floor(row*h/height);
    for (let col=0;col<width;col++,k++) {
      const x=Math.floor(col*w/width);
      if (text) {
        const v=fontPixel(f,x,y,blink);
        pixels[k]=(v>>8&0xf800)|(v>>5&0x7e0)|(v>>3&31);
      } else {
        const i=4*(y*w+x);
        pixels[k]=(f.rgba[i]>>3<<11)|(f.rgba[i+1]>>2<<5)|(f.rgba[i+2]>>3);
      }
    }
  }
  return {pixels,width,height};
}

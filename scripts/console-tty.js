// Map VGA bytes to printable Unicode. Never relay control bytes from the guest,
// including CP437's left arrow in position 27 (the terminal escape byte).
export const glyphs = Array.from(
  ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼' +
  Array.from({length:95}, (_,i)=>String.fromCharCode(i+32)).join('') + '⌂' +
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒ' +
  'áíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ '
);
const palette = [0x000000,0xaa0000,0x00aa00,0xaa5500,0x0000aa,0xaa00aa,0x00aaaa,0xaaaaaa,
  0x555555,0xff5555,0x55ff55,0xffff55,0x5555ff,0xff55ff,0x55ffff,0xffffff];
function color(rgb) {
  let best=Infinity, index=0;
  for (const [i,p] of palette.entries()) {
    const d = ((rgb>>16&255)-(p>>16&255))**2 + ((rgb>>8&255)-(p>>8&255))**2 + ((rgb&255)-(p&255))**2;
    if (d<best) { best=d; index=i; }
  }
  return index < 8 ? index+30 : index+82;
}

// Capture the pinned v86 text adapter's RGB values. Its default get_text_screen
// strips color. Clamp dimensions independently of VGA register values.
export function captureText(screen) {
  let width=0, height=0, cells, row=0, col=0, cursor=true, graphics=false;
  function resize(w,h) {
    width=Math.max(0, Math.min(w|0,160));
    height=Math.max(0, Math.min(h|0,60));
    cells=Array.from({length:height},()=>Array.from({length:width},()=>[32,0,0xaaaaaa]));
  }
  resize(80,25);
  screen.set_size_text=resize;
  screen.put_char=(y,x,c,_flags,bg,fg)=>{
    if (y>=0 && y<height && x>=0 && x<width) cells[y][x]=[c&255,bg,fg];
  };
  screen.update_cursor=(y,x)=>{ row=y; col=x; };
  screen.update_cursor_scanline=(_start,_end,visible)=>{ cursor=visible; };
  screen.set_mode=on=>{ graphics=on; };
  const text=()=>cells.map(line=>line.map(([byte])=>glyphs[byte]).join('')).join('\n');
  let prev=[], lastCursor='';
  function draw(columns,rows,banner,refresh=false) {
    const maxX=Math.min(columns,width), maxY=Math.min(rows-(banner?1:0),height);
    const colors=new Map();
    function ansi(rgb) {
      if (!colors.has(rgb)) colors.set(rgb,color(rgb));
      return colors.get(rgb);
    }
    const lines=[];
    if (graphics) lines.push('Graphics mode. Press Ctrl+] to discard.');
    else for (let y=0; y<maxY; ++y) {
      let out='', last='';
      for (let x=0; x<maxX; ++x) {
        const [byte,bg,fg]=cells[y][x];
        const style=ansi(fg)+';'+(ansi(bg)+10);
        if (last!==style) out+='\x1b['+style+'m';
        last=style;
        out+=glyphs[byte];
      }
      lines.push(out);
    }
    if (banner) lines.push('\x1b[30;106m'+banner.slice(0, Math.max(columns-1,0)));
    let changes=refresh || prev.length!==lines.length ? '\x1b[0m\x1b[2J' : '';
    const full=!!changes;
    for (const [i,line] of lines.entries())
      if (full || prev[i]!==line) changes+='\x1b['+(i+1)+';1H\x1b[0m\x1b[2K'+line;
    prev=lines;
    const pos=!graphics && cursor && row>=0 && row<maxY && col>=0 && col<maxX
      ? '\x1b['+(row+1)+';'+(col+1)+'H\x1b[?25h' : '\x1b[?25l';
    if (!changes && lastCursor===pos) return '';
    lastCursor=pos;
    return '\x1b[?25l'+changes+'\x1b[0m'+pos;
  }
  return {draw,text};
}

// IBM PC set 1, US keyboard. Each TTY event is a make/break pair, including
// modifier release. A disconnected terminal cannot leave a key held.
const named = new Map(Object.entries({
  escape:1, backspace:14, tab:15, return:28, enter:28, space:57,
  up:0x48, down:0x50, left:0x4b, right:0x4d, home:0x47, end:0x4f,
  pageup:0x49, pagedown:0x51, insert:0x52, delete:0x53, f11:87, f12:88,
}));
for(let i=1;i<=10;++i) named.set('f'+i,58+i);
const printable=new Map();
function bind(start,base,shifted) {
  for(let i=0;i<base.length;++i) {
    printable.set(base[i],[start+i,false]);
    printable.set(shifted[i],[start+i,true]);
  }
}
bind(2,'1234567890-=','!@#$%^&*()_+');
bind(16,'qwertyuiop[]','QWERTYUIOP{}');
bind(30,"asdfghjkl;'\x60",'ASDFGHJKL:"~');
bind(43,'\\zxcvbnm,./','|ZXCVBNM<>?');
printable.set(' ',[57,false]);
export function scanCodes(str,key={}) {
  let code=named.get(key.name), shifted=!!key.shift;
  const enhanced=code>=0x47 && code<=0x53;
  if (!code) {
    const pair=printable.get(str) ?? printable.get(key.name);
    if (!pair) return [];
    code=pair[0];
    shifted ||= pair[1];
  }
  const mods=[];
  if (key.ctrl) mods.push(29);
  if (key.meta) mods.push(56);
  if (shifted) mods.push(42);
  const prefix=enhanced?[224]:[];
  return [...mods,...prefix,code,...prefix,code|128,...mods.reverse().map(m=>m|128)];
}

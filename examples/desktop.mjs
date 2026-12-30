// Run with node examples/desktop.mjs after setup. One local OS account per home.
import {homedir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {lstatSync,mkdirSync,readdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {emitKeypressEvents} from 'node:readline';
import {startTafDesktop} from '../src/index.js';
import {paintDosCells} from '../src/dos-render.mjs';

const input=process.stdin, output=process.stdout;
const guide=[
  '@echo off','cls','echo TAF-DOS personal desktop','echo.',
  'echo C opens the FreeDOS prompt. Type EXIT to return.',
  'echo F opens Files. Try V to read a file, or M to create a folder.',
  'echo Q at the desktop saves your private drive and exits.',
  'echo F11 suspends. Run the example again to resume.',
  'echo F12 or Ctrl+] stops without saving.','echo.','pause','',
].join('\r\n');

function profile() {
  if (!isAbsolute(homedir())) throw Error('A private home directory is required');
  const root=join(realpathSync(homedir()),'.taf-dos-demo'), directory=join(root,'seed');
  // Only this dedicated, unmodified seed enters DOS. Never mount the project.
  for (const path of [root,directory]) {
    mkdirSync(path,{recursive:true,mode:0o700});
    const info=lstatSync(path);
    if (!info.isDirectory() || (process.getuid && (info.uid!==process.getuid() || info.mode&0o077)))
      throw Error('Expected a private demo directory');
  }
  const file=join(directory,'GUIDE.BAT');
  if (!readdirSync(directory).length) writeFileSync(file,guide,{flag:'wx',mode:0o600});
  const info=lstatSync(file);
  if (readdirSync(directory).length!==1 || !info.isFile() || info.nlink!==1 ||
      info.size!==guide.length || readFileSync(file,'utf8')!==guide)
    throw Error('Demo seed changed. Keep only the original GUIDE.BAT in the seed folder.');
  return {directory,apps:[{name:'Desktop guide',path:'GUIDE.BAT'}],warmBoot:true,
    virtualDisk:{mode:'private',root:join(root,'disks'),door:'demo',owner:1,generation:'v1'},
    checkpoint:{root:join(root,'sessions'),owner:'local',policy:[1]}};
}

// VGA RGB to ANSI 16. paintDosCells supplies printable CP437 glyphs and
// graphics half-blocks. Only the host emits terminal control sequences.
const palette=[0x000000,0xaa0000,0x00aa00,0xaa5500,0x0000aa,0xaa00aa,0x00aaaa,0xaaaaaa,
  0x555555,0xff5555,0x55ff55,0xffff55,0x5555ff,0xff55ff,0x55ffff,0xffffff];
function ansi(c) {
  let best=Infinity, index=0;
  for (let i=0;i<16;i++) {
    const p=palette[i];
    const d=((c>>16&255)-(p>>16))**2+((c>>8&255)-(p>>8&255))**2+((c&255)-(p&255))**2;
    if (d<best) { best=d; index=i; }
  }
  return index<8 ? 30+index : 82+index;
}
let previous=[], caret='', width=0, latest;
function draw() {
  if (!latest || output.destroyed || output.writableNeedDrain) return;
  const cols=Math.min(output.columns||80,160), rows=Math.min(output.rows||25,60);
  const lines=Array(rows).fill(''), colors=new Map();
  let style='', cursor='';
  function color(c) {
    if (!colors.has(c)) colors.set(c,ansi(c));
    return colors.get(c);
  }
  paintDosCells({cols,rows,clear(){},hideCursor(){},
    showCursor(x,y){ cursor='\x1b['+(y+1)+';'+(x+1)+'H\x1b[?25h'; },
    set(x,y,ch,fg,bg) {
      const next=color(fg)+';'+(color(bg)+10);
      if (!lines[y]) { lines[y]=' '.repeat(x); style=''; }
      if (next!==style) lines[y]+='\x1b['+next+'m';
      lines[y]+=ch;
      style=next;
    },
  },latest);
  const refresh=cols!==width || rows!==previous.length;
  let out=refresh ? '\x1b[0m\x1b[2J' : '';
  for (let y=0;y<rows;y++)
    if (refresh || lines[y]!==previous[y]) out+='\x1b['+(y+1)+';1H\x1b[0m\x1b[2K'+lines[y];
  if (out || cursor!==caret) output.write('\x1b[?25l'+out+'\x1b[0m'+cursor);
  previous=lines; width=cols; caret=cursor;
}

async function main() {
  if (!input.isTTY || !output.isTTY || process.argv.length!==2)
    throw Error('Run node examples/desktop.mjs in an interactive ANSI terminal');
  const guest=startTafDesktop({...profile(),onFrame(frame){ latest=frame; draw(); }});
  let stopped=false;
  function stop() { stopped=true; guest.kill(); }
  function key(text,k) {
    if (k.name==='f12' || k.sequence==='\x1d') return stop();
    // Node marks a standalone Escape as Meta after the escape timeout.
    guest.key(/^[ -~]$/.test(text) ? text : k.name,{ctrl:k.ctrl,shift:k.shift,alt:k.meta && k.name!=='escape'});
  }
  const signals=['SIGINT','SIGTERM','SIGHUP'];
  try {
    for (const signal of signals) process.on(signal,stop);
    input.once('end',stop).once('error',stop);
    output.once('error',stop).on('drain',draw).on('resize',draw);
    emitKeypressEvents(input);
    input.setRawMode(true).on('keypress',key).resume();
    output.write('\x1b[?1049h\x1b[?7l\x1b[0m\x1b[2J\x1b[HStarting FreeDOS...');
    const error=await guest.done;
    if (error && !stopped) throw Error(error);
    return guest.suspended ? 'Suspended. Run again to resume.' : error ? 'Stopped without saving.' : 'Drive saved.';
  } finally {
    guest.kill();
    for (const signal of signals) process.off(signal,stop);
    output.off('drain',draw).off('resize',draw);
    input.off('keypress',key).pause();
    if (!input.destroyed) input.setRawMode(false);
    if (!output.destroyed) output.write('\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l');
    await guest.done;
  }
}
main().then(console.log).catch(error=>{
  console.error(error.message.replace(/[\x00-\x1f\x7f-\x9f]/g,'?'));
  process.exitCode=1;
});

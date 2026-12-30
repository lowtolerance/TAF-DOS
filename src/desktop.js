// Build the private D: launcher. Only DOS paths and printable display
// names cross the boundary. The real prompt and file browser run in DOS.
import {createHash} from 'node:crypto';
import {shortName} from './disk.js';
import {defaultQuotaBytes} from './virtual-disk.js';
import {glyphs} from '../scripts/console-tty.js';
import {desktopDriver} from './desktop-driver.js';
import {fileManager} from './desktop-files.js';

function application(app,i) {
  if (!app || typeof app.name!=='string' || !/^[ -~]{1,27}$/.test(app.name) ||
      !app.name.trim() || typeof app.path!=='string' || app.path.length>60 ||
      !/^[A-Za-z0-9_.\\/-]+$/.test(app.path) ||
      Object.keys(app).some(k=>!['name','path'].includes(k)))
    throw Error('Invalid desktop application');
  const parts=app.path.split(/[\\/]/).map(shortName);
  const cmd=parts.pop();
  if (!/\.(COM|EXE|BAT)$/.test(cmd)) throw Error('Expected a DOS executable or batch file');
  const bat=cmd.endsWith('.BAT');
  return {key:String(i+1),row:9+i,label:app.name.trim(),dir:'\\'+parts.join('\\'),
    program:bat?'A:\\COMMAND.COM':cmd,tail:bat?' /C .\\'+cmd:'',leaf:cmd};
}

function record({row,key,dir='\\',program='',tail='',leaf=''}) {
  const b=Buffer.alloc(128);
  b[0]=row;
  b[1]=key.charCodeAt(0);
  b.write(dir,2,'ascii');
  b.write(program,64,'ascii');
  b[79]=tail.length;
  b.write(tail+'\r',80,'ascii');
  b.write(leaf,100,'ascii');
  return b;
}

function page(rows,quotaBytes=defaultQuotaBytes) {
  const data=Buffer.alloc(4000);
  function write(x,y,s,attr=0x1f) {
    let p=160*y+2*x;
    for(const ch of s) {
      const code=glyphs.indexOf(ch);
      if (code<0 || x++>=80 || p>=4000) throw Error('Desktop layout error');
      data[p++]=ch===' '?32:code;
      data[p++]=attr;
    }
  }
  const rule=(y,s)=>write(3,y,'─ '+s+' '+'─'.repeat(31-s.length),0x1b);
  for(let y=0;y<25;y++) write(0,y,' '.repeat(80),y===0?0x30:y===24?0x70:0x17);
  write(2,0,'TAF-DOS   /   Desktop',0x3f);
  write(50,0,'FreeDOS   ·   TAF-DOS 1.7',0x30);
  write(2,2,'╔'+'═'.repeat(35)+'╗',0x1b);
  write(2,21,'╚'+'═'.repeat(35)+'╝',0x1b);
  for(let y=3;y<=20;y++) {
    write(2,y,'║',0x1b); write(38,y,'║',0x1b);
  }
  rule(3,'TOOLS');
  rule(8,'APPLICATIONS');
  rule(18,'SESSION');
  for(const {row,key,label} of rows) {
    write(5,row,'['+key+']',0x1e);
    write(10,row,label);
  }
  if(rows.length===3) {
    write(5,10,'Launch a program from Files',0x17);
    write(5,11,'or the command prompt.',0x17);
  }
  // A CP437 sunset. Keep backgrounds in the low eight so blink-enabled
  // terminals can show the same scene. Each half block carries two colors.
  const peaks=[10,11,10,9,8,7,9,10,11,10,11,12,11,10,11,12,13,14,15,15,14,15,14,13,12,11,12,11,10,8,7,8,9,10,11,10];
  const shore=[12,11,12,13,12,13,14,13,14,15,16,16,17,17,18,18,19,19,19,19,19,19,19,18,18,17,17,16,15,14,14,13,12,11,10,11];
  function pixel(x,y) {
    if (y>=19) {
      const i=y-19, d=Math.abs(x-20+Math.sin(i*2));
      if (x<6-i || x>=30+i) return 0;
      if (d<[6,4,5,2,4,2,1,3,1][i]) return [6,14,6,13,6,13,5,5,13][i];
      if (d<13-i && (x+3*i)%7<3) return i<3?5:3;
      return 1;
    }
    if (y>=shore[x]) return 0;
    if (y>=peaks[x]) return y===peaks[x] && x<15 && peaks[x+1]>y ? 3 : 1;
    const sun=(x-20)**2+((y-11)*.9)**2;
    if (sun<36) return y<9?14:y<12?6:y===12||y===15?4:12;
    return y<5?1:y<10?5:4;
  }
  for(let y=0;y<14;y++) for(let x=0;x<36;x++) {
    const a=pixel(x,y*2),b=pixel(x,y*2+1);
    let glyph='▀', attr=(b<<4)|a;
    if (a===b && a>7) { glyph='█'; attr=a; }
    else if (b>7) { glyph='▄'; attr=(a<<4)|b; }
    else if (y===2 && a===1 && b===5) { glyph='░'; attr=0x1d; }
    else if (a===b && a===5) { glyph='▒'; attr=0x5d; }
    else if (a===b && a===4) { glyph='░'; attr=0x4c; }
    else if (y>9 && a===1 && b===1 && (x*13+y*11)%17<4) { glyph='─'; attr=0x19; }
    write(42+x,2+y,glyph,attr);
  }
  for(const [x,y,ch] of [[2,1,'·'],[8,0,'·'],[12,1,'∙'],[24,0,'·'],[32,1,'·'],[28,1,'∙']])
    write(42+x,2+y,ch,0x1f);
  write(43,17,'PRIVATE DRIVE',0x1b);
  write(43,18,'C:\\        00000 KiB free in DOS');
  const quota=quotaBytes%1048576===0 ? quotaBytes/1048576+' MiB' : quotaBytes+' bytes';
  write(43,19,'Save limit     '+quota,0x1e);
  write(43,21,'F11  Suspend and return later',0x17);
  write(43,22,'F12  Stop without saving',0x17);
  write(2,23,'↑↓ Select    Enter Open    Q Save',0x1e);
  write(2,24,'Press a shortcut or use the arrows.',0x70);
  write(43,24,'Changes save on normal exit.',0x70);
  return data;
}

export function desktopProfile(options) {
  const {apps=[],directory,virtualDisk,checkpoint,onFrame,onPhase,fps,warmBoot,memsize,xms,idleKeys,idleHalt}=options;
  const allowed=['apps','directory','virtualDisk','checkpoint','onFrame','onPhase','fps','warmBoot','memsize','xms','idleKeys','idleHalt'];
  if (Object.keys(options).some(k=>!allowed.includes(k)) || virtualDisk?.mode!=='private' ||
      !virtualDisk.generation || !checkpoint?.owner || !Array.isArray(apps) || apps.length>9)
    throw Error('Expected an isolated private desktop with an account generation, checkpoint and up to 9 apps');
  const rows=[
    {key:'C',row:5,label:'Command prompt',program:'A:\\COMMAND.COM',tail:' /E:2048'},
    {key:'F',row:6,label:'Files',program:'D:\\FILES.COM'},
    ...Array.from(apps,application),
    {key:'Q',row:19,label:'Save and exit'},
  ];
  const launcher=Buffer.concat([desktopDriver,page(rows,virtualDisk.quotaBytes),Buffer.from([rows.length]),...rows.map(record)]);
  // D: is frozen during suspension. A different menu must never silently
  // resume an old program or switch launchers under an existing caller.
  const revision=createHash('sha256').update(launcher).update(fileManager).digest('hex');
  return {directory,virtualDisk,onFrame,onPhase,fps,warmBoot,memsize,xms,idleKeys,idleHalt,
    checkpoint:{...checkpoint,policy:['desktop-1',revision,checkpoint.policy]},
    display:'vga',command:'D:\\DESK.COM',drops:{'DESK.COM':launcher,'FILES.COM':fileManager}};
}

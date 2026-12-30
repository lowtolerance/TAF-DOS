// Local-only, offline setup tool. Not imported by the runtime package or board.
import { basename, dirname, join, parse, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { emitKeypressEvents } from 'node:readline';
import { V86 } from 'v86';
import { asset, systemAssets } from '../src/assets.js';
import { makeFloppy } from '../src/floppy.js';
import { openGame, transactionPath } from '../src/storage.js';
import { captureText, scanCodes } from './console-tty.js';

const lines=(...s)=>Buffer.from(s.join('\r\n')+'\r\n','ascii');
const image=name=>({buffer:Uint8Array.from(asset(name)).buffer});
function checkCopy(root) {
  const stat=lstatSync(root,{bigint:true});
  const rel=relative(root,realpathSync('.'));
  if (!stat.isDirectory() || root===parse(root).root ||
      (!isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+sep)))
    throw Error('Choose a separate offline game copy');
  if (lstatSync(transactionPath(root),{throwIfNoEntry:false}))
    throw Error('Unresolved DOS transaction or journal');
  const locks=join(dirname(root),'.taf-dos-locks-'+basename(root));
  const group=lstatSync(locks,{throwIfNoEntry:false});
  if (group && (!group.isDirectory() || readdirSync(locks).length))
    throw Error('DOS snapshot has outstanding locks');
  return stat.dev+'-'+stat.ino;
}

export function openConsole(copy,{allowSave=false}={}) {
  if (typeof copy!=='string' || !copy.trim()) throw Error('Specify an offline copy');
  const path=resolve(copy);
  if ((process.platform==='win32' && path.startsWith('\\\\')) || !lstatSync(path).isDirectory())
    throw Error('Expected a local offline copy');
  const root=realpathSync(path), id=checkCopy(root);
  const game=openGame(root);
  const {image:floppy,drivers}=systemAssets({xms:true});
  const boot=makeFloppy(floppy,{
    ...drivers,
    'FDCONFIG.SYS':lines('!SWITCHES=/F','!FILES=100','!IDLEHALT=3','DEVICE=A:\\HIMEMX.EXE',
      'SHELL=A:\\COMMAND.COM /E:2048 /P=A:\\FDAUTO.BAT'),
    'FDAUTO.BAT':lines('@echo off','C:','cls',
      'echo TAF-DOS offline setup. Close your editor and type EXIT to finish.',
      'A:\\COMMAND.COM /E:2048','if errorlevel 1 goto bad','echo TAF-END>COM2',
      'goto end',':bad','echo TAF-ERROR>COM2',':end'),
  });
  const vm=new V86({
    wasm_path:fileURLToPath(new URL('v86.wasm',import.meta.resolve('v86'))),
    bios:image('seabios.bin'), vga_bios:image('vgabios.bin'),
    fda:{buffer:boot.buffer}, hda:{buffer:game.disk.buffer}, boot_order:0x321,
    fastboot:true, boot_menu:false, memory_size:16*1024**2, net_device:{type:'none'},
    disable_mouse:true, disable_speaker:true, acpi:false, uart1:true, autostart:true,
  });
  const target={}, screen=captureText(target), ready=Promise.withResolvers();
  let keyboardReady=false;
  vm.add_listener('emulator-ready',()=>{
    Object.assign(vm.screen_adapter,target);
    keyboardReady=true;
    ready.resolve();
  });
  let status='', finished=false, ended=false, stopped, closed=false;
  vm.add_listener('serial1-output-byte',byte=>{
    if (closed || ended) return;
    if (byte!==10) { status=(status+String.fromCharCode(byte)).slice(-32); return; }
    const line=status.trim();
    status='';
    if (line!=='TAF-END' && line!=='TAF-ERROR') return;
    ended=true;
    stopped=new Promise(resolve=>setImmediate(resolve)).then(()=>vm.stop());
    finished=line==='TAF-END';
  });
  return {
    screen,
    get finished(){ return finished; },
    get ended(){ return ended; },
    key(str,event) {
      if (keyboardReady && !ended && !closed) vm.keyboard_send_scancodes(scanCodes(str,event));
    },
    async close(save=false) {
      if (closed) throw Error('Console has closed');
      closed=true;
      const permitted=save===true && allowSave===true && finished;
      try {
        await ready.promise;
        await (stopped ?? vm.stop());
        if (save) {
          if (!permitted) throw Error('Saving requires --allow-save and a completed EXIT');
          if (checkCopy(root)!==id) throw Error('Offline copy was replaced');
          game.commit();
        }
      } finally { await vm.destroy(); }
    },
  };
}

async function main(args) {
  const input=process.stdin, output=process.stdout;
  if (args[0]!=='--copy' || !args[1] || args.length>3 || (args.length===3 && args[2]!=='--allow-save'))
    throw Error('Usage: node scripts/console.js --copy OFFLINE_DIRECTORY [--allow-save]');
  if (!input.isTTY || !output.isTTY || !input.setRawMode)
    throw Error('The offline DOS console requires an interactive terminal');
  const allowSave=args[2]==='--allow-save';
  const session=openConsole(args[1],{allowSave});
  const result=Promise.withResolvers(), queue=[];
  let timer, saved=false, lastSize='', redraw=true;
  const discard=()=>result.resolve(false);
  function onKey(s,k) {
    if (s==='\x1d' || k?.sequence==='\x1d') return discard();
    if (session.ended) {
      if (s==='\x13' && allowSave && session.finished) result.resolve(true);
      return;
    }
    if (queue.length<512) queue.push([s,k]);
  }
  function paint() {
    if (output.writableNeedDrain) return;
    const size=output.columns+'x'+output.rows;
    const status=session.ended
      ? session.finished ? (allowSave?'Finished   Ctrl+S save and exit   Ctrl+] discard':'Finished   Ctrl+] discard')
        : 'DOS error   Ctrl+] discard'
      : (allowSave?'Offline copy   Type EXIT before Ctrl+S to save':'Disposable copy   Saving disabled')+'   Ctrl+] discard';
    const banner=session.ended || output.rows>25 ? status : '';
    const bytes=session.screen.draw(output.columns,output.rows,banner,redraw || size!==lastSize);
    if (bytes) output.write(bytes);
    redraw=false;
    lastSize=size;
  }
  const signals=['SIGINT','SIGTERM','SIGHUP'];
  try {
    for (const signal of signals) process.once(signal,discard);
    input.once('end',discard);
    input.once('error',discard);
    output.once('error',discard);
    emitKeypressEvents(input);
    input.setRawMode(true);
    input.on('keypress',onKey);
    input.resume();
    output.write('\x1b[?1049h\x1b[?7l');
    let count=0;
    timer=setInterval(()=>{
      try {
        if (queue.length) session.key(...queue.shift());
        if (!(count++%5)) paint();
      } catch (error) { result.reject(error); }
    },20);
    saved=await result.promise;
  } finally {
    clearInterval(timer);
    for (const signal of signals) process.off(signal,discard);
    input.off('keypress',onKey);
    input.pause();
    try {
      if (!input.destroyed) input.setRawMode(false);
      if (!output.destroyed) output.write('\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l');
    } finally { await session.close(saved); }
  }
  console.log(saved?'Offline copy saved.':'Discarded DOS session.');
}

if (import.meta.main) main(process.argv.slice(2)).catch(e=>{
  console.error(String(e.message).replace(/[\x00-\x1f\x7f-\x9f]/g,'?'));
  process.exitCode=1;
});

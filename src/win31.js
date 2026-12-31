// D16 is a compatibility study. Only the operator supplies setup media.
// Every installation is a private C: with a deterministic, empty seed.
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {isAbsolute,join,relative,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {readWin31Media} from './win31-media.js';
import {leaseDisk,openVirtualDisk} from './virtual-disk.js';
import {checkDiskLayout,readDisk} from './disk.js';

function profile({root,owner,generation}) {
  if (typeof root!=='string' || !isAbsolute(root) || !Number.isSafeInteger(owner) || owner<1 ||
    typeof generation!=='string' || !generation.trim() || generation.length>256)
    throw Error('Supply an absolute private store, a numeric owner and a stable account generation');
  return {mode:'private',root,owner,generation,door:'win31-d16',quotaBytes:32*1024**2};
}

function setupFiles(media) {
  const files=readWin31Media(media);
  if (!files.some(file=>file.path==='SETUP.EXE' && file.data.length))
    throw Error('Missing SETUP.EXE on the supplied media');
  checkDiskLayout(files.map(({path,data})=>({path:'WINSETUP/'+path,data})));
  return files;
}

// A structural check only. Neither filenames nor sizes establish an edition,
// provenance, a complete distribution or a successful installation.
export function reviewWin31Media(media) {
  const files=setupFiles(media);
  return {sources:media.length,files:files.length,bytes:files.reduce((n,f)=>n+f.data.length,0)};
}

function inspect(directory,virtualDisk) {
  const lock=leaseDisk(directory,virtualDisk);
  try {
    const {disk}=openVirtualDisk(directory,lock.profile);
    const files=new Map(readDisk(disk).map(({path,data})=>[path,data?.length]));
    const has=name=>!!files.get('WINDOWS/'+name);
    return {
      empty:files.size===0,
      launcher:has('WIN.COM'),kernel286:has('SYSTEM/KRNL286.EXE'),
      systemIni:has('SYSTEM.INI'),winIni:has('WIN.INI'),notepad:has('NOTEPAD.EXE'),
      documentBytes:files.get('D16.TXT')??null
    };
  } finally {lock.release();}
}

export function inspectWin31({root,owner,generation,...extra}={}) {
  if (Object.keys(extra).length) throw Error('Unknown Windows disk option');
  const virtualDisk=profile({root,owner,generation});
  const seed=mkdtempSync(join(tmpdir(),'taf-d16-check-'));
  try {return inspect(seed,virtualDisk);}
  finally {rmSync(seed,{recursive:true,force:true,maxRetries:5});}
}

const commands=new Map([
  ['setup','F:\\WINSETUP\\SETUP.EXE /I'],
  ['desktop','C:\\WINDOWS\\WIN.COM /S'],
  ['notepad','C:\\WINDOWS\\WIN.COM /S NOTEPAD.EXE'],
  ['reopen','C:\\WINDOWS\\WIN.COM /S NOTEPAD.EXE C:\\D16.TXT'],
  ['dos','A:\\COMMAND.COM']
]);

export function launchWin31(start,{root,owner,generation,action='desktop',media,
  onFrame,onPhase,fps=15,...extra}={}) {
  if (Object.keys(extra).length || !commands.has(action) || typeof onFrame!=='function' ||
      (onPhase!==undefined && typeof onPhase!=='function') ||
      !Number.isInteger(fps) || fps<1 || fps>30)
    throw Error('Invalid Windows 3.1 profile');
  const setup=action==='setup';
  if (setup ? !Array.isArray(media) : media!==undefined)
    throw Error('Supply setup files only during setup');
  const virtualDisk=profile({root,owner,generation});
  const files=setup?setupFiles(media):null;
  if (setup) {
    const outside=p=>isAbsolute(p)||p==='..'||p.startsWith('..'+sep);
    for (const path of media) {
      if (!outside(relative(root,resolve(path))) || !outside(relative(resolve(path),root)))
        throw Error('Keep the media and private store separate');
    }
  }
  const temp=mkdtempSync(join(tmpdir(),'taf-d16-'));
  const cleanup=()=>rmSync(temp,{recursive:true,force:true,maxRetries:5});
  try {
    const directory=join(temp,'empty');
    mkdirSync(directory,{mode:0o700});
    const state=inspect(directory,virtualDisk);
    let resourceDir,command=commands.get(action);
    const drops={};
    const before=['SET PATH=C:\\WINDOWS;C:\\WINDOWS\\SYSTEM;A:\\'];
    // Visiting the DOS prompt before setup must not populate a fresh C:.
    if (action==='dos') before.push('SET TEMP=D:\\','SET TMP=D:\\');
    else before.push('IF NOT EXIST C:\\TEMP\\NUL MD C:\\TEMP','SET TEMP=C:\\TEMP','SET TMP=C:\\TEMP');
    if (setup) {
      if (!state.empty) throw Error('Setup requires a fresh private drive');
      // The IDE guard and DOS read-only driver cover this copy. Never mount
      // the original path or persist the setup tree in the caller save.
      resourceDir=join(temp,'source');
      const source=join(resourceDir,'WINSETUP');
      mkdirSync(source,{recursive:true,mode:0o700});
      for (const {path,data} of files)
        writeFileSync(join(source,path),data,{flag:'wx',mode:0o600});
      // Some installers return success on Cancel. Do not publish a
      // partial C: unless the installer also created the launcher.
      drops['D16FAIL.COM']=Buffer.from('b8014ccd21','hex'); // DOS exit 1
      drops['D16SET.BAT']=Buffer.from(['@echo off',command,'IF ERRORLEVEL 1 GOTO FAILED',
        'IF EXIST C:\\WINDOWS\\WIN.COM GOTO FINISHED',':FAILED','D:\\D16FAIL.COM',
        ':FINISHED',''].join('\r\n'),'ascii');
      command='D:\\D16SET.BAT';
      before.push('F:','CD \\WINSETUP','IF ERRORLEVEL 1 GOTO BAD');
    } else if (action!=='dos') {
      if (!state.launcher) throw Error('No C:\\WINDOWS\\WIN.COM on this private drive');
      if (action!=='desktop' && !state.notepad) throw Error('No C:\\WINDOWS\\NOTEPAD.EXE');
      if (action==='reopen' && !state.documentBytes) throw Error('Save a nonempty C:\\D16.TXT first');
    }
    const guest=start({directory,virtualDisk,resourceDir,drops,command,before,
      cwd:setup || action==='dos'?'':'WINDOWS',xms:true,memsize:16,warmBoot:false,
      idleKeys:false,display:'vga',fps,onFrame,onPhase});
    guest.done=guest.done.finally(cleanup);
    return guest;
  } catch (error) {cleanup();throw error;}
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startTafDesktop} from '../src/index.js';
import {readDisk} from '../src/disk.js';
import {leaseDisk,openVirtualDisk} from '../src/virtual-disk.js';
import {videoProbe} from './video.js';

function fixture(t,apps=[]) {
  const root=mkdtempSync(join(tmpdir(),'taf-desktop-')), directory=join(root,'seed');
  mkdirSync(directory);
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  return {directory,apps,warmBoot:true,fps:25,
    virtualDisk:{mode:'private',root:join(root,'disks'),owner:1,generation:'a',door:'desk'},
    checkpoint:{root:join(root,'sessions'),owner:'caller-1',policy:[1]}};
}

function drive({directory,virtualDisk}) {
  const lease=leaseDisk(directory,virtualDisk);
  try {
    const files=readDisk(openVirtualDisk(directory,lease.profile).disk);
    return new Map(files.map(f=>[f.path,f.data]));
  } finally { lease.release(); }
}

// Gate input on actual video output, including character echo from FreeCOM.
// A hidden BIOS prompt or a skipped initialization frame must not lose a key.
async function visit(profile,play) {
  const phases=[];
  let next=Promise.withResolvers(), last='';
  const guest=startTafDesktop({...profile,onPhase:p=>phases.push(p),onFrame(frame){
    last=frame.bytes ? Buffer.from(frame.bytes).toString('latin1') : '';
    next.resolve({frame,text:last});
    next=Promise.withResolvers();
  }});
  const deadline=setTimeout(()=>guest.kill(),40000);
  guest.done.then(()=>next.resolve(null));
  async function wait(label,check,key) {
    if (key) guest.key(key);
    for (;;) {
      const view=await next.promise;
      if (!view) assert.fail('Waiting for '+label+': '+await guest.done+'\n'+last.trim());
      if (check(view.text,view.frame)) return view.frame;
    }
  }
  async function type(line) {
    // Keep each burst smaller than the BIOS typeahead buffer.
    for (let i=0;i<line.length;i+=4) {
      for (const ch of line.slice(i,i+4)) guest.key(ch);
      const prefix=line.slice(0,i+4).toUpperCase();
      await wait('echo '+prefix,s=>s.toUpperCase().includes(prefix));
    }
    guest.key('enter');
  }
  try {
    const pause=await play({wait,type,phases});
    const waitingFor=pause?'suspend':'save and exit';
    if (pause) assert.equal(guest.key('f11'),true);
    else guest.key('q');
    const error=await guest.done;
    assert.equal(error,null,waitingFor+': '+error+'\n'+last.trim());
    assert.equal(guest.suspended,!!pause);
  } finally {
    clearTimeout(deadline);
    guest.kill();
    await guest.done;
  }
}

const desktop=s=>/TAF-DOS/i.test(s) && /Desktop/i.test(s) && !s.includes('TAF-DOS  /  FILES');
const prompt=s=>/C:\\>\s*$/i.test(s);

test('desktop launches a nested COM, suspends in mode 13h and restores its text menu',
  {timeout:100000},async t=>{
    const p=fixture(t,[{name:'Video test',path:'APPS\\VIDEO.COM'}]);
    mkdirSync(join(p.directory,'APPS'));
    writeFileSync(join(p.directory,'APPS','VIDEO.COM'),videoProbe);
    const mode13=(_,f)=>f.indices?.[0]===4 && f.indices.at(-1)===1;
    let frame;
    await visit(p,async({wait})=>{
      const menu=await wait('launcher',s=>desktop(s) && /Video test/i.test(s));
      assert.deepEqual([menu.width,menu.height],[80,25]);
      await wait('video probe',(_,f)=>f.bytes?.[0]===88 && f.bytes[1]===27,'1');
      frame=await wait('indexed pixels',mode13,'A');
      assert.deepEqual([frame.width,frame.height],[320,200]);
      return true;
    });
    // Do not silently resume under a new shortcut, or consume the old image
    // on the failed attempt. The original menu must still resume correctly.
    const changed=startTafDesktop({...p,apps:[],onFrame(){}});
    const guard=setTimeout(()=>changed.kill(),30000);
    try { assert.match(await changed.done,/session damaged or game changed/); }
    finally { clearTimeout(guard); }
    await visit(p,async({wait,type,phases})=>{
      const restored=await wait('restored graphics',mode13);
      assert.deepEqual(phases,['restored','connected']);
      assert.deepEqual(restored.indices,frame.indices);
      assert.deepEqual(restored.palette,frame.palette);
      await wait('custom font',(_,f)=>f.font?.a[88*32]===165,'up');
      await wait('launcher after COM',desktop,'enter');

      // Running the unmodified guest from FreeCOM must take the same VGA
      // path as using the launcher's hotkey and return to its own caller.
      await wait('FreeCOM prompt',prompt,'c');
      await type('apps\\video.com');
      await wait('text mode from shell',(_,f)=>f.bytes?.[0]===88 && f.bytes[1]===27);
      const direct=await wait('graphics from shell',mode13,'A');
      assert.deepEqual(direct.indices,frame.indices);
      await wait('custom font from shell',(_,f)=>f.font?.a[88*32]===165,'up');
      await wait('shell after COM',prompt,'enter');
      await type('exit');
      await wait('desktop after EXIT',desktop);
    });
    assert.deepEqual(readdirSync(p.directory),['APPS']);
    assert.deepEqual(readFileSync(join(p.directory,'APPS','VIDEO.COM')),videoProbe);
  });

test('desktop FreeCOM saves a redirected command to the signed-in caller’s C drive only',
  {timeout:100000},async t=>{
    const p=fixture(t);
    await visit(p,async({wait,type})=>{
      const menu=await wait('desktop',desktop);
      const screen=Buffer.from(menu.bytes).toString('latin1');
      assert.match(screen,/\b32648 KiB free in DOS/);
      assert.match(screen,/Save limit\s+8 MiB/);
      await wait('FreeCOM prompt',prompt,'c');
      await type('echo copper>note.txt');
      await wait('redirection complete',prompt);
      await type('exit');
      await wait('desktop after EXIT',desktop);
    });
    assert.equal(drive(p).get('NOTE.TXT').toString('ascii').trim(),'copper');
    assert.ok(!drive({...p,virtualDisk:{...p.virtualDisk,owner:2}}).has('NOTE.TXT'));
    assert.deepEqual(readdirSync(p.directory),[]);
    await visit(p,async({wait,type})=>{
      await wait('reopened desktop',desktop);
      await wait('FreeCOM prompt',prompt,'c');
      await type('type note.txt');
      await wait('reopened document',s=>s.includes('copper') && prompt(s));
      await type('exit');
      await wait('desktop after EXIT',desktop);
    });
  });

test('desktop file manager views, renames, copies, confirms delete and navigates folders',
  {timeout:60000},async t=>{
    const p=fixture(t), original=join(p.directory,'NOTE.TXT');
    const content=Buffer.from('Notes from C drive\r\n'+'0123456789'.repeat(500));
    writeFileSync(original,content);
    const list=s=>s.includes('TAF-DOS  /  FILES') && s.includes('Esc Desktop');
    await visit(p,async({wait,type})=>{
      await wait('desktop',desktop);
      await wait('file list',s=>list(s) && s.includes('NOTE.TXT'),'f');
      await wait('text preview',s=>s.includes('Viewer') && s.includes('Notes from C drive'),'v');
      await wait('return from viewer',list,'escape');
      await wait('rename prompt',s=>s.includes('Rename to:'),'r');
      await type('entry.txt');
      await wait('renamed file',s=>list(s) && s.includes('ENTRY.TXT') && !s.includes('NOTE.TXT'));
      await wait('copy prompt',s=>s.includes('Copy to:'),'c');
      await type('mirror.txt');
      await wait('copy',s=>list(s) && s.includes('MIRROR.TXT'));
      const confirm=s=>s.includes('Delete? [Y/N]  ENTRY.TXT');
      await wait('delete prompt',confirm,'d');
      await wait('declined delete',s=>list(s) && s.includes('ENTRY.TXT'),'n');
      await wait('second delete prompt',confirm,'d');
      await wait('confirmed delete',s=>list(s) && !s.includes('ENTRY.TXT') && s.includes('MIRROR.TXT'),'y');
      await wait('folder prompt',s=>s.includes('New folder:'),'m');
      await type('docs');
      const folder=await wait('folder',s=>list(s) && s.includes('DOCS') && s.includes('<FOLDER>'));
      // DOS may reuse the deleted first file's directory entry.
      const row=Math.floor(Buffer.from(folder.bytes).indexOf('DOCS')/folder.width);
      if (row!==folder.cursor.row)
        await wait('folder selected',(_,f)=>f.cursor.row===row,row>folder.cursor.row?'down':'up');
      await wait('empty folder',s=>s.includes('C:\\DOCS') && s.includes('Empty folder'),'enter');
      await wait('parent folder',s=>list(s) && s.includes('MIRROR.TXT'),'backspace');
      await wait('desktop after file manager',desktop,'escape');
    });
    const saved=drive(p);
    assert.deepEqual(saved.get('MIRROR.TXT'),content);
    assert.equal(saved.get('DOCS'),null);
    assert.ok(!saved.has('ENTRY.TXT') && !saved.has('NOTE.TXT'));
    assert.deepEqual(readdirSync(p.directory),['NOTE.TXT']);
    assert.deepEqual(readFileSync(original),content);
  });

test('desktop file manager pages across large listings and protects existing files',
  {timeout:60000},async t=>{
    const p=fixture(t);
    for(let i=0;i<33;i++) {
      const name='F'+String(i).padStart(2,'0')+'.TXT';
      writeFileSync(join(p.directory,name),'Page test '+i);
    }
    const list=s=>s.includes('TAF-DOS  /  FILES') && s.includes('Esc Desktop');
    await visit(p,async({wait,type})=>{
      await wait('desktop',desktop);
      await wait('first page',s=>list(s) && s.includes('F00.TXT') && s.includes('33 items'),'f');
      await wait('next page',s=>list(s) && s.includes('F16.TXT') && !s.includes('F00.TXT'),'pagedown');
      await wait('last page',s=>list(s) && s.includes('F32.TXT') && !s.includes('F31.TXT'),'end');
      await wait('previous page',s=>list(s) && s.includes('F16.TXT'),'pageup');
      await wait('first page again',s=>list(s) && s.includes('F00.TXT'),'home');
      for(const [key,label,name,error] of [
        ['m','New folder:','con','Use a valid'],
        ['r','Rename to:','..','Use a valid'],
        ['r','Rename to:','abcdefgh.txtx','Use a valid'],
        ['c','Copy to:','lpt2.txt','Use a valid'],
        ['c','Copy to:','f01.txt','DOS operation failed'],
      ]) {
        await wait(label,s=>s.includes(label),key);
        await type(name);
        await wait('refuse '+name,s=>s.includes(error));
        await wait('unchanged listing',s=>list(s) && s.includes('F00.TXT'),'escape');
      }
      await wait('last page again',s=>list(s) && s.includes('F32.TXT'),'end');
      await wait('selected final file',s=>s.includes('Page test 32') && s.includes('Viewer'),'enter');
      await wait('last entry',s=>list(s) && s.includes('F32.TXT'),'escape');
      await wait('delete last entry',s=>s.includes('Delete? [Y/N]  F32.TXT'),'d');
      await wait('selection on previous page',(s,f)=>list(s) && s.includes('32 items') &&
        s.includes('F31.TXT') && f.cursor.row===18,'y');
      await wait('last remaining entry',s=>s.includes('Page test 31') && s.includes('Viewer'),'v');
      await wait('files',list,'escape');
      await wait('desktop after paging',desktop,'escape');
    });
    const saved=drive(p);
    assert.equal(saved.size,32);
    assert.equal(saved.get('F00.TXT').toString(),'Page test 0');
    assert.equal(saved.get('F01.TXT').toString(),'Page test 1');
    assert.ok(!saved.has('F32.TXT'));
    assert.equal(readdirSync(p.directory).length,33);
  });

test('desktop file manager launches a batch in its folder and previews wrapped lines',
  {timeout:60000},async t=>{
    const p=fixture(t), tools=join(p.directory,'TOOLS');
    mkdirSync(tools);
    writeFileSync(join(tools,'START.BAT'),'@echo off\r\necho opened>OUT.TXT\r\ncd \\\r\n');
    writeFileSync(join(tools,'WORDS.TXT'),('x'.repeat(72)+'\r\n').repeat(20)+'final line\r\n');
    const toolsList=s=>s.includes('C:\\TOOLS') && s.includes('Esc Desktop');
    await visit(p,async({wait})=>{
      await wait('desktop',desktop);
      await wait('folder',s=>s.includes('Esc Desktop') && s.includes('<FOLDER>'),'f');
      await wait('program listing',s=>toolsList(s) && s.includes('START.BAT'),'enter');
      await wait('same directory after batch',s=>toolsList(s) && s.includes('OUT.TXT'),'enter');
      await wait('select preview', (s,f)=>toolsList(s) && f.cursor.row===4,'down');
      await wait('21 full lines on one page',s=>s.includes('Viewer  /  WORDS.TXT') &&
        s.includes('final line') && s.includes('End of preview'),'enter');
      await wait('files',toolsList,'escape');
      await wait('desktop',desktop,'escape');
    });
    const saved=drive(p);
    assert.equal(saved.get('TOOLS/OUT.TXT').toString().trim(),'opened');
    assert.ok(!saved.has('OUT.TXT'));
    assert.deepEqual(readdirSync(tools).sort(),['START.BAT','WORDS.TXT']);
  });

test('desktop arrow keys, missing batch and explicit relative batch execution',
  {timeout:60000},async t=>{
    const p=fixture(t,[{name:'Missing',path:'MISSING.BAT'},{name:'Tools',path:'tools/dir.bat'}]);
    mkdirSync(join(p.directory,'TOOLS'));
    writeFileSync(join(p.directory,'TOOLS','DIR.BAT'),
      '@echo off\r\necho started>OK.TXT\r\necho Desktop shortcut ran\r\npause\r\n');
    const selected=row=>(s,f)=>desktop(s) && f.cursor.row===row;
    await visit(p,async({wait})=>{
      await wait('desktop',selected(5));
      await wait('wrap to exit',selected(19),'up');
      await wait('wrap to prompt',selected(5),'down');
      await wait('missing batch',s=>s.includes('Unable to open this program'),'1');
      await wait('return from missing batch',selected(9),'enter');
      await wait('next application',selected(10),'down');
      await wait('nested batch',s=>s.includes('Desktop shortcut ran'),'enter');
      await wait('back from batch',selected(10),'space');
    });
    assert.equal(drive(p).get('TOOLS/OK.TXT').toString().trim(),'started');
    assert.deepEqual(readdirSync(join(p.directory,'TOOLS')),['DIR.BAT']);
  });

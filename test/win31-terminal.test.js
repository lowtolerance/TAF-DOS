import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {runWin31Terminal} from '../scripts/win31-terminal.mjs';

const f8='\x1b[19~',f9='\x1b[20~',f11='\x1b[23~',f12='\x1b[24~';
const altRight='\x1b[1;3C',altDown='\x1b[1;3B';
function terminal(t,{columns=80,rows=26,raw=false}={}) {
  const input=Object.assign(new PassThrough(),{isTTY:true,isRaw:raw,
    setRawMode(mode){this.isRaw=mode;return this;}});
  let wire='',kills=0,releases=0,frame;
  const output=Object.assign(new EventEmitter(),{isTTY:true,columns,rows,
    write(s){wire+=s;return true;}});
  const keys=[],mouse=[],job=Promise.withResolvers();
  const done=runWin31Terminal(render=>{
    frame=render;
    return {
      done:job.promise,kill(){kills++;job.resolve('guest killed');},
      key:(...args)=>keys.push(args),pointer:packet=>mouse.push(packet),
      releaseInput(){releases++;}
    };
  },{input,output});
  t.after(async()=>{job.resolve(null);await done.catch(()=>{});});
  return {done,keys,mouse,input,output,frame,finish:job.resolve,
    get kills(){return kills;},get releases(){return releases;},
    read(){const value=wire;wire='';return value;}};
}

test('D16 opens only on a real TTY and restores raw mode on launch failure',async()=>{
  let started=false;
  await assert.rejects(runWin31Terminal(()=>{started=true;},{input:{},output:{}}),/interactive/);
  assert.equal(started,false);
  const input=Object.assign(new PassThrough(),{isTTY:true,setRawMode(v){this.isRaw=v;}});
  let outputText='';
  const output=Object.assign(new EventEmitter(),{isTTY:true,write:s=>{outputText+=s;}});
  await assert.rejects(runWin31Terminal(()=>{throw Error('missing medium');},{input,output}),/missing medium/);
  assert.equal(input.isRaw,false);
  assert.equal(input.listenerCount('keypress'),0);
  assert.match(outputText,/\x1b\[\?1049l$/);
});

test('D16 shows inert CP437 cells, pans text and passes keyboard chords through',async t=>{
  const ui=terminal(t,{columns:40,rows:14});
  const bytes=Buffer.alloc(80*25,32);
  bytes.set([27,93,7]);
  bytes.write('FINDME',80*16+43);
  const text={mode:'text',width:80,height:25,bytes,flags:new Uint8Array(2000),
    fg:Array(2000).fill(0xffffff),bg:Array(2000).fill(0),cursor:{row:0,col:0,visible:true}};
  ui.frame(text);
  const shown=ui.read();
  assert.match(shown,/←\]•/);
  assert.doesNotMatch(shown,/FINDME|\x1b\]/);
  ui.input.write(altRight+altDown);
  assert.match(ui.read(),/FINDME/);
  ui.input.write(f8+'\x1bOS'+f8+f8+'\tX');
  ui.input.emit('keypress',undefined,{name:'escape',meta:true,sequence:'\x1b'});
  assert.deepEqual(ui.keys,[
    ['f4',{alt:true,ctrl:false,shift:false}],['alt'],
    ['tab',{alt:false,ctrl:false,shift:false}],['X',{alt:false,ctrl:false,shift:true}],
    ['escape',{alt:false,ctrl:false,shift:false}]
  ]);
  ui.finish(null);
  await ui.done;
  assert.equal(ui.kills,0);
  assert.equal(ui.releases,1);
  assert.equal(ui.input.isRaw,false);
  assert.equal(ui.output.listenerCount('drain'),0);
  assert.match(ui.read(),/\x1b\[\?1049l$/);
});

test('D16 graphics zoom resolves single VGA pixels and pans before ANSI 16 reduction',async t=>{
  const ui=terminal(t);
  const rgba=Buffer.alloc(640*480*4);
  rgba.set([255,255,255,255],(215*640+280)*4);
  rgba.set([85,255,85,255],(215*640+386)*4);
  const frame={mode:'graphics',width:640,height:480,rgba};
  ui.frame(frame);
  const overview=ui.read();
  assert.match(overview,/F9 Zoom/);
  assert.doesNotMatch(overview,/\x1b\[9[27];40m▀/);
  ui.input.write(f9+f9+f9);
  const zoom=ui.read();
  assert.match(zoom,/1:1/);
  assert.match(zoom,/\x1b\[97;40m▀/);
  ui.input.write(altRight);
  const moved=ui.read();
  assert.match(moved,/\x1b\[92;40m▀/);
  assert.doesNotMatch(overview+zoom+moved,/\x1b\[[0-9;]*(?:38|48);[25];/);
  assert.deepEqual(ui.keys,[]);
  ui.output.writableNeedDrain=true;
  ui.input.write(f9);
  assert.equal(ui.read(),'');
  ui.output.writableNeedDrain=false;
  ui.output.emit('drain');
  assert.match(ui.read(),/Fit/);
  ui.finish(null);
  await ui.done;
});

test('D16 pointer mode sends PS/2 relative motion, clicks and drag, then releases on resize',async t=>{
  const ui=terminal(t);
  ui.input.write(f11+'\x1b[C\x1b[1;2B\x1b[1;5D\rrd\x1b[A');
  assert.deepEqual(ui.mouse,[
    {dx:12,dy:0,left:false},{dx:0,dy:1,left:false},{dx:-48,dy:0,left:false},
    {left:true},{},{right:true},{},{left:true},{dx:0,dy:-12,left:true}
  ]);
  assert.match(ui.read(),/Release/);
  ui.output.columns=30;
  ui.output.emit('resize');
  assert.equal(ui.releases,2);
  assert.match(ui.read(),/Resize/);
  ui.input.write('x');
  assert.deepEqual(ui.keys,[]);
  ui.output.columns=80;
  ui.output.emit('resize');
  ui.input.write('r');
  assert.equal(ui.keys[0][0],'r');
  ui.finish(null);
  await ui.done;
});

test('D16 emergency exit, EOF and guest failure restore the TTY without claiming success',async t=>{
  for (const stop of [f12,'\x1d',null]) {
    const ui=terminal(t,{raw:true});
    if (stop) ui.input.write(stop);
    else ui.input.emit('end');
    await assert.rejects(ui.done,/interrupted/);
    assert.equal(ui.kills,1);
    assert.equal(ui.releases,1);
    assert.equal(ui.input.isRaw,true);
    assert.equal(ui.output.listenerCount('resize'),0);
  }
  const ui=terminal(t);
  ui.finish('Disk full');
  await assert.rejects(ui.done,/Disk full/);
  assert.equal(ui.kills,0);
  assert.equal(ui.input.isRaw,false);
});

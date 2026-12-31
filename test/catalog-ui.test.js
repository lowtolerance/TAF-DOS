import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createDosCatalog} from '../src/catalog.js';
import {browseCatalog,page,wire,wireUpdate} from '../scripts/catalog-ui.mjs';
import {seedDemo} from '../scripts/catalog-demo.mjs';

function app(id,settings={}) {
  return {manifest:{id:'test.'+id,title:id,version:'1.0.0',author:'Harbor',
    description:'Test package',entry:'APP.COM',display:'vga',storage:'scratch',
    grants:['identity'],...settings},sha256:'a'.repeat(64),files:[{}],size:123};
}

function terminal(t,catalog,columns=80,rows=25) {
  const input=new PassThrough();
  input.setRawMode=raw=>{input.isRaw=raw;return input;};
  let out='';
  const output=Object.assign(new EventEmitter(),{columns,rows,write:s=>{out+=s;return true;}});
  const done=browseCatalog(catalog,{input,output,plain:false});
  t.after(async()=>{input.emit('end');await done;});
  return {
    input,output,done,
    key(name,text){input.emit('keypress',text,{name});},
    read(){const s=out;out='';return s;}
  };
}

test('plain catalog lists the active profile and requests without controls or a guest',async()=>{
  let out='';
  await browseCatalog({list:()=>[app('one',{description:'\x1b]0;title\x07'})]},
    {input:{},output:{write:s=>out+=s}});
  assert.match(out,/one   v1\.0\.0/);
  assert.match(out,/VGA \/ scratch/);
  assert.match(out,/Requests  identity/);
  assert.match(out,/1 file \/ 123 bytes/);
  assert.doesNotMatch(out,/[^ -~\n]/);
});

test('40x14 navigation, detail scroll, search and host-only packages',async t=>{
  let launched=false;
  const ui=terminal(t,{list:()=>[app('post',{display:'serial'}),
    app('log',{storage:'private',description:'A long summary. '.repeat(14)})],
    launch(){launched=true;}},40,14);
  assert.match(ui.read(),/2 INSTALLED/);
  ui.key('return');
  assert.match(ui.read(),/SERIAL \/ scratch/);
  ui.key('return');
  ui.key('escape');
  ui.key('down');
  ui.key('return');
  assert.match(ui.read(),/Requires a host session/);
  ui.key('pagedown');
  assert.match(ui.read(),/SHA-256/);
  ui.key('return');
  assert.equal(launched,false);
  ui.key('escape');
  ui.input.write('/miss\r');
  assert.match(ui.read(),/No matches/);
  ui.key('escape');
  ui.output.columns=80;
  ui.output.rows=25;
  ui.output.emit('resize');
  const wide=ui.read();
  assert.match(wide,/▀/);
  assert.doesNotMatch(wide,/\x1b\[(38|48);/);
  ui.input.write('q');
  await ui.done;
  assert.equal(ui.input.isRaw,false);
  assert.equal(ui.output.listenerCount('resize'),0);
  assert.match(ui.read(),/\x1b\[\?1049l/);
});

test('details pin the selected release without grants, guest bytes are inert and exit restores the browser',async t=>{
  const job=Promise.withResolvers();
  const keys=[];
  let launch;
  const ui=terminal(t,{list:()=>[app('one'),app('two')],launch(id,options){
    launch={id,options};
    return {key:k=>keys.push(k),kill:()=>job.resolve('stopped'),done:job.promise};
  }});
  ui.input.write('/TWO\r\r');
  assert.equal(launch,undefined);
  assert.match(ui.read(),/Requests  identity/);
  ui.input.write('\r');
  assert.equal(launch.id,'test.two');
  assert.deepEqual(Object.keys(launch.options).sort(),['expected','onFrame']);
  assert.equal(launch.options.expected,'a'.repeat(64));
  launch.options.onFrame({mode:'text',bytes:[27,93,7],width:3,height:1,
    fg:[0xffffff,0xffffff,0xffffff],bg:[0,0,0],flags:[0,0,0],cursor:{row:0,col:0,visible:false}});
  const guest=ui.read();
  assert.match(guest,/←\]•/);
  assert.doesNotMatch(guest,/\x1b\]/);
  ui.output.columns=40;
  ui.output.rows=14;
  const bytes=Buffer.alloc(80*25,32);
  bytes.write('PORT',80*16+43);
  launch.options.onFrame({mode:'text',bytes,width:80,height:25,
    fg:Array(2000).fill(0xffffff),bg:bytes,flags:bytes,cursor:{row:0,col:0,visible:false}});
  assert.doesNotMatch(ui.read(),/PORT/);
  for (const name of ['down','right']) ui.input.emit('keypress',undefined,{meta:true,name});
  assert.match(ui.read(),/PORT/);
  ui.input.write('q');
  assert.deepEqual(keys,['q']);
  job.resolve(null);
  await job.promise;
  assert.match(ui.read(),/Returned from FreeDOS/);
  ui.input.write('q');
  await ui.done;
});

test('stale selections refresh without retry or exposing host errors',t=>{
  let attempts=0;
  const ui=terminal(t,{list:()=>attempts?[]:[app('old')],launch(){
    attempts++;
    throw Error('private path');
  }});
  ui.input.write('\r\r\r');
  assert.equal(attempts,1);
  const out=ui.read();
  assert.match(out,/Launch blocked/);
  assert.match(out,/Catalog is empty/);
  assert.doesNotMatch(out,/private path/);
});

test('the three disposable catalog apps boot, take keys and exit in FreeDOS',async t=>{
  const root=mkdtempSync(join(tmpdir(),'taf-catalog-ui-'));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4}));
  const catalog=createDosCatalog({root});
  seedDemo(catalog);
  const paths={
    'harbor.run':[['A light in the fog','2'],['Alongside','1'],['SAFE IN PORT','q']],
    'harbor.ledger':[['THE NIGHT LEDGER','2'],['WESTBOUND','q']],
    'harbor.caller':[['Press any key','return']]
  };
  const items=catalog.list();
  assert.equal(items.length,3);
  for (const {manifest,sha256} of items) {
    assert.deepEqual(manifest.grants,[]);
    assert.equal(manifest.storage,'scratch');
    const steps=paths[manifest.id];
    let text='';
    const guest=catalog.launch(manifest.id,{expected:sha256,warmBoot:true,onFrame(f){
      if (f.mode!=='text' || !steps.length) return;
      text=Buffer.from(f.bytes).toString('latin1');
      if (text.includes(steps[0][0])) guest.key(steps.shift()[1]);
    }});
    const timer=setTimeout(()=>guest.kill(),30000);
    try {
      assert.equal(await guest.done,null,manifest.id);
      assert.equal(guest.exitCode,0);
      assert.equal(steps.length,0);
      if (manifest.id==='harbor.caller') assert.match(text,/CALLER REPORT.*Offline/s);
    } finally {
      clearTimeout(timer);
      guest.kill();
      await guest.done;
    }
  }
});

// Interpret the subset of ANSI generated by the browser. Compare final
// character and color pairs, including cells omitted by subsequent updates.
function receiver() {
  let cells,x,y,visible,fg=7,bg=0;
  return (data,expected)=>{
    const {cols,rows}=expected;
    for (let i=0;i<data.length;) {
      if (data[i]!=='\x1b') {
        assert.ok(x>=0 && x<cols && y>=0 && y<rows);
        cells.put(x++,y,data[i++],fg,bg);
        continue;
      }
      const match=/^\x1b\[([?;0-9]+)([A-Za-z])/.exec(data.slice(i));
      assert.ok(match);
      const [,args,op]=match;
      i+=match[0].length;
      if (op==='J' && args==='2') cells=page(cols,rows);
      else if (op==='H') [y,x]=args.split(';').map(v=>Number(v)-1);
      else if ((op==='h'||op==='l') && args==='?25') visible=op==='h';
      else if (op==='m' && args==='0') {fg=7;bg=0;}
      else if (op==='m') {
        assert.match(args,/^(3[0-7]|9[0-7]);(4[0-7]|10[0-7])$/);
        const [a,b]=args.split(';').map(Number);
        fg=a>=90?a-82:a-30;
        bg=b>=100?b-92:b-40;
      } else assert.fail('Unexpected control '+match[0]);
    }
    assert.deepEqual(cells.data,expected.data);
    assert.deepEqual([fg,bg],[7,0]);
    assert.equal(visible?'\x1b['+(y+1)+';'+(x+1)+'H\x1b[?25h':'',expected.cursor);
  };
}

test('sparse ANSI 16 updates preserve one-cell CP437, attributes, cursor and resize',t=>{
  const receive=receiver();
  let previous;
  function update(frame) {
    const bytes=wireUpdate(frame,previous);
    receive(bytes,frame);
    previous=frame;
    return bytes;
  }
  const first=page(80,25);
  first.bar(12,'╔═╦═╦═╦═╦═╦═╦═╗',15,4);
  update(first);
  assert.equal(update(first),'');
  const second=page(80,25);
  first.data.copy(second.data);
  second.put(77,12,'█',15,4);
  const delta=update(second);
  const prior='\x1b[?25l\x1b[13;1H'+wire(second)[12]+'\x1b[0m';
  t.diagnostic('single block update: '+Buffer.byteLength(prior)+' → '+Buffer.byteLength(delta)+' bytes');
  assert.ok(Buffer.byteLength(delta)<Buffer.byteLength(prior)/3);
  const third=page(80,25);
  second.data.copy(third.data);
  third.put(2,12,'╦',2,13); // color-only change
  third.put(4,12,'░',2,13);
  third.put(77,12,' ',15,4);
  third.put(79,12,'×',15,4); // unrecognized glyph becomes a question mark
  third.put(79,24,'Φ',13,11);
  third.cursor='\x1b[11;30H\x1b[?25h';
  update(third);
  update({...third,cursor:'\x1b[11;31H\x1b[?25h'});
  update({...third,cursor:''});
  const narrow=page(40,14);
  narrow.put(39,13,'▄',11,3);
  assert.match(update(narrow),/\x1b\[2J/);
  assert.match(update(third),/\x1b\[2J/);
});

test('the next drain compares the latest guest frame with the last accepted update',t=>{
  const job=Promise.withResolvers();
  let paint;
  const ui=terminal(t,{list:()=>[app('one')],launch(id,{onFrame}){
    paint=onFrame;
    return {kill:()=>job.resolve(null),done:job.promise};
  }});
  ui.input.write('\r\r');
  const frame={mode:'text',width:80,height:25,bytes:Buffer.alloc(2000,32),
    cursor:{row:0,col:0,visible:false},flags:Buffer.alloc(2000),
    fg:Array(2000).fill(0xffffff),bg:Array(2000).fill(0)};
  paint(frame);
  ui.read();
  ui.output.writableNeedDrain=true;
  frame.bytes[0]=65;
  paint(frame);
  frame.bytes[1]=66;
  paint(frame);
  frame.bytes[0]=67;
  paint(frame);
  assert.equal(ui.read(),'');
  ui.output.writableNeedDrain=false;
  ui.output.emit('drain');
  assert.match(ui.read(),/CB/);
  ui.output.emit('drain');
  assert.equal(ui.read(),'');
});

test('D17 F9 keeps the guest interactive and restores the source on a scene change',t=>{
  const job=Promise.withResolvers(),keys=[];
  let paint;
  const ui=terminal(t,{list:()=>[app('one')],launch(id,{onFrame}){
    paint=onFrame;
    return {key:k=>keys.push(k),kill:()=>job.resolve(null),done:job.promise};
  }},40,14);
  ui.input.write('\r\r');
  const frame={mode:'text',width:80,height:25,bytes:Buffer.alloc(2000,32),
    cursor:{row:0,col:0,visible:false},flags:Buffer.alloc(2000),
    fg:Array(2000).fill(0xffffff),bg:Array(2000).fill(0)};
  frame.bytes.write('Original DOS');
  const view={title:'Harbor',description:'New route',actions:[{key:'2',label:'Go south'}],
    lines:[],colors:[]};
  paint(frame,view);
  ui.read();
  ui.key('f9');
  assert.match(ui.read(),/Go south/);
  ui.key('2','2');
  assert.deepEqual(keys,['2']);
  paint(frame,null);
  assert.match(ui.read(),/Original DOS/);
  paint(frame,view);
  ui.read();
  ui.key('f9');
  assert.match(ui.read(),/Original DOS/);
});

test('D20 F8 toggles native HUD and releases the key when the binding disappears',t=>{
  const job=Promise.withResolvers(),keys=[];
  let paint;
  const ui=terminal(t,{list:()=>[app('one')],launch(id,{onFrame}){
    paint=onFrame;
    return {key:k=>keys.push(k),kill:()=>job.resolve(null),done:job.promise};
  }},40,14);
  ui.input.write('\r\r');
  const frame={mode:'text',width:40,height:14,bytes:Buffer.alloc(560,32),
    cursor:{row:0,col:0,visible:false},flags:Buffer.alloc(560),
    fg:Array(560).fill(0xffffff),bg:Array(560).fill(0)};
  frame.bytes.write('Last line',520);
  paint(frame,{hud:[{role:'ammo',value:'48',label:'AMMO'}]});
  assert.match(ui.read(),/AMMO/);
  ui.key('f8');
  assert.match(ui.read(),/Last line/);
  ui.key('f8');
  assert.match(ui.read(),/AMMO/);
  paint(frame,null);
  ui.key('f8');
  assert.deepEqual(keys,['f8']);
});

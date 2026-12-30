import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createDosCatalog} from '../src/catalog.js';
import {browseCatalog} from '../scripts/catalog-ui.mjs';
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

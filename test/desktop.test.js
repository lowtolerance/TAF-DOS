import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopProfile} from '../src/desktop.js';
import {desktopDriver} from '../src/desktop-driver.js';
import {glyphs} from '../scripts/console-tty.js';

const profile={virtualDisk:{mode:'private',generation:'first'},checkpoint:{owner:'alice'}};
const app={name:'Editor',path:'tools/edit.exe'};

test('desktop only accepts private resumable profiles with plain DOS shortcuts',()=>{
  for (const extra of [{command:'override'},{drops:{}},{shared:true},{virtualDisk:{mode:'scratch'}},
    {virtualDisk:{mode:'private'}},{checkpoint:undefined},{apps:new Array(10).fill(app)},
    {apps:[null]},{apps:[{...app,tail:'args'}]},{apps:[{...app,name:'\x1b[H'}]},
    {apps:[{...app,name:'a'.repeat(28)}]},{apps:[{...app,name:'  '}]}])
    assert.throws(()=>desktopProfile({...profile,...extra}));
  for (const path of ['..\\TEST.EXE','/TEST.EXE','D:\\TEST.EXE','CON.EXE','X//A.BAT',
    'TEST.TXT','A&DIR.BAT','%COMSPEC%.COM','NAME TOO LONG.EXE','RUN.COM X','A.EXE\r\n'])
    assert.throws(()=>desktopProfile({...profile,apps:[{...app,path}]}),undefined,path);
});

test('nine apps fit the 80x25 CP437 launcher and only the two guest tools are mounted on D',()=>{
  const apps=Array.from({length:9},(_,i)=>({...app,name:'Application '+(i+1)}));
  const config=desktopProfile({...profile,apps});
  assert.equal(config.command,'D:\\DESK.COM');
  assert.equal(config.display,'vga');
  assert.deepEqual(Object.keys(config.drops).sort(),['DESK.COM','FILES.COM']);
  const com=config.drops['DESK.COM'], page=com.subarray(desktopDriver.length);
  assert.equal(page.length,4001+12*128);
  assert.equal(page[4000],12);
  const text=Array.from({length:2000},(_,i)=>glyphs[page[i*2]]).join('');
  assert.ok(text.includes('╔═') && text.includes('▀'));
  for(let i=0;i<9;i++) assert.ok(text.slice(80*(9+i),80*(10+i)).includes('['+(i+1)+']  '+apps[i].name));
  assert.ok(text.includes('[Q]  Save and exit'));
  assert.ok(!page.subarray(0,4000).some((v,i)=>i%2===1 && v>=128),'no blink attribute');
  assert.deepEqual(config.checkpoint.policy,desktopProfile({...profile,apps,fps:12}).checkpoint.policy);
  assert.notDeepEqual(config.checkpoint.policy,desktopProfile({...profile,apps:[]}).checkpoint.policy);
});

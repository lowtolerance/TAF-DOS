// Optional D11 integration check with the host’s installed TAF package.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {createDosNetwork, startTafDos} from '../src/index.js';
import {paintDosCells, pixelsFor} from '../src/dos-render.mjs';
import {serialProbe} from '../test/network-serial.js';
import {videoProbe} from '../test/video.js';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps, nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';

const room=createDosNetwork({limit:2});
const directory=mkdtempSync(join(tmpdir(),'d11-display-'));
const guests=[], screens=['',''], video=[], result=[];
const expected=['RX FF-00 OK','RX 00-FF OK'];
const stop=()=>guests.forEach(g=>g.kill());
const timeout=setTimeout(stop,50000);
let bothReady=false, received=false, serialLeak=0;

function draw(i,frame) {
  if (received) return;
  if (!video[i] && frame.bytes?.[0]===88 && frame.bytes?.[1]===27) {
    guests[i].key('A');
  } else if (!video[i] && frame.indices?.[0]===4 && frame.indices.at(-1)===1) {
    video[i]=frame;
    guests[i].key('up');
  } else if (video[i] && !screens[i] && frame.font?.a[88*32]===165) {
    screens[i]='VGA font ready';
    guests[i].key('enter');
  } else if (screens[i] && frame.bytes) {
    screens[i]=Buffer.from(frame.bytes).toString('latin1').replace(/\s+/g,' ').trim();
    if (!bothReady && screens.every(s=>s.includes('COM1 READY'))) {
      bothReady=true;
      guests[1].key('4');
      guests[0].key('3');
    }
    if (screens[i].includes(expected[i])) result[i]=frame;
    if (result[0] && result[1]) {
      received=true;
      for (const g of guests) g.key('enter');
    }
  }
}

function verifyKitty(wire,display,frame) {
  const source=pixelsFor(frame);
  assert.equal(display.present(source),'kitty');
  const data=Buffer.concat(wire.take()).toString('ascii');
  const chunks=[...data.matchAll(/\x1b_G([^;]+);([0-9A-Za-z+/=]+)\x1b\\/g)];
  assert.ok(chunks.length);
  assert.ok(chunks[0][1].includes('f=24,o=z,s='+source.width+',v='+source.height+','));
  for (let i=0;i<chunks.length;i++)
    assert.ok(chunks[i][1].endsWith('m='+Number(i+1<chunks.length)));
  const bytes=inflateSync(Buffer.from(chunks.map(m=>m[2]).join(''),'base64'),{maxOutputLength:3*524288});
  assert.equal(bytes.length,3*source.pixels.length);
  for (let i=0;i<source.pixels.length;i++) {
    const p=source.pixels[i];
    if (bytes[3*i]!==Math.floor((p>>11)*255/31) ||
        bytes[3*i+1]!==Math.floor((p>>5&63)*255/63) ||
        bytes[3*i+2]!==Math.floor((p&31)*255/31)) assert.fail('Kitty pixel mismatch at '+i);
  }
  assert.ok(new Set(source.pixels).size>1);
  display.release();
  assert.match(Buffer.concat(wire.take()).toString('ascii'),/\x1b_Ga=d,/);
  return source.pixels.length;
}

function project(i, name, caps) {
  // The 100x29 terminal allows the complete custom VGA font to reach Kitty.
  const wire=new MemoryTransport({caps,cols:100,rows:29});
  const session=new TerminalSession(wire);
  const display=adaptiveDisplay(session,{request:'auto'});
  const image=video[i], final=result[i];
  wire.take();
  try {
    assert.deepEqual([image.width,image.height],[320,200]);
    assert.deepEqual([...image.rgba.subarray(0,4)],[168,0,0,255]);
    assert.deepEqual([...image.rgba.subarray(-4)],[0,0,168,255]);
    let pixels=0;
    if (name==='Kitty') {
      pixels+=verifyKitty(wire,display,image);
      assert.equal(final.font?.a[88*32],165,'real guest font retained after VIDEO.COM');
      pixels+=verifyKitty(wire,display,final);
    } else {
      paintDosCells(session.screen,image,caps,nearest16);
      session.flush();
      const out=caps.decode(Buffer.concat(wire.take()));
      assert.match(out,/[▀▄█▌▐]/);
      assert.doesNotMatch(out,/\x1b_G/);
      if (caps.color===16) assert.doesNotMatch(out,/(?:38|48);[25];/);
      if (caps.color===256) assert.match(out,/(?:38|48);5;/);
      if (caps.color==='truecolor') assert.match(out,/(?:38|48);2;/);
    }
    // Force a complete fallback redraw, including after retiring the bitmap.
    session.screen.invalidate();
    paintDosCells(session.screen,final,caps,nearest16);
    session.flush();
    const bytes=Buffer.concat(wire.take()), encoded=caps.decode(bytes);
    const decoded=encoded.replace(/\x1b\[[0-9;]*m/g,'').replace(/\x1b\[[0-9;?]*[A-Za-z]/g,' ').replace(/\s+/g,' ');
    assert.doesNotMatch(encoded,/\x1b_G/);
    for (const item of ['COM1 READY','CONNECT 38400','DCD HIGH',expected[i],
      i?'RING / ATA':'DIAL 2002','╔═╗']) assert.ok(decoded.includes(item),item+' missing in '+JSON.stringify(decoded));
    if (caps.color===16) {
      assert.equal(caps.encoding,'cp437');
      assert.ok(Buffer.from(bytes.toString('latin1').replace(/\x1b\[[0-9;]*m/g,''),'latin1').includes(Buffer.from([201,205,187])));
      assert.doesNotMatch(encoded,/(?:38|48);[25];/);
    } else if (caps.color===256) assert.match(encoded,/(?:38|48);5;/);
    else assert.match(encoded,/(?:38|48);2;/);
    console.log(name,'node',i+1,expected[i],bytes.length,'terminal bytes',pixels,'Kitty pixels verified');
  } finally { display.release(); session.close(); }
}

try {
  writeFileSync(join(directory,'VIDEO.COM'),videoProbe);
  writeFileSync(join(directory,'MODEM.COM'),serialProbe);
  writeFileSync(join(directory,'LINK.BAT'),Buffer.concat([
    Buffer.from('@echo off\r\nVIDEO.COM\r\nif errorlevel 1 goto finish\r\necho '),
    Buffer.from([201,205,187]),
    Buffer.from('\r\nMODEM.COM\r\n:finish\r\n')
  ]));
  for (const i of [0,1]) {
    const network=room.port({node:i+1,serial:'modem',number:i?'2002':'1001'});
    const guest=startTafDos({directory,command:'LINK.BAT',network,display:'vga',warmBoot:true,
      virtualDisk:{mode:'scratch'},onFrame:f=>draw(i,f)},b=>{serialLeak+=b.length;});
    guests.push(guest);
    guest.done.then(error=>{if(error)stop();});
  }
  const status=await Promise.all(guests.map(g=>g.done));
  assert.deepEqual(status,[null,null],JSON.stringify({status,screens}));
  assert.ok(received);
  assert.equal(serialLeak,0);
  assert.equal(room.stats().nodes,0);
  assert.equal(room.stats().serialBytes,512+'ATDT2002\rATA\r'.length);
  for (const [name,caps] of [
    ['ANSI16',makeCaps('ansi')],['ANSI256',makeCaps('modern',{color:256})],
    ['Truecolor',makeCaps('modern')],
    ['Kitty',makeCaps('modern',{kittyGraphics:true,cellWidth:8,cellHeight:16})]
  ]) for(const i of [0,1]) project(i,name,caps);
  console.log('PASS',process.platform,process.version,room.stats());
} finally {
  clearTimeout(timeout);
  stop();
  await Promise.all(guests.map(g=>g.done));
  room.close();
  rmSync(directory,{recursive:true,force:true,maxRetries:5});
}

import {EventEmitter} from 'node:events';
import {inflateSync} from 'node:zlib';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {flight} from './flight.mjs';
const rbi=await import(pathToFileURL(resolve(process.argv[2],'index.mjs')));
const ch=new EventEmitter();
const emit=s=>setTimeout(()=>ch.emit('data',Buffer.from(s)),20);
let engine,step=0;
let loud=0,frame;const positions=new Set();
const timer=setTimeout(()=>{throw Error('Arcade timeout')},42000);
ch.end=()=>ch.emit('close');
ch.write=s=>{
  if(s===rbi.terminal.probe) {emit('\x1bP>|TAF Relay RBI1\x1b\\');return true;}
  const parts=[...s.matchAll(/RBI1;([SK]);(\d+);(\d+);\d+;[01];([\w+/=]+)/g)];
  if(!parts.length) {console.log('unexpected',String(s).slice(0,40));return true;}
  const [,kind,id,seq]=parts[0];
  const data=Buffer.from(parts.map(p=>p[4]).join(''),'base64').subarray(0,-4);
  if(kind==='S') {
    const {setup,colorDeltas}=JSON.parse(inflateSync(data));
    if(colorDeltas) {let c=0;setup.colors=colorDeltas.map(d=>c+=d);}
    engine=new rbi.Engine(setup);
    emit('\x1b_RBI1;A;'+id+';0\x1b\\');
  } else {
    const n=data.readUInt32LE(0),state=JSON.parse(data.subarray(4,4+n));
    const {picture,samples}=engine.frame(data.subarray(4+n));
    const pixels=Buffer.alloc(picture.length*4);
    picture.forEach((c,i)=>pixels.writeUInt32LE((c|0xff000000)>>>0,4*i));
    assert.equal(state.crc,crc32(pixels));
    if(samples?.some(x=>x))loud++;
    positions.add(state.title.split(",")[0]);
    if(++step===4)emit('1');
    if(step===22)emit('2');
    if(step===42)queueMicrotask(()=>{
      clearTimeout(timer);ch.end();
      console.log({positions,loud});
      assert.ok(loud && positions.size>1);
      verifyGameTiers([[frame,frame,/[▀▄█▌▐]/]]);
    });
  }
  return true;
};
import {crc32} from 'node:zlib';
import {verifyGameTiers} from './game-tiers.mjs';
flight(ch,rbi,process.argv[3],f=>frame=f);

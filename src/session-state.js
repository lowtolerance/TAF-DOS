// Operator-only storage outside the game tree. Never mount a checkpoint.
// The single-use claim is made before the first resumed instruction.
import {createHash,randomUUID} from 'node:crypto';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {mkdirSync,lstatSync,readFileSync,linkSync,unlinkSync,writeFileSync} from 'node:fs';
import {resolve,dirname,relative,isAbsolute,join,sep} from 'node:path';
import {privateCheckpoint} from './virtual-disk.js';
import {idleKeysDriver} from './idle-keys-driver.js';
const digest=(...parts)=>{
  const hash=createHash('sha256');
  for(const p of parts) hash.update(p);
  return hash.digest();
};
const limit=160*1024*1024;
const stat=path=>lstatSync(path,{throwIfNoEntry:false});

function location(options) {
  const {checkpoint,virtualDisk,shared,nodeFiles,maintenance,video,display,sound,doorApi,apiEnabled,tempDrive,resourceDir}=options;
  if(!checkpoint)return;
  const vga=!!video||display==='vga';
  if(shared||nodeFiles||maintenance||sound||doorApi||apiEnabled||tempDrive||resourceDir||
    ((vga||virtualDisk!==undefined)&&virtualDisk?.mode!=='private'))
    throw Error('Suspend requires an exclusive private guest with a private disk for VGA');
  const {root,owner}=checkpoint;
  if(typeof owner!=='string'||!owner.length||owner.length>512||typeof root!=='string'||!isAbsolute(root))
    throw Error('Invalid DOS checkpoint scope');
  const dir=resolve(options.directory);
  const outside=s=>isAbsolute(s)||s==='..'||s.startsWith('..'+sep);
  if(!outside(relative(dir,root))||!outside(relative(root,dir)))throw Error('Checkpoint overlaps game');
  if(virtualDisk) {
    const disk=privateCheckpoint(dir,virtualDisk,checkpoint);
    const id=digest(JSON.stringify(['session-2',owner,disk.save])).toString('hex');
    return {path:join(disk.sessions,id+'.vm'),disk,vga};
  }
  return {path:join(root,digest('session-1',owner).toString('hex')+'.vm')};
}

export function slot(options) {
  return location(options)?.path;
}

export function sessionState(options,sys,c,d,legacy) {
  const loc=location(options);
  if(!loc)return;
  const {path,disk,vga}=loc;
  const {checkpoint,command,before,cwd,lowMemory,fossil,paceSerial,overlayMoves,calibratePit}=options;
  // Keep the original serial digest byte-for-byte. A private-drive session
  // also binds the actual on-disk delta and both canonical storage locations.
  const revision=disk?.revision();
  const fields=[disk?2:1,sys.id,checkpoint.owner,checkpoint.policy,resolve(options.directory),
    command,before,cwd,lowMemory,fossil,paceSerial,overlayMoves,calibratePit];
  if(disk) fields.push(disk.save,disk.sessions,disk.quotaBytes,revision,vga,c.length,d.length);
  // The frozen D: determines whether the guest has a resident keyboard
  // driver. New VGA saves bind the switch and the exact driver image.
  const profile=fields.slice();
  if(vga && options.idleKeys!==undefined)
    profile.push('idle-keys-v1',options.idleKeys ? digest(idleKeysDriver).toString('hex') : false);
  let binding=digest(JSON.stringify(profile),c), legacySystem;
  function current() {
    if(disk && (slot(options)!==path || disk.revision()!==revision))
      throw Error('Private disk changed during DOS session');
  }
  let image;
  const info=stat(path);
  if(info) {
    if(!info.isFile()||info.nlink!==1||info.size>limit)throw Error('Invalid DOS session file');
    const bytes=readFileSync(path), body=bytes.subarray(32);
    const matches=()=>digest(binding,body).equals(bytes.subarray(0,32));
    if(!matches()) {
      // D9/D10 wrote the old tuple without a keyboard driver. Check the
      // complete historical binding before inflating or consuming anything.
      // Retain it for another suspend. Fresh boots use the new defaults.
      if(!legacy) throw Error('DOS session damaged or game changed');
      legacySystem=legacy();
      fields[1]=legacySystem.id;
      binding=digest(JSON.stringify(fields),c);
      if(!matches()) throw Error('DOS session damaged or game changed');
    }
    const payload=inflateRawSync(body,{maxOutputLength:limit});
    const length=payload.readUInt32LE(0);
    if((vga&&length!==8192)||length>65536||payload.length<=4+c.length+d.length+length)throw Error('Invalid DOS session lengths');
    let at=4;
    payload.copy(c,0,at,at+c.length);
    at+=c.length;
    payload.copy(d,0,at,at+d.length);
    at+=d.length;
    const history=Buffer.from(payload.subarray(at,at+length));
    at+=length;
    let claimed=false;
    image={history,bytes:payload.subarray(at),claim(){
      current();
      const live=stat(path);
      if(claimed || !live?.isFile() || live.nlink!==1 || live.dev!==info.dev ||
        live.ino!==info.ino || live.size!==info.size || live.ctimeMs!==info.ctimeMs)
        throw Error('DOS session changed or already claimed');
      // A second launcher cannot use the same snapshot. No replay on a crash.
      unlinkSync(path);
      claimed=true;
    }};
  }
  return {image,legacySystem,save(memory,history){
    current();
    if((vga&&history.length!==8192)||history.length>65536||!memory.byteLength||4+c.length+d.length+history.length+memory.byteLength>limit)
      throw Error('Invalid DOS session lengths');
    const lengths=Buffer.alloc(4);
    lengths.writeUInt32LE(history.length);
    const body=deflateRawSync(Buffer.concat([lengths,c,d,history,new Uint8Array(memory)]),{level:1});
    if(body.length+32>limit)throw Error('DOS session too large');
    mkdirSync(dirname(path),{recursive:true,mode:0o700});
    const temp=path+'.'+randomUUID()+'.tmp';
    try {
      writeFileSync(temp,Buffer.concat([digest(binding,body),body]),{mode:0o600,flag:'wx',flush:true});
      if(stat(path))throw Error('Pending DOS session already exists');
      linkSync(temp,path);
    } finally { if(stat(temp))unlinkSync(temp); }
  }};
}

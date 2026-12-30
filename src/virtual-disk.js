// Optional, per-account C:. The host owns the lease until worker exit. The
// worker can only replace a single delta, never export a path from the FAT.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { makeDisk, readDisk } from './disk.js';
import { snapshot } from './storage.js';

const magic=Buffer.from('TD8\x01'), header=68, sector=512, record=514;
const MiB=1024**2;
export const defaultQuotaBytes=8*MiB;
function hash(...items) {
  const h=createHash('sha256');
  for (const item of items) h.update(item);
  return h.digest();
}
function check(ok,reason) {
  if (!ok) throw Error('Virtual disk: '+reason);
}
function stat(file) {
  return lstatSync(file,{throwIfNoEntry:false});
}
function read(file,max) {
  const info=stat(file);
  if (!info) return null;
  check(info.isFile() && info.nlink===1 && info.size<=max,'unsafe or oversized file');
  return readFileSync(file);
}
function disjoint(a,b) {
  const outside=p=>isAbsolute(p) || p==='..' || p.startsWith('..'+sep);
  check(outside(relative(a,b)) && outside(relative(b,a)),'overlapping directories');
}

// Provision only under a trusted local directory. Reject links even in
// existing intermediate components, and check overlap before making folders.
function store(directory,root,resourceDir) {
  const target=resolve(root), paths=[directory,...(resourceDir?[resourceDir]:[])];
  for (const path of paths) {
    check(lstatSync(path).isDirectory(),'expected a real directory');
    disjoint(realpathSync(path),target);
    disjoint(resolve(path),target);
  }
  let current=parse(target).root;
  check(current!==target,'dedicated storage directory required');
  for (const part of target.slice(current.length).split(sep)) {
    current=join(current,part);
    if (!stat(current)) {
      try { mkdirSync(current,{mode:0o700}); }
      catch (e) { if (e.code!=='EEXIST') throw e; }
    }
    check(lstatSync(current).isDirectory(),'unsafe storage directory');
  }
  const canonical=realpathSync(target);
  for (const path of paths) disjoint(realpathSync(path),canonical);
  return canonical;
}
function scope(directory,options,resourceDir) {
  const {mode,owner,door,generation='',root,quotaBytes=defaultQuotaBytes}=options??{};
  check(mode==='private' && Number.isSafeInteger(owner) && owner>0 &&
    typeof door==='string' && /^[A-Za-z0-9_-]{1,64}$/.test(door) &&
    typeof generation==='string' && generation.length<=256 &&
    typeof root==='string' && isAbsolute(root) &&
    Number.isSafeInteger(quotaBytes) && quotaBytes>0 && quotaBytes<=32*MiB,'invalid scope or quota');
  const key=hash(JSON.stringify(['TAF-DOS C v1',door,owner,generation])).toString('hex');
  const base=join(store(directory,root,resourceDir),key);
  return {key,quotaBytes,save:base+'.td8',lease:base+'.lock',part:base+'.part'};
}

// Derive the checkpoint namespace from the same identity as the disk. Do
// not include the ephemeral lease token, which changes on each connection.
export function privateCheckpoint(directory,options,checkpoint) {
  const {root,owner}=checkpoint??{};
  check(typeof owner==='string' && owner.length>0 && owner.length<=512 &&
    typeof root==='string' && isAbsolute(root) &&
    typeof options?.root==='string' && isAbsolute(options.root),'invalid checkpoint scope');
  disjoint(resolve(options.root),resolve(root));
  const {save,quotaBytes}=scope(directory,options);
  const sessions=store(directory,root);
  disjoint(sessions,resolve(options.root));
  return {save,sessions,quotaBytes,revision(){
    const bytes=read(save,quotaBytes);
    return bytes ? hash(bytes).toString('hex') : null;
  }};
}

export function leaseDisk(directory,options,{shared,nodeFiles,maintenance,checkpoint,resourceDir}={}) {
  check(!shared && !nodeFiles && !maintenance,'requires an isolated guest');
  if (checkpoint) {
    check(options?.mode==='private' && !resourceDir,'suspend requires an isolated private drive');
    privateCheckpoint(directory,options,checkpoint);
  }
  if (options?.mode==='scratch') {
    check(Object.keys(options).length===1,'invalid scratch profile');
    return {profile:{mode:'scratch'},release(){}};
  }
  const {lease}=scope(directory,options,resourceDir);
  const token=process.pid+' '+randomUUID();
  try { writeFileSync(lease,token,{flag:'wx',mode:0o600}); }
  catch (e) {
    if (e.code==='EEXIST') throw Error('Virtual disk locked');
    throw e;
  }
  let held=true;
  const {mode,root,owner,generation,door,quotaBytes}=options;
  return {profile:{mode,root,owner,generation,door,quotaBytes,token},release(){
    if (!held) return;
    held=false;
    try {
      if (read(lease,128)?.toString()===token) unlinkSync(lease);
    } catch (e) { console.error('Virtual disk lease cleanup:',e.message); }
  }};
}

function seed(directory) {
  // Directory enumeration order can vary across filesystems. Keep allocation
  // deterministic so a sector number always identifies the same seed bytes.
  const entries=[...snapshot(directory)].sort(([a],[b])=>a<b?-1:a>b?1:0);
  return makeDisk(entries.map(([,entry])=>entry));
}
function restore(profile,disk,binding) {
  const bytes=read(profile.save,profile.quotaBytes);
  if (!bytes) return null;
  check(bytes.length>=header && (bytes.length-header)%record===0 &&
    bytes.subarray(0,4).equals(magic),'invalid save format');
  check(bytes.subarray(4,36).equals(binding),'seed or account changed');
  const body=bytes.subarray(header), checksum=hash(binding,body);
  check(checksum.equals(bytes.subarray(36,header)),'damaged save');
  let previous=-1;
  for (let i=0;i<body.length;i+=record) {
    const at=body.readUInt16LE(i)*sector;
    check(at>previous && at+sector<=disk.length,'invalid sector');
    body.copy(disk,at,i+2,i+record);
    previous=at;
  }
  readDisk(disk);
  return hash(bytes);
}

function delta(original,disk,binding,quotaBytes) {
  const changed=[];
  for (let i=0;i<disk.length;i+=sector) {
    if (disk.subarray(i,i+sector).equals(original.subarray(i,i+sector))) continue;
    check(header+(changed.length+1)*record<=quotaBytes,'save quota exceeded');
    changed.push(i);
  }
  const bytes=Buffer.alloc(header+record*changed.length);
  magic.copy(bytes);
  binding.copy(bytes,4);
  let pos=header;
  for (const at of changed) {
    bytes.writeUInt16LE(at/sector,pos);
    disk.copy(bytes,pos+2,at,at+sector);
    pos+=record;
  }
  hash(binding,bytes.subarray(header)).copy(bytes,36);
  return bytes;
}

export function openVirtualDisk(directory,options) {
  if (options?.mode==='scratch') return {disk:seed(directory),commit(){}};
  const profile=scope(directory,options);
  const {lease,part,save,key,quotaBytes}=profile;
  const held=()=>check(typeof options.token==='string' && read(lease,128)?.toString()===options.token,'lease lost');
  held();
  check(!stat(part),'interrupted save requires offline recovery');
  const disk=seed(directory), binding=hash(key,disk);
  const prior=restore(profile,disk,binding);
  return {disk,commit(){
    held();
    readDisk(disk);
    const original=seed(directory);
    check(hash(key,original).equals(binding),'seed changed during session');
    const bytes=delta(original,disk,binding,quotaBytes);
    const now=read(save,quotaBytes);
    check(now ? prior?.equals(hash(now)) : !prior,'save changed during session');
    if (now ? bytes.equals(now) : bytes.length===header) return;
    check(bytes.length<=quotaBytes,'save quota exceeded');
    writeFileSync(part,bytes,{flag:'wx',mode:0o600,flush:true});
    try {
      held();
      renameSync(part,save);
    } catch (error) {
      unlinkSync(part);
      throw error;
    }
  }};
}

// Explicit offline action after draining the door. Never promote a .part.
// Refuse to remove another live host's lease, including recycled PIDs.
export function recoverVirtualDisk(directory,options) {
  const profile=scope(directory,options);
  const {lease,part,key}=profile;
  const owner=read(lease,128);
  if (owner) {
    const id=/^([1-9][0-9]{0,9}) [a-f0-9-]{36}$/.exec(owner.toString());
    check(id && Number(id[1])<=2147483647,'invalid lease');
    try {
      process.kill(Number(id[1]),0);
      throw Error('Virtual disk locked by a live host');
    } catch (e) {
      if (e.code!=='ESRCH') throw e;
    }
  }
  const disk=seed(directory);
  const saved=!!restore(profile,disk,hash(key,disk));
  const staged=stat(part);
  if (staged) check(staged.isFile() && staged.nlink===1,'unsafe staging file');
  const now=read(lease,128);
  check(now ? owner?.equals(now) : !owner,'lease changed during recovery');
  if (staged) unlinkSync(part);
  if (owner) unlinkSync(lease);
  return {saved,discarded:!!staged,released:!!owner};
}

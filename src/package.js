import {validateEnhancement} from './enhancement.js';
// D13 data-only package. The SHA-256 trailer catches corruption. A trusted
// digest of the complete archive must come from outside the package.
import {createHash} from 'node:crypto';
import {constants,closeSync,fstatSync,lstatSync,openSync,readSync} from 'node:fs';
import {join,parse,resolve,sep} from 'node:path';
import {checkDiskLayout,shortName} from './disk.js';
import {createDosApi} from './sdk.js';

const magic=Buffer.from('TAFDOS\x1a\x01'), prefix=magic.length+4, trailer=32;
const maxIndex=1024**2, maxPayload=32*1024**2, maxFiles=4096;
export const maxPackageBytes=prefix+maxIndex+maxPayload+trailer;

function check(ok,reason) {
  if (!ok) throw Error('TAF-DOS package: '+reason);
}
const hash=bytes=>createHash('sha256').update(bytes).digest();
const digest=bytes=>hash(bytes).toString('hex');

function dosPath(value) {
  check(typeof value==='string' && value.length<=127 && /^[a-zA-Z0-9_./-]+$/.test(value),'invalid DOS path');
  return value.split('/').map(shortName).join('/');
}

function label(value,limit) {
  check(typeof value==='string' && value.length<=limit && /^[ -~]+$/.test(value) &&
    value===value.trim(),'invalid display text');
  return value;
}

const keys=['schema','id','version','title','description','author','entry','display','storage','grants','xms','fossil','enhancement'];
export function validateManifest(value) {
  check(value && Object.getPrototypeOf(value)===Object.prototype &&
    Object.keys(value).every(key=>keys.includes(key)) && keys.slice(0,9).every(key=>Object.hasOwn(value,key)),
    'unexpected manifest fields');
  const {schema,id,version,title,description,author,entry,display,storage,grants=[],xms=false,fossil=false}=value;
  check(schema===1,'unknown schema');
  check(typeof id==='string' && id.length<=48 && id.includes('.') &&
    id.split('.').every(part=>/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(part)) &&
    !/^(?:aux|con|nul|prn|com[0-9]|lpt[0-9])\./.test(id),'invalid app id');
  check(typeof version==='string' && version.length<=17 && version.split('.').length===3 &&
    version.split('.').every(n=>/^(0|[1-9][0-9]{0,4})$/.test(n) && Number(n)<=65535),'invalid version');
  const executable=dosPath(entry);
  check(executable.length<=60 && /\.(BAT|COM|EXE)$/.test(executable),'invalid entry point');
  check(['serial','vga'].includes(display) && ['private','scratch'].includes(storage) &&
    typeof xms==='boolean' && typeof fossil==='boolean','invalid launch profile');
  // Reuse D12's grant vocabulary. This performs validation only. No binding
  // is attached to the package or opened for any guest.
  check(Array.isArray(grants) && grants.length<=32,'invalid grants');
  const requested=[...grants];
  createDosApi({grants:requested});
  const extra={};
  if (Object.hasOwn(value,"enhancement")) {
    check(display==="vga","enhancement requires VGA");
    extra.enhancement=validateEnhancement(value.enhancement);
  }
  return {schema,id,version,title:label(title,48),description:label(description,240),author:label(author,64),
    entry:executable,display,storage,grants:requested.sort(),xms,fossil,...extra};
}

// Read only explicitly named files in a trusted, quiescent staging tree.
// Refuse links both on the way down and after opening the file. A growing
// file cannot make us read beyond the remaining package allowance.
function sourceFile(root,relative,remaining) {
  let file=root;
  const parts=relative.split('/');
  for (const part of parts.slice(0,-1)) {
    file=join(file,part);
    check(lstatSync(file).isDirectory(),'unsafe source directory');
  }
  file=join(file,parts.at(-1));
  const before=lstatSync(file);
  check(before.isFile() && before.nlink===1 && before.size<=remaining,'unsafe or oversized source file');
  const fd=openSync(file,constants.O_RDONLY | (constants.O_NOFOLLOW??0) | (constants.O_NONBLOCK??0));
  function sameFile() {
    const now=fstatSync(fd);
    check(now.isFile() && now.nlink===1 && now.ino===before.ino && now.dev===before.dev &&
      now.size===before.size && now.mtimeMs===before.mtimeMs,'source changed');
  }
  try {
    sameFile();
    const data=Buffer.alloc(before.size);
    for (let i=0;i<data.length;) {
      const n=readSync(fd,data,i,data.length-i,i);
      check(n>0,'source shortened');
      i+=n;
    }
    sameFile();
    return data;
  } finally {closeSync(fd);}
}

function indexOf(manifest,entries) {
  let previous='';
  const files=entries.map(({path,data})=>{
    check(path>previous,'duplicate or unsorted file');
    previous=path;
    return {path,size:data.length,sha256:digest(data)};
  });
  check(files.some(f=>f.path===manifest.entry && f.size>0),'missing or empty entry point');
  return {manifest,files};
}
function encode(index) {
  const header=Buffer.from(JSON.stringify(index));
  check(header.length<=maxIndex,'index too large');
  return header;
}

export function packDosPackage({directory,manifest,files}) {
  manifest=validateManifest(manifest);
  check(Array.isArray(files) && files.length>0 && files.length<=maxFiles,'invalid file count');
  check(typeof directory==='string' && directory.trim(),'missing source directory');
  const root=resolve(directory);
  let current=parse(root).root;
  check(current!==root,'expected a dedicated source directory');
  for (const part of root.slice(current.length).split(sep)) {
    current=join(current,part);
    check(lstatSync(current).isDirectory(),'expected a real source directory');
  }
  let remaining=maxPayload;
  const entries=Array.from(files,file=>{
    const path=dosPath(file);
    const data=sourceFile(root,file,remaining);
    remaining-=data.length;
    return {path,data};
  });
  entries.sort((a,b)=>a.path<b.path ? -1 : a.path>b.path ? 1 : 0);
  return assemble(manifest,entries,maxPayload-remaining);
}

// Rebuild only the manifest. No extraction or caller-supplied payload paths.
export function profilePackage(input,enhancement,version) {
  const {manifest,entries,size}=unpackDosPackage(input);
  const next=validateManifest({...manifest,version,enhancement});
  const old=manifest.version.split('.').map(Number);
  const delta=version.split('.').map((n,i)=>Number(n)-old[i]).find(n=>n!==0);
  check(delta>0,'choose a newer version');
  return assemble(next,entries,size);
}

function assemble(manifest,entries,size) {
  const header=encode(indexOf(manifest,entries));
  // Validate the actual guest geometry including implicit directories,
  // duplicate FAT names, the root table, cluster rounding and disk capacity.
  checkDiskLayout(entries);
  const bytes=Buffer.alloc(prefix+header.length+size+trailer);
  magic.copy(bytes);
  bytes.writeUInt32LE(header.length,magic.length);
  let offset=prefix+header.copy(bytes,prefix);
  for (const {data} of entries) offset+=data.copy(bytes,offset);
  hash(bytes.subarray(0,offset)).copy(bytes,offset);
  return bytes;
}

export function unpackDosPackage(input) {
  check(input instanceof Uint8Array && input.length>=prefix+trailer && input.length<=maxPackageBytes,
    'invalid package size');
  // Use a single private copy, including when given a shared backing buffer.
  const bytes=Buffer.from(input);
  check(bytes.subarray(0,magic.length).equals(magic),'unknown format');
  const start=prefix+bytes.readUInt32LE(magic.length), end=bytes.length-trailer;
  check(start<=prefix+maxIndex && start<=end && end-start<=maxPayload,'invalid index or payload size');
  check(hash(bytes.subarray(0,end)).equals(bytes.subarray(end)),'integrity check failed');
  const header=bytes.subarray(prefix,start);
  let index;
  try { index=JSON.parse(header.toString('utf8')); } catch { throw Error('TAF-DOS package: invalid JSON'); }
  const manifest=validateManifest(index?.manifest);
  check(Array.isArray(index.files) && index.files.length>0 && index.files.length<=maxFiles,'invalid file count');
  let offset=start;
  const entries=index.files.map(item=>{
    const path=dosPath(item?.path), size=item.size;
    check(Number.isSafeInteger(size) && size>=0 && size<=end-offset,'invalid file length');
    const data=bytes.subarray(offset,offset+size);
    offset+=size;
    return {path,data};
  });
  check(offset===end,'unclaimed payload');
  const canonical=indexOf(manifest,entries);
  // Byte equality also rejects duplicate keys, ambiguous number encodings,
  // noncanonical names, unexpected attributes and per-file digest mismatches.
  check(encode(canonical).equals(header),'invalid index or file digest');
  checkDiskLayout(entries);
  return {...canonical,sha256:digest(bytes),size:end-start,entries};
}

export function inspectDosPackage(bytes) {
  const {entries,...review}=unpackDosPackage(bytes);
  return review;
}

// Opt-in local repack. The original program and its data remain byte-identical.
// JOYBIOS.COM is built from guest/joybios.S. CuteMouse is supplied locally.
export function devicePackage(input,{mouse,joystick=false}={}) {
  const {manifest,entries}=unpackDosPackage(input);
  check(manifest.storage==='scratch' && manifest.display==='vga' && !manifest.grants.length &&
    /^[A-Z0-9_-]{1,8}\.(COM|EXE)$/.test(manifest.entry),'expected a root VGA program without grants');
  check(typeof joystick==='boolean' && (joystick || mouse),'select a device');
  const commands=['@echo off'];
  if(mouse) {
    const data=Buffer.from(mouse);
    check(digest(data)==='822cf550c9e19a22785722d2306aa08ede10ff20bfe931d5a81a15f77c5f363e','expected FreeDOS 1.4 CTMOUSE.EXE');
    entries.push({path:'CTMOUSE.EXE',data});
    commands.push('CTMOUSE.EXE /P');
  }
  if(joystick) {
    entries.push({path:'JOYBIOS.COM',data:Buffer.from('uBU1zSGJHj8BjAZBAbodAbgVJc0huhcAuAAxzSGA/IR1HIP6AXcXVYnlg2YG/l2F0nUQUroBAuwk8Fow5M/qAAAAAFZXMfYx/7oBArkAAu7sqAN0ENDog9YA0OiD1wDi7zH2Mf+J8In7Mckx0l9ezw==','base64')});
    commands.push('JOYBIOS.COM','echo Connect a joystick and press Enter','pause');
  }
  commands.push(manifest.entry,'');
  entries.push({path:'DEVICES.BAT',data:Buffer.from(commands.join('\r\n'))});
  entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const size=entries.reduce((n,e)=>n+e.data.length,0);
  check(entries.length<=maxFiles && size<=maxPayload,'device package too large');
  return assemble(validateManifest({...manifest,entry:'DEVICES.BAT'}),entries,size);
}

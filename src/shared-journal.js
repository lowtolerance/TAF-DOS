// A single, synchronously persisted redo record covers an in-place DOS write.
// Use the same sibling gate as private disk publication. A private transaction
// is a directory, never accepted as a record. Only the operator may replay.
import { createHash } from 'node:crypto';
import {
  closeSync, fstatSync, fsyncSync, ftruncateSync, lstatSync, openSync,
  readFileSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { shortName } from './disk.js';
import { snapshot, transactionPath } from './storage.js';

export const syncDir = path => {
  // Win32 Node has no supported directory fsync. Flush file data there.
  if (process.platform === 'win32') return;
  const fd=openSync(path,'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
};

export function syncFile(path) {
  const fd=openSync(path,process.platform==='win32'?'r+':'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
  syncDir(dirname(path));
}

function identity(stat) {
  if (!stat.isFile() || stat.nlink!==1n) throw Error('Expected one ordinary file');
  return String(stat.dev)+':'+String(stat.ino);
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function encode(record) {
  const body=JSON.stringify(record);
  return digest(body)+'\n'+body;
}

function update(fd,offset,data) {
  if (!data.length) ftruncateSync(fd,offset);
  for (let i=0;i<data.length;) {
    const written=writeSync(fd,data,i,data.length-i,offset+i);
    if (!written) throw Error('Short DOS write');
    i+=written;
  }
  fsyncSync(fd);
}

function clear(pending) {
  unlinkSync(pending);
  syncDir(dirname(pending));
}

export function journalWrite(root,file,offset,data) {
  const path=join(root,file.path), pending=transactionPath(root);
  const target=identity(lstatSync(path,{bigint:true}));
  const fd=openSync(path,'r+');
  try {
    const st=fstatSync(fd,{bigint:true});
    if (identity(st)!==target || st.size!==BigInt(file.data.length))
      throw Error('External change to shared file');
    const record={version:1,path:file.path,target,offset,size:file.data.length,
      data:Buffer.from(data).toString('base64')};
    writeFileSync(pending,encode(record),{mode:0o600,flag:'wx',flush:true});
    syncDir(dirname(pending));
    update(fd,offset,data);
    clear(pending);
  } finally { closeSync(fd); }
}

// Offline recovery never chooses between private directory backups and never
// creates a missing target. Replay only a complete intent on the same file.
export function recoverWorld(root) {
  const pending=transactionPath(root);
  const stat=lstatSync(pending,{bigint:true});
  identity(stat);
  if (stat.size>100000n) throw Error('Invalid DOS write journal size');
  const raw=readFileSync(pending,'utf8');
  if (digest(raw.slice(65))!==raw.slice(0,64) || raw[64]!=='\n')
    throw Error('Incomplete DOS write journal');
  const {version,path,target,offset,size,data}=JSON.parse(raw.slice(65));
  const bytes=Buffer.from(data,'base64');
  if (version!==1 || !Number.isInteger(offset) || offset<0 || bytes.length>65535 ||
      bytes.toString('base64')!==data || offset+bytes.length>32*1024**2 ||
      !Number.isInteger(size) || size<0 || size>32*1024**2 ||
      !path || path.length>127) throw Error('Invalid DOS write journal');
  const key=path.split('/').map(shortName).join('/');
  const file=snapshot(root).get(key);
  const finalSize=bytes.length ? Math.max(size,offset+bytes.length) : offset;
  if (!file?.data || file.path!==path || file.data.length<Math.min(size,finalSize) ||
      file.data.length>Math.max(size,finalSize)) throw Error('Journal target changed');
  const fd=openSync(join(root,path),'r+');
  try {
    if (identity(fstatSync(fd,{bigint:true}))!==target) throw Error('Journal target replaced');
    update(fd,offset,bytes);
    clear(pending);
  } finally { closeSync(fd); }
  return {path,offset,length:bytes.length};
}

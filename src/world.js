// Exactly one broker owns all handles and serializes all mutations for a game.
import { snapshot, transactionPath } from './storage.js';
import { shortName, makeDisk } from './disk.js';
import { journalWrite, syncDir, syncFile } from './shared-journal.js';
import { join, posix, dirname } from 'node:path';
import { writeFileSync, renameSync, unlinkSync, mkdtempSync, rmSync, utimesSync,
  mkdirSync, rmdirSync, existsSync } from 'node:fs';

const fail = code => { throw Object.assign(Error('DOS error '+code),{dos:code}); };
const overlap = (a,b) => a.start < b.end && b.start < a.end;
const deny = [0,3,2,1,0];
const valid = key => {
  if (!key || key.length>127) fail(3);
  for (const part of key.split('/')) if (shortName(part)!==part) fail(3);
};
const clusters = bytes => Math.ceil(bytes/2048);
// Match disk.js FAT16 geometry. Reject growth that would prevent a subsequent boot.
const capacity = Math.floor((65*16*63 - (63+1+2*64+32))/4);
export function world(root) {
  const pending=transactionPath(root);
  if (existsSync(pending)) throw Error('Interrupted TAF-DOS save. Inspect the transaction or journal before launch.');
  const files = snapshot(root);
  makeDisk(files.values());
  const handles = new Set(), children = new Map();
  let used=0, fault=false;
  for (const [key,file] of files) {
    const parent=posix.dirname(key);
    children.set(parent,(children.get(parent)||0)+1);
    if (file.data) used+=clusters(file.data.length);
  }
  for (const [key,file] of files)
    if (!file.data) used+=clusters(((children.get(key)||0)+2)*32);
  function count(key,delta,apply=false) {
    const parent=posix.dirname(key), old=children.get(parent)||0, next=old+delta;
    if (parent==='.' && next>512) fail(39);
    const change=parent==='.'?0:clusters((next+2)*32)-clusters((old+2)*32);
    if (used+change>capacity) fail(39);
    if (apply) { children.set(parent,next); used+=change; }
    return change;
  }
  function pathFor(key) {
    const dir=posix.dirname(key);
    const parent=dir==='.' ? '' : files.get(dir)?.path;
    if (parent===undefined || (dir!=='.' && files.get(dir).data!==null)) fail(3);
    return posix.join(parent,posix.basename(key));
  }
  function createEmpty(file) {
    const tmp=mkdtempSync(join(root,'..','.taf-write-'));
    const path=join(root,file.path);
    try {
      writeFileSync(join(tmp,'data'),Buffer.alloc(0),{mode:file.mode ?? 0o600,flush:true});
      renameSync(join(tmp,'data'),path);
      syncDir(dirname(path));
    } finally { rmSync(tmp,{recursive:true,force:true}); }
    used-=clusters(file.data.length);
    file.data=Buffer.alloc(0);
    file.mtime=new Date();
  }
  function request(owner,{op,key,id,psp,mode=2,create=0,action,start,length,data,origin,time,newId,child,offset,name,readAhead}) {
    const mine=h=>h.owner===owner && (psp===undefined || h.psp===psp);
    if (op==='release') {
      for (const h of handles) if (mine(h)) handles.delete(h);
      return {};
    }
    if (fault) fail(5);
    if (op==='list') {
      if (key!=='.' && files.get(key)?.data!==null) fail(3);
      // FindFirst with a literal basename needs no directory-wide IPC copy.
      if (name!==undefined && /^[A-Z0-9_.-]{1,12}$/.test(name)) {
        const f=files.get(key==='.'?name:key+'/'+name);
        return f?[{name,dir:f.data===null,size:f.data?.length||0,time:f.mtime}]:[];
      }
      return [...files].filter(([k])=>posix.dirname(k)===key).map(([k,f])=>({
        name:posix.basename(k),dir:f.data===null,size:f.data?.length||0,time:f.mtime,
      }));
    }
    if (key!==undefined) {
      valid(key);
      let file=files.get(key);
      const peers=[...handles].filter(h=>h.description.file===file);
      if (op==='stat') {
        if (!file) fail(2);
        return {attr:file.data===null?16:32};
      }
      if (op==='mkdir') {
        if (file) fail(5);
        if (files.size>=8192 || used+count(key,1)+1>capacity) fail(39);
        const path=pathFor(key), target=join(root,path);
        mkdirSync(target,{mode:0o700});
        syncDir(dirname(target));
        files.set(key,{path,data:null,mtime:new Date()});
        count(key,1,true); used++;
        return {};
      }
      if (op==='rmdir') {
        if (file?.data!==null) fail(3);
        if (children.get(key)) fail(5);
        const target=join(root,file.path);
        rmdirSync(target);
        syncDir(dirname(target));
        files.delete(key); children.delete(key);
        count(key,-1,true); used--;
        return {};
      }
      if (op==='remove'||op==='rename') {
        if (!file) fail(2);
        if (file.data===null || peers.length) fail(5);
        const path=join(root,file.path);
        if (op==='rename') {
          valid(data);
          if (files.has(data)) fail(5);
          const dest=pathFor(data);
          const moved=posix.dirname(data)!==posix.dirname(key);
          if (moved) count(data,1);
          renameSync(path,join(root,dest));
          if (moved) {
            syncDir(dirname(join(root,dest)));
            count(data,1,true);
            count(key,-1,true);
          }
          file.path=dest;
          files.set(data,file);
        } else {
          unlinkSync(path);
          used-=clusters(file.data.length);
          count(key,-1,true);
        }
        syncDir(dirname(path));
        files.delete(key);
        return {};
      }
      if (op!=='open') fail(1);
      if ([...handles].some(h=>mine(h)&&h.id===id)) fail(6);
      const access=[1,2,3][mode&7], block=deny[(mode>>4)&7];
      if (!access || block===undefined) fail(12);
      if (action!==undefined) {
        if (![1,2,0x10,0x11,0x12].includes(action)) fail(12);
        if (file && !(action&15)) fail(80);
        if (!file && !(action&16)) fail(2);
        create=file ? ((action&15)===2 ? 1 : 0) : 2;
      }
      if (file && create===2) fail(80);
      if (!file && !create) fail(2);
      if (file?.data===null || files.size>=8192 && !file) fail(5);
      if (peers.some(h=>h.description.block&access || h.description.access&block)) fail(32);
      if (create && peers.some(h=>h.description.locks.length)) fail(33);
      const status=!file?2:create?3:1;
      if (create) {
        if (file && !(access&2)) fail(5);
        if (!file) count(key,1);
        file??={path:pathFor(key),data:Buffer.alloc(0)};
        createEmpty(file);
        files.set(key,file);
        if (status===2) count(key,1,true);
      }
      handles.add({owner,psp,id,description:{file,access,block,pos:0,locks:[],inherit:!(mode&128)}});
      // No other handle may hold a lock or change the file. The redirector
      // drops this one-open view before its next broker operation.
      if (readAhead && !peers.length && (access&1) && !create && file.data.length<=32768)
        return {status,preview:file.data};
      return {status};
    }
    const alias=[...handles].find(h=>mine(h)&&h.id===id);
    if (!alias) fail(6);
    const h=alias.description;
    const {file}=h;
    if (op==='close') { handles.delete(alias); return {}; }
    if (op==='commit') { syncFile(join(root,file.path)); return {}; }
    if (op==='dup') {
      const dest=child??psp;
      if ((child!==undefined && !h.inherit) || !Number.isInteger(newId) || newId<0 || (newId>2 && newId<100) || newId>249) fail(6);
      const previous=[...handles].find(a=>a.owner===owner && a.psp===dest && a.id===newId);
      if (previous) handles.delete(previous);
      handles.add({owner,psp:dest,id:newId,description:h});
      return {};
    }
    if (op==='time') {
      if (time) { utimesSync(join(root,file.path),time,time); file.mtime=time; }
      return {time:file.mtime};
    }
    if (op==='seek') {
      const next=[0,h.pos,file.data.length][origin]+start;
      if (!Number.isInteger(next) || next<0 || next>0xffffffff) fail(1);
      return {pos:h.pos=next};
    }
    if (op==='lock'||op==='unlock') {
      const range={start,end:start+length};
      if (!length) fail(33);
      if (op==='unlock') {
        const i=h.locks.findIndex(r=>r.start===start && r.end===range.end);
        if (i<0) fail(33);
        h.locks.splice(i,1);
      } else {
        for (const {description:peer} of handles)
          if (peer.file===file && peer.locks.some(r=>overlap(range,r))) fail(33);
        if (h.locks.length>=4096) fail(36);
        h.locks.push(range);
      }
      return {};
    }
    const write=op==='write';
    if (!write && op!=='read') fail(1);
    if (!(h.access & (write?2:1))) fail(5);
    if (!Number.isInteger(length)||length<0||length>65535) fail(5);
    if (offset!==undefined) {
      if (!Number.isInteger(offset) || offset<0 || offset>0xffffffff) fail(1);
      h.pos=offset;
    }
    const end=h.pos+length;
    const range=write&&!length ? {start:Math.min(h.pos,file.data.length),end:Math.max(h.pos,file.data.length)}
      : {start:write?Math.min(h.pos,file.data.length):h.pos,end};
    for (const {description:peer} of handles)
      if (peer!==h && peer.file===file && peer.locks.some(r=>overlap(range,r))) fail(33);
    if (write) {
      if (!(data instanceof Uint8Array) || data.length!==length) fail(5);
      if (length===0 && end===file.data.length) return {length};
      const size=length?Math.max(end,file.data.length):end;
      const change=clusters(size)-clusters(file.data.length);
      if (used+change>capacity) fail(39);
      let next=file.data;
      if (next.length!==size) {
        next=Buffer.alloc(size);
        file.data.copy(next);
      }
      journalWrite(root,file,h.pos,data);
      next.set(data,h.pos);
      file.data=next;
      file.mtime=new Date();
      used+=change;
      h.pos=end;
      return {length};
    }
    const bytes=file.data.subarray(h.pos,end);
    h.pos+=bytes.length;
    return {data:bytes,length:bytes.length};
  }
  function guarded(owner,message) {
    try { return request(owner,message); }
    catch (e) {
      // Never let the in-memory view hide a pending write or a failed flush.
      if (existsSync(pending) || ['EIO','ENOSPC','EDQUOT'].includes(e.code)) fault=true;
      throw e;
    }
  }
  // postMessage clones the entire view synchronously before the next request.
  guarded.bootFiles=()=>{
    if (fault) throw Error('DOS world requires inspection');
    return [...files.values()];
  };
  return guarded;
}

import { Worker, MessageChannel } from 'node:worker_threads';
import { resolve, basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { mkdir, mkdtemp, lstat, realpath, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { transactionPath } from './storage.js';

const pool=new Map();
function service(path) {
  const worker=new Worker(new URL('./broker.js',import.meta.url),{workerData:path,execArgv:[],env:{TAF_DOS_PROFILE:process.env.TAF_DOS_PROFILE==='1'?'1':'0'}});
  const clients=new Map();
  worker.on('error',e=>console.error('TAF-DOS broker:',e.message));
  worker.on('message',id=>clients.get(id)?.());
  worker.once('exit',()=>{ for (const done of clients.values()) done(); });
  return {worker,clients,next:0};
}

export function connect(directory) {
  const path=resolve(directory);
  const key=process.platform==='win32'?path.toLowerCase():path;
  if (!pool.has(key)) pool.set(key,service(path));
  const {worker,clients}=pool.get(key);
  if (worker.threadId===-1) throw Error('DOS file service offline');
  const {port1,port2}=new MessageChannel();
  const id=pool.get(key).next++;
  const closed=Promise.withResolvers();
  clients.set(id,closed.resolve);
  worker.postMessage({port:port1,id},[port1]);
  return {channel:{port:port2},async release(){
    // Wait for the broker to drain any final write and release all locks
    // before allowing Nightline to recycle the node or start maintenance.
    port2.close();
    await closed.promise;
    clients.delete(id);
    if (!clients.size) {
      pool.delete(key);
      await worker.terminate();
    }
  }};
}

// connect() emits a structured clone of one serialized broker view. Disk I/O
// takes place off the broker after releasing the temporary client.
export async function backupWorld(directory,target) {
  const source=await realpath(directory);
  const parent=await realpath(dirname(resolve(target)));
  const output=join(parent,basename(resolve(target)));
  const child=relative(source,output);
  if (child==='' || (!isAbsolute(child) && child!=='..' && !child.startsWith('..'+sep)))
    throw Error('Backup must be outside the live world');
  if (relative(output,transactionPath(source))==='') throw Error('Reserved TAF-DOS transaction path');
  async function ensureUnused() {
    try { await lstat(output); }
    catch (e) { if (e.code==='ENOENT') return; throw e; }
    throw Error('Backup destination already exists');
  }
  await ensureUnused();
  const client=connect(directory), {port}=client.channel;
  let entries;
  try {
    entries=await new Promise((accept,reject)=>{
      port.once('message',m=>accept(m.files));
      port.once('close',()=>reject(Error('DOS file service offline')));
    });
  } finally { await client.release(); }
  const staged=await mkdtemp(join(parent,'.taf-backup-'));
  try {
    for (const {path,data,mtime,mode} of entries) {
      const dest=join(staged,path);
      if (data===null) {
        await mkdir(dest,{recursive:true,mode:0o700});
      } else {
        await mkdir(dirname(dest),{recursive:true,mode:0o700});
        await writeFile(dest,data,{flag:'wx',mode:mode??0o600,flush:true});
        await utimes(dest,mtime,mtime);
      }
    }
    await ensureUnused();
    await rename(staged,output);
  } catch (e) {
    await rm(staged,{recursive:true,force:true});
    throw e;
  }
  return {path:output,entries:entries.length};
}

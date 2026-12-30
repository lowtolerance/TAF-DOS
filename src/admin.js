// Offline operations on operator-supplied directories. The embedding board
// must exclude all callers, maintenance and other writers for this whole job.
import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync,
  rmdirSync, utimesSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { asset, systemAssets } from './assets.js';
import { makeDisk, shortName } from './disk.js';
import { snapshot, transactionPath } from './storage.js';
import { recoverWorld, syncDir } from './shared-journal.js';

const stat = path => lstatSync(path, {throwIfNoEntry:false});
const backupName = /^\d{13}-[a-f0-9]{8}$/;
const stamp = () => Date.now() + '-' + randomUUID().slice(0,8);

function directory(root, parts, create=false) {
  let path = resolve(root);
  if (!stat(path)?.isDirectory()) throw Error('Missing or unsafe DOS root');
  for (const part of parts) {
    path = join(path,part);
    if (!stat(path) && create) mkdirSync(path,{mode:0o700});
    if (stat(path) && !stat(path).isDirectory()) throw Error('Unsafe DOS directory');
  }
  return path;
}

// The FAT encoder enforces the same 8.3, reserved-name, geometry and entry
// limits as a real launch. Read from the checked buffers, never copy links.
function readTree(path, profile, checkProgram=true) {
  if (!stat(path)?.isDirectory()) throw Error('Game directory is missing or unsafe');
  const entries = snapshot(path);
  makeDisk(entries.values());
  if (checkProgram) {
    // The desktop itself lives on D:. Only its optional shortcuts need
    // installation checks on the C: seed. An empty menu is valid.
    const programs = profile.desktopPaths ?? [profile.command.trim().split(/\s+/)[0]];
    for (const command of programs) {
      const key = [profile.cwd,command].filter(Boolean).join('/').split(/[\\/]/).map(shortName).join('/');
      if (!entries.get(key)?.data?.length) throw Error('Missing or empty DOS program: '+command);
    }
  }
  const hash = createHash('sha256');
  let bytes = 0;
  for (const key of [...entries.keys()].sort()) {
    const {path,data} = entries.get(key);
    hash.update(JSON.stringify([path,data?.length ?? null]));
    if (data) { hash.update(data); bytes += data.length; }
  }
  return {entries,bytes,sha256:hash.digest('hex')};
}

function copyTree(target,tree) {
  mkdirSync(target,{mode:0o700});
  for (const entry of tree.entries.values()) {
    const path=join(target,entry.path);
    if (!entry.data) mkdirSync(path,{mode:0o700});
    else {
      writeFileSync(path,entry.data,{mode:entry.mode,flag:'wx',flush:true});
      utimesSync(path,entry.mtime,entry.mtime);
    }
  }
  for (const entry of [...tree.entries.values()].reverse()) {
    if (!entry.data) syncDir(join(target,entry.path));
  }
  syncDir(target);
}

function checkSystem(profile) {
  const engine = new URL('v86.wasm',import.meta.resolve('v86'));
  if (!stat(engine)?.isFile()) throw Error('Missing v86.wasm');
  asset('seabios.bin');
  asset('vgabios.bin');
  systemAssets({xms:profile.xms,maintenance:profile.maintenance});
  if (profile.resourceDir) makeDisk(snapshot(profile.resourceDir).values());
}

function perform({root,profile,action,backup,expected}) {
  const {id,dir} = profile;
  // Slots, staging and archives are separate trees. No path, executable
  // or host command comes from the terminal.
  const safe = part => typeof part==='string' && /^[a-zA-Z0-9_-]+$/.test(part);
  const parts = dir.split(/[\\/]/);
  if (!safe(id) || parts.length<2 || parts[0]!=='dos' || !parts.every(safe))
    throw Error('Expected an operator-defined dos/game directory');
  const live = directory(root,parts);
  if (resolve(root,dir)!==live) throw Error('Use native separators in the DOS game path');
  const pending = transactionPath(live);
  const archives = create => directory(root,['.dos-backups',id],create);
  const summary = tree => tree.entries.size+' entries, '+tree.bytes+' bytes';
  const marker = stat(pending);

  function archive(tree,moveFrom) {
    const name = stamp(), parent = archives(true);
    const stage = mkdtempSync(join(parent,'.new-'));
    const manifest = {id,dir,sha256:tree.sha256};
    writeFileSync(join(stage,'manifest.json'),JSON.stringify(manifest),{flag:'wx',mode:0o600,flush:true});
    // A restore retains the original directory itself. Leave it in place
    // in the staging area if any subsequent filesystem operation fails.
    if (moveFrom) renameSync(moveFrom,join(stage,'files'));
    else copyTree(join(stage,'files'),tree);
    syncDir(stage);
    renameSync(stage,join(parent,name));
    syncDir(parent);
    return name;
  }

  if (action==='list') {
    const path = archives(false);
    return stat(path) ? readdirSync(path,{withFileTypes:true})
      .filter(entry=>entry.isDirectory() && backupName.test(entry.name))
      .map(entry=>entry.name).sort().reverse() : [];
  }
  if (action==='diagnose') {
    const lines = [];
    for (const [label,fn] of [
      ['DOS files',()=>summary(readTree(live,profile))],
      ['TAF-DOS',()=>{ checkSystem(profile); return 'Firmware, system disk and engine present'; }],
      ['Save',()=>{ if (marker) throw Error('Pending transaction. Recover before launch.'); return 'No interrupted transaction'; }],
    ]) {
      try { lines.push([label,fn()]); }
      catch (e) { lines.push([label,'Check: '+e.message]); }
    }
    return lines;
  }
  if (action==='recover') {
    if (!marker) throw Error('No interrupted transaction');
    if (marker.isFile() && profile.sharedWorld) {
      // The journal checks its digest, recorded inode and length before replay.
      const name = archive(readTree(live,profile,false));
      recoverWorld(live);
      return 'Write replayed. Prior files saved as '+name;
    }
    if (!marker.isDirectory() || readdirSync(pending).some(name=>!['next','old'].includes(name)))
      throw Error('Unrecognized transaction. Inspect offline.');
    const old = join(pending,'old');
    // A crash between renames has only one committed candidate, "old".
    // Never promote the uncommitted staging copy.
    const missing = !stat(live);
    readTree(missing ? old : live,profile);
    if (missing) renameSync(old,live);
    const saved = '.recovered-'+stamp();
    renameSync(pending,join(archives(true),saved));
    syncDir(dirname(live));
    return (missing?'Original restored':'Live game kept')+'. Transaction retained as '+saved;
  }
  if (marker) throw Error('Recover the pending transaction first');
  if (action==='backup') return archive(readTree(live,profile,false));
  if (action==='install' || action==='preview') {
    if (stat(live)) throw Error('Already installed. The wizard never overwrites a folder.');
    const source = directory(root,['install',id]);
    const tree = readTree(source,profile);
    if (action==='preview') return {summary:summary(tree),sha256:tree.sha256};
    if (tree.sha256!==expected) throw Error('Package changed. Check it again before installing.');
    directory(root,parts.slice(0,-1),true);
    const stage = mkdtempSync(join(dirname(live),'.install-'));
    try {
      copyTree(join(stage,'next'),tree);
      if (stat(live)) throw Error('Destination changed');
      renameSync(join(stage,'next'),live);
      syncDir(dirname(live));
    } finally { rmSync(stage,{recursive:true,force:true}); }
    return 'Installed '+id+'. Source retained.';
  }
  if (action!=='restore' || typeof backup!=='string' || !backupName.test(backup))
    throw Error('Invalid DOS operation or backup');
  const source = directory(archives(false),[backup]);
  const metadata = join(source,'manifest.json'), file = stat(metadata);
  if (!file?.isFile() || file.nlink!==1 || file.size>4096) throw Error('Invalid backup manifest');
  const manifest = JSON.parse(readFileSync(metadata,'utf8'));
  const tree = readTree(join(source,'files'),profile);
  if (manifest.id!==id || manifest.dir!==dir || manifest.sha256!==tree.sha256)
    throw Error('Backup does not match its manifest');
  const prior = stat(live) ? readTree(live,profile,false) : null;
  directory(root,parts.slice(0,-1),true);
  mkdirSync(pending,{mode:0o700});
  const old = join(pending,'old'), next = join(pending,'next');
  try {
    copyTree(next,tree);
    if (prior) renameSync(live,old);
    try { renameSync(next,live); }
    catch (e) { if (prior) renameSync(old,live); throw e; }
  } catch (e) {
    if (!stat(old)) rmSync(pending,{recursive:true,force:true});
    throw e;
  }
  syncDir(dirname(live));
  const saved = prior && archive(prior,old);
  rmdirSync(pending);
  syncDir(dirname(live));
  return saved ? 'Restored. Previous game saved as '+saved : 'Restored '+backup;
}

// Avoid blocking unrelated callers on disk reads, hashing and FAT encoding.
// Do not let the board release a reservation until the worker has exited.
export function offlineJob(job) {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(new URL(import.meta.url),{workerData:{job},execArgv:[],env:{}});
    let result, error;
    worker.once('message',message=>{result=message;});
    worker.once('error',e=>{error=e;});
    worker.once('exit',code=>{
      if (code || !result) reject(error ?? Error('DOS operation interrupted'));
      else if (result.error) reject(Error(result.error));
      else resolve(result.value);
    });
  });
}

if (parentPort && workerData?.job) {
  try { parentPort.postMessage({value:perform(workerData.job)}); }
  catch (e) { parentPort.postMessage({error:e.message}); }
}

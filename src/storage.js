// The trusted operator chooses a dedicated game directory.
// Guest paths are validated by the FAT codec before they can reach this module.
import {
  lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync,
  utimesSync, writeFileSync, chmodSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { makeDisk, readDisk } from './disk.js';

export function snapshot(root) {
  const entries = new Map();
  let bytes = 0;
  function visit(relative) {
    const file = join(root, relative), stat = lstatSync(file);
    if (stat.isSymbolicLink() || !(stat.isDirectory() || stat.isFile()) ||
        (stat.isFile() && stat.nlink !== 1)) throw Error('Only ordinary DOS files are supported');
    if (relative) {
      bytes += stat.isFile() ? stat.size : 0;
      if (entries.size >= 8192 || bytes > 32 * 1024 ** 2 || relative.length > 127)
        throw Error('Game exceeds TAF-DOS disk limits');
      const key = relative.toUpperCase();
      if (entries.has(key)) throw Error('Duplicate DOS path');
      entries.set(key, {path:relative, mode:stat.mode & 0o777, mtime:stat.mtime,
        data:stat.isFile() ? readFileSync(file) : null});
    }
    if (stat.isDirectory()) for (const name of readdirSync(file)) visit(relative ? relative + '/' + name : name);
  }
  visit('');
  return entries;
}

function sameData(a,b) {
  return a === null ? b === null : b !== null && a.equals(b);
}

export function openGame(root, nodeFiles) {
  const allowed = nodeFiles && new Set(nodeFiles.map(name => name.toUpperCase()));
  const original = snapshot(root);
  const disk = makeDisk(original.values());
  const pending = transactionPath(root);
  function commit() {
    let result = readDisk(disk);
    const unchanged = entry => {
      const source = original.get(entry.path);
      return source && sameData(source.data,entry.data) &&
        (entry.data === null || Math.abs(source.mtime - entry.mtime) < 2000);
    };
    if (result.length === original.size && result.every(unchanged)) return;

    // Publish by swapping sibling directories. Never overlay a partial export
    // or delete another run's backup, even after an interrupted rename.
    const next = join(pending,'next'), old = join(pending,'old');
    // Only worker threads wait here. Never break a stale transaction.
    for (let attempt=0;;attempt++) {
      try { mkdirSync(pending,{mode:0o700}); break; }
      catch (error) {
        if (!allowed || error.code !== 'EEXIST' || attempt >= 200) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25);
      }
    }
    let saved = false;
    try {
      let baseline = original;
      if (allowed) {
        baseline = snapshot(root);
        const merged = new Map([...baseline].map(([path,file]) => [path,{...file,path}]));
        const changes = new Map(result.map(file => [file.path,file]));
        for (const path of new Set([...original.keys(),...changes.keys()])) {
          const file = changes.get(path);
          if (file && unchanged(file)) continue;
          if (!allowed.has(path) || file?.data === null || original.get(path)?.data === null)
            throw Error('Unlocked DOS write: ' + path);
          const prior = original.get(path), current = baseline.get(path);
          if (prior ? !current || !sameData(prior.data,current.data) : current)
            throw Error('Node file changed outside TAF-DOS');
          if (file) merged.set(path,file);
          else merged.delete(path);
        }
        result = [...merged.values()];
        makeDisk(result); // The combined changes must still fit.
      }
      mkdirSync(next,{mode:lstatSync(root).mode & 0o777});
      const paths = new Map([['.',next]]);
      for (const entry of result) {
        const source = baseline.get(entry.path);
        const file = join(paths.get(dirname(entry.path)), basename(source?.path ?? entry.path));
        if (entry.data === null) {
          mkdirSync(file,{mode:source?.mode ?? 0o700});
          paths.set(entry.path,file);
        } else {
          writeFileSync(file,entry.data,{flag:'wx',mode:0o600});
          const time = source && sameData(source.data,entry.data) && Math.abs(source.mtime-entry.mtime)<2000 ? source.mtime : entry.mtime;
          utimesSync(file,time,time);
          if (source?.data) chmodSync(file,source.mode);
        }
      }
      const current = snapshot(root);
      if (current.size !== baseline.size || [...baseline].some(([key,file]) => {
        const now = current.get(key);
        return !now || now.path !== file.path || +now.mtime !== +file.mtime ||
          now.mode !== file.mode || !sameData(now.data,file.data);
      })) throw Error('Game changed outside TAF-DOS; refused to overwrite');
      renameSync(root,old);
      saved = true;
      try { renameSync(next,root); }
      catch (error) { renameSync(old,root); saved = false; throw error; }
      saved = false;
    } finally {
      if (!saved) rmSync(pending,{recursive:true,force:true});
    }
  }
  return {disk,commit};
}

export function transactionPath(root) {
  return join(dirname(root),'.taf-dos-' + basename(root));
}

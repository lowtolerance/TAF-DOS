// Whole-file write leases across calls, including calls in other processes.
// Only host-configured paths are eligible. Guests never see the lock directory.
import { mkdirSync, rmdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function lockFiles(directory, files) {
  if (!Array.isArray(files) || !files.length) throw Error('Declare writable node files');
  const paths = new Set();
  for (const name of files) {
    if (typeof name !== 'string' || !/^[a-z0-9_-]{1,8}(\.[a-z0-9_-]{1,3})?$/i.test(name))
      throw Error('Expected a DOS 8.3 node filename');
    paths.add(name.toUpperCase());
  }
  const locks = [], root = join(dirname(directory),'.taf-dos-locks-' + basename(directory));
  const release = () => {
    for (const path of locks.splice(0)) {
      try { rmdirSync(path); } catch (e) { console.error('TAF-DOS lock cleanup:',e.message); }
    }
  };
  try {
    mkdirSync(root,{recursive:true,mode:0o700});
    for (const name of [...paths].sort()) {
      const path = join(root,name + '.lock');
      mkdirSync(path,{mode:0o700});
      locks.push(path);
    }
  } catch (e) {
    release();
    throw Error(e.code === 'EEXIST' ? 'DOS file locked' : e.message);
  }
  return {paths,release};
}

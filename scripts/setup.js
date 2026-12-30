import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { readDosFile } from '../src/floppy.js';
// Explicit provisioning only. The runtime is offline and never downloads software.
import { existsSync, readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { unzipSync } from 'fflate';
import { assets, hashes, legacyHashes, checked } from '../src/assets.js';

const bios = 'https://raw.githubusercontent.com/copy/v86/02983caf881d0f6b45552d112bf71487185ec33f/bios/';
const zip = 'https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/distributions/1.4/FD14-FloppyEdition.zip';
async function download(url) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {signal: AbortSignal.timeout(90000)});
      if (!res.ok) throw Error('HTTP ' + res.status + ' for ' + url);
      return new Uint8Array(await res.arrayBuffer());
    } catch (error) {
      await res?.body?.cancel().catch(() => {});
      if (attempt >= 2 || (res && !res.ok && res.status < 500 && ![408,429].includes(res.status))) throw error;
      console.warn('Download interrupted, retrying:', error.message);
      await delay(1000 * 2 ** attempt);
    }
  }
}

// The pinned FreeDOS 1.4 installer splits its packages across FAT12 disks.
// FREEDOS.106 contains a gzip member following the NUL-terminated filename.
// The member's compressed size is stored 12 bytes before that filename.
function himem(image) {
  const part=readDosFile(image,'FREEDOS.106');
  const marker=Buffer.from('HIMEMX.EXE\0');
  const pos=part.indexOf(marker);
  if (pos<12) throw Error('Missing FreeDOS HimemX member');
  const start=pos+marker.length;
  return gunzipSync(part.subarray(start,start+part.readUInt32LE(pos-12)),{maxOutputLength:65536});
}

const source = process.argv[2] === '--from' ? process.argv[3] : undefined;
if (!source && process.argv[2] !== '--legacy') throw Error('setup.js --from build-directory or --legacy');
const expected = source ? hashes : legacyHashes;
let disks;
mkdirSync(assets, {recursive:true});
for (const name of Object.keys(hashes)) {
  try { checked(name,readFileSync(new URL(name,assets)),expected[name]); console.log('Already verified', name); continue; } catch {}
  console.log('Provisioning', name);
  let bytes;
  if (source && (name === 'boot.img' || name === 'HIMEMX.EXE' || existsSync(join(source,name)))) {
    bytes = readFileSync(join(source,name));
  } else if (name === 'boot.img' || name === 'HIMEMX.EXE') {
    if (!disks) {
      const archive = checked('FreeDOS 1.4', await download(zip),
        '45b1fa7c52dd996c3bfa5e352ffcd410781b952a6ad629f15a4c9ec4bbaefc5a');
      disks = unzipSync(archive, {filter:f=>['144m/x86BOOT.img','144m/x86DSK05.img'].includes(f.name)});
    }
    bytes = name === 'boot.img' ? disks['144m/x86BOOT.img'] : himem(disks['144m/x86DSK05.img']);
  } else bytes = await download(bios + name);
  const tmp = new URL(name + '.' + process.pid + '.tmp', assets);
  writeFileSync(tmp, checked(name, bytes, expected[name]));
  renameSync(tmp, new URL(name, assets));
  console.log('Verified', name);
}

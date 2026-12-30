// Standard 1.44 MB FreeDOS boot floppy. Rebuild from scratch so the installer,
// old batch files, and previous sessions' drop files can never reach a caller.
const SECTOR = 512, SIZE = 2880 * SECTOR, ROOT = 19 * SECTOR, DATA = 33 * SECTOR;
const offset = cluster => DATA + (cluster - 2) * SECTOR;

function shortName(name) {
  if (!/^[A-Z0-9_$~!-]{1,8}(?:\.[A-Z0-9_$~!-]{1,3})?$/.test(name) ||
      /^(?:AUX|CON|PRN|NUL|COM[0-9]|LPT[0-9]|CLOCK\$)(?:\.|$)/.test(name)) {
    throw Error('Invalid DOS 8.3 filename: ' + name);
  }
  const [base, ext = ''] = name.split('.');
  return base.padEnd(8) + ext.padEnd(3);
}

function disk(template) {
  if (!(template instanceof Uint8Array) || template.length !== SIZE) throw Error('Expected 1.44 MB floppy');
  const b = Buffer.from(template.buffer, template.byteOffset, SIZE);
  // Fixed BPB geometry: one reserved sector, two nine-sector FATs, 224 root entries.
  if (b.toString('hex', 11, 28) !== '000201010002e000400bf0090012000200' ||
      b.readUInt16LE(510) !== 0xaa55 || b.toString('hex', 512, 515) !== 'f0ffff') {
    throw Error('Expected bootable FAT12 floppy');
  }
  return b;
}

// A directory can span several non-contiguous clusters, just like a file.
function chain(b, cluster) {
  const chunks = [], seen = new Set();
  do {
    if (cluster < 2 || offset(cluster) >= SIZE || seen.has(cluster)) throw Error('Invalid FAT12 chain');
    seen.add(cluster);
    chunks.push(b.subarray(offset(cluster), offset(cluster + 1)));
    const pair = b.readUInt16LE(SECTOR + Math.floor(cluster * 1.5));
    cluster = (cluster & 1) ? pair >>> 4 : pair & 0xfff;
  } while (cluster < 0xff8);
  return Buffer.concat(chunks);
}

function findEntry(dir, name, directory) {
  const key = shortName(name);
  for (let i = 0; i < dir.length && dir[i]; i += 32) {
    const attr = dir[i + 11];
    if (dir[i] === 0xe5 || (attr & 8) || !!(attr & 16) !== directory) continue;
    if (dir.toString('latin1', i, i + 11) === key) return dir.subarray(i, i + 32);
  }
}

export function readDosFile(template, path) {
  const b = disk(template);
  let dir = b.subarray(ROOT, DATA);
  const parts = path.split('/');
  for (const [i, name] of parts.entries()) {
    const directory = i < parts.length - 1;
    const entry = findEntry(dir, name, directory);
    if (!entry) throw Error('Missing FreeDOS file: ' + path);
    const size = entry.readUInt32LE(28);
    if (!directory && !size) return Buffer.alloc(0);
    dir = chain(b, entry.readUInt16LE(26));
    if (!directory) {
      if (dir.length !== Math.ceil(size / SECTOR) * SECTOR) throw Error('Invalid FAT12 file size: ' + path);
      return dir.subarray(0, size);
    }
  }
}

export function makeFloppy(template, files) {
  const b = disk(template);
  const shell = findEntry(b.subarray(ROOT, DATA), 'COMMAND.COM', false) ? 'COMMAND.COM' : 'FREEDOS/BIN/COMMAND.COM';
  return formatFloppy(b.subarray(0, SECTOR), readDosFile(b, 'KERNEL.SYS'), readDosFile(b, shell), files);
}

// Source builds supply the assembled boot sector and both system files directly.
export function formatFloppy(bootSector, kernel, shell, files = {}) {
  if (bootSector.length !== SECTOR) throw Error('Expected a 512-byte boot sector');
  const out = Buffer.alloc(SIZE);
  out.set(bootSector);
  out.write('f0ffff', SECTOR, 'hex');
  disk(out);
  const names = new Set();
  let next = 2;
  function add(name, bytes) {
    const key = shortName(name);
    if (names.has(key)) throw Error('Reserved or duplicate DOS filename: ' + name);
    if (!(bytes instanceof Uint8Array)) throw TypeError('Expected bytes for ' + name);
    const start = next, entry = ROOT + names.size * 32;
    const end = start + Math.ceil(bytes.length / SECTOR);
    if (entry >= DATA || offset(end) > SIZE) throw Error('FreeDOS floppy is full');
    names.add(key);
    out.write(key, entry, 'ascii');
    out[entry + 11] = 0x20;
    out.writeUInt16LE(0x21, entry + 24); // 1980-01-01
    out.writeUInt16LE(bytes.length ? start : 0, entry + 26);
    out.writeUInt32LE(bytes.length, entry + 28);
    out.set(bytes, offset(start));
    for (; next < end; next++) {
      // Two 12-bit entries share three bytes. Clusters are allocated in order.
      const link = next + 1 === end ? 0xfff : next + 1;
      const pos = SECTOR + Math.floor(next * 1.5);
      out.writeUInt16LE((next & 1) ? (link << 4) | out[pos] : link, pos);
    }
  }
  if (!kernel.length || !shell.length) throw Error('Empty FreeDOS system file');
  add('KERNEL.SYS', kernel);
  add('COMMAND.COM', shell);
  for (const [name, bytes] of Object.entries(files)) add(name, bytes);
  out.copy(out, 10 * SECTOR, SECTOR, 10 * SECTOR);
  return out;
}

// A fixed-geometry, single-partition FAT16 image for a DOS door. The guest boots
// from A:. Only decode images of our own layout, treating guest data as untrusted.
import { Buffer } from 'node:buffer';

const SECTOR = 512, TRACK = 63, HEADS = 16;
// Both geometries stay in FAT16 range (at least 4085 clusters) and fit the
// same pair of allocation tables, even with the small D: for session files.
const LARGE = 65 * HEADS * TRACK, SMALL = 18 * HEADS * TRACK;
const START = TRACK, VBR = START * SECTOR;
const FAT = VBR + SECTOR, FAT_BYTES = 64 * SECTOR;
const ROOT = FAT + 2 * FAT_BYTES, ROOT_BYTES = 512 * 32;
const DATA = ROOT + ROOT_BYTES, CLUSTER = 4 * SECTOR;
const limit = sectors => 2 + Math.floor((sectors * SECTOR - DATA) / CLUSTER);
const offset = n => DATA + (n - 2) * CLUSTER;

function check(ok, error) {
  if (!ok) throw Error('TAF-DOS disk: ' + error);
}

export function shortName(name) {
  const [base, ext, ...extra] = name.split('.');
  const valid = part => /^[A-Za-z0-9$%'_@~`!(){}^#&-]+$/.test(part);
  check(valid(base) && base.length <= 8 && (ext === undefined || valid(ext) && ext.length <= 3) &&
    !extra.length &&
    !/^(CON|AUX|PRN|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM[0-9]|LPT[0-9])(\.|$)/i.test(name), 'unsafe or non-8.3 name');
  return name.toUpperCase();
}

function init(d, sectors) {
  // DOS 4-style partition entry and BIOS Parameter Block. Both disks use
  // < 65536 sectors so the short total sector count fits in 16 bits.
  const p = 446;
  d.set([0x80, 1, 1, 0, 4, HEADS - 1, TRACK, sectors / (HEADS * TRACK) - 1], p);
  d.writeUInt32LE(START, p + 8);
  d.writeUInt32LE(sectors - START, p + 12);
  d.writeUInt16LE(0xaa55, 510);

  const b = d.subarray(VBR, VBR + SECTOR);
  b.set([0xeb, 0x3c, 0x90]);
  b.write('MSDOS5.0', 3);
  b.writeUInt16LE(SECTOR, 11);
  b[13] = CLUSTER / SECTOR;
  b.writeUInt16LE(1, 14);
  b[16] = 2;
  b.writeUInt16LE(ROOT_BYTES / 32, 17);
  b.writeUInt16LE(sectors - START, 19);
  b[21] = 0xf8;
  b.writeUInt16LE(FAT_BYTES / SECTOR, 22);
  b.writeUInt16LE(TRACK, 24);
  b.writeUInt16LE(HEADS, 26);
  b.writeUInt32LE(START, 28);
  b[36] = 0x80;
  b[38] = 0x29;
  b.writeUInt32LE(0x54414631, 39);
  b.write('NO NAME    FAT16   ', 43);
  b.set([0xcd, 0x18], 62);
  b.writeUInt16LE(0xaa55, 510);
  d.writeUInt32LE(0xfffffff8, FAT);
}

function writeEntry(d, pos, name, node) {
  const [base, ext = ''] = name.startsWith('.') ? [name] : name.split('.');
  d.write(base.padEnd(8) + ext.padEnd(3), pos, 'ascii');
  d[pos + 11] = node.children ? 0x10 : 0x20;
  const t = node.mtime ?? new Date();
  check(t instanceof Date && Number.isFinite(+t), 'invalid timestamp');
  const year = Math.max(1980, Math.min(2107, t.getFullYear()));
  d.writeUInt16LE(t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, pos + 22);
  d.writeUInt16LE((year - 1980) << 9 | (t.getMonth() + 1) << 5 | t.getDate(), pos + 24);
  d.writeUInt16LE(node.first, pos + 26);
  d.writeUInt32LE(node.data?.length ?? 0, pos + 28);
}

// Entries use slash-separated relative paths, with data === null for a
// directory. Build the tree first so each directory can be sized once.
function planDisk(entries,sectors) {
  // Keep the synthetic root (the .. entry of top-level directories)
  // deterministic across launches. Real file and directory times are retained.
  const root = { children: new Map(), first: 0, mtime:new Date(1980,0,1) };
  let count = 0;
  for (const { path, data, mtime } of entries) {
    check(typeof path === 'string' && path.length <= 127, 'path too long');
    check(data === null || data instanceof Uint8Array, 'invalid file contents');
    const parts = path.split('/');
    let parent = root;
    for (let i = 0; i < parts.length; i++) {
      const name = shortName(parts[i]), last = i === parts.length - 1;
      const dir = !last || data === null;
      let node = parent.children.get(name);
      if (!node) {
        check(++count <= 8192, 'too many entries');
        node = { children: dir ? new Map() : null };
        parent.children.set(name, node);
      }
      check(!!node.children === dir && !(last && node.explicit), 'duplicate or conflicting path');
      if (last) Object.assign(node, { explicit: true, mtime, data });
      parent = node;
    }
  }
  check(root.children.size <= ROOT_BYTES / 32, 'root directory full');
  // Review and launch must agree on directory clusters, allocation order
  // and file tails. Catalog inspection needs no 32 MiB backing image.
  let next=2;
  function reserve(dir) {
    for (const node of dir.children.values()) {
      const size=node.children ? (node.children.size+2)*32 : node.data.length;
      node.first=size ? next : 0;
      next+=Math.ceil(size/CLUSTER);
      check(next<=limit(sectors),'out of space');
      node.end=size ? next : 0;
      if (node.children) reserve(node);
    }
  }
  reserve(root);
  return root;
}

export function checkDiskLayout(entries,{small=false}={}) {
  planDisk(entries,small ? SMALL : LARGE);
}

export function makeDisk(entries,{small=false}={}) {
  const sectors=small ? SMALL : LARGE;
  const root=planDisk(entries,sectors);
  const d = Buffer.alloc(sectors * SECTOR);
  init(d, sectors);
  function emit(dir, parent) {
    let pos = ROOT;
    if (parent) {
      pos = offset(dir.first);
      writeEntry(d, pos, '.', dir);
      writeEntry(d, pos + 32, '..', parent);
      pos += 64;
    }
    for (const [name, node] of dir.children) {
      for (let n=node.first;n<node.end;n++)
        d.writeUInt16LE(n+1<node.end ? n+1 : 0xffff,FAT+2*n);
      writeEntry(d, pos, name, node);
      pos += 32;
      if (node.children) emit(node, dir);
      else if (node.first) d.set(node.data, offset(node.first));
    }
  }
  emit(root, null);
  d.copy(d, FAT + FAT_BYTES, FAT, FAT + FAT_BYTES);
  return d;
}

export function readDisk(buffer) {
  const sectors = buffer.byteLength / SECTOR;
  check(sectors === LARGE || sectors === SMALL, 'invalid image length');
  const d = buffer instanceof Uint8Array
    ? Buffer.from(buffer.buffer, buffer.byteOffset, buffer.length) : Buffer.from(buffer);
  const header = Buffer.alloc(FAT + 4);
  init(header, sectors);
  check(d.subarray(446, 512).equals(header.subarray(446, 512)) &&
    d.subarray(VBR + 11, VBR + 36).equals(header.subarray(VBR + 11, VBR + 36)) &&
    d.readUInt16LE(VBR + 510) === 0xaa55, 'invalid disk geometry');
  check(d.readUInt32LE(FAT) === 0xfffffff8 &&
    d.subarray(FAT, FAT + FAT_BYTES).equals(d.subarray(FAT + FAT_BYTES, ROOT)), 'inconsistent FAT');
  // One set for all chains bounds the walk, rejects cross-links, and keeps
  // a malformed guest image from allocating more than one disk of payload.
  const used = new Set(), names = new Set(), entries = [];
  const link = n => d.readUInt16LE(FAT + 2 * n);
  function readChain(first, size) {
    if (size === 0 && first === 0) return Buffer.alloc(0);
    const blocks = [];
    for (let n = first; ; ) {
      check(n >= 2 && n < limit(sectors) && !used.has(n), 'invalid, cyclic or shared chain');
      used.add(n);
      blocks.push(d.subarray(offset(n), offset(n) + CLUSTER));
      n = link(n);
      if (n >= 0xfff8) break;
    }
    check(size === null || Math.ceil(size / CLUSTER) === blocks.length, 'file length mismatch');
    return Buffer.concat(blocks, size ?? blocks.length * CLUSTER);
  }
  function scan(dir, prefix, self, parent) {
    for (let i = 0; i < dir.length; i += 32) {
      const attr = dir[i + 11], first = dir.readUInt16LE(i + 26);
      if (self && i < 64) {
        check(dir.toString('latin1', i, i + 11) === (i ? '..' : '.').padEnd(11) &&
          (attr & 16) && first === (i ? parent : self), 'invalid directory link');
        continue;
      }
      if (dir[i] === 0) break;
      if (dir[i] === 0xe5) continue;
      // Long filenames, volume labels, and FAT32 directory fields are unsupported.
      check(!(attr & 0xc8) && !dir.readUInt16LE(i + 20), 'unsupported directory entry');
      const base = dir.toString('latin1', i, i + 8).replace(/ +$/, '');
      const ext = dir.toString('latin1', i + 8, i + 11).replace(/ +$/, '');
      check(!base.includes('.') && !ext.includes('.'), 'malformed name');
      const path = prefix + shortName(base + (ext ? '.' + ext : ''));
      check(path.length <= 127 && !names.has(path) && names.size < 8192, 'duplicate, oversized or excess path');
      names.add(path);
      const date = dir.readUInt16LE(i + 24), time = dir.readUInt16LE(i + 22);
      const mtime = new Date(1980 + (date >> 9), Math.max(0, (date >> 5 & 15) - 1),
        (date & 31) || 1, time >> 11, time >> 5 & 63, (time & 31) * 2);
      const size = dir.readUInt32LE(i + 28), directory = !!(attr & 16);
      check(!directory || size === 0, 'invalid directory size');
      const bytes = readChain(first, directory ? null : size);
      entries.push({ path, data: directory ? null : bytes, mtime });
      if (directory) scan(bytes, path + '/', first, self);
    }
  }
  scan(d.subarray(ROOT, ROOT + ROOT_BYTES), '', 0, 0);
  for (let n = 2; n < limit(sectors); n++) check(used.has(n) || !link(n), 'orphaned cluster');
  return entries;
}

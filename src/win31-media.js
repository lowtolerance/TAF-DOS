// Operator-owned, offline setup files. Read only the short-name root of
// each disk. Neither its boot sector nor its directory controls a host path.
import {closeSync,constants,fstatSync,lstatSync,openSync,opendirSync,readSync} from 'node:fs';
import {join,parse,resolve,sep} from 'node:path';
import {shortName} from './disk.js';

const sector=512;
const formats=new Map([
  // Image size, sectors per cluster, root slots, sectors per FAT, media byte.
  [720*1024,[2,112,3,0xf9]],
  [1200*1024,[1,224,7,0xf9]],
  [1440*1024,[1,224,9,0xf0]]
]);
function check(ok,reason) {
  if (!ok) throw Error('TAF-DOS setup media: '+reason);
}

function readFile(path,stat,limit) {
  check(stat.isFile() && stat.nlink===1 && stat.size<=limit,'unsafe or oversized file');
  const fd=openSync(path,constants.O_RDONLY | (constants.O_NOFOLLOW??0) | (constants.O_NONBLOCK??0));
  function unchanged() {
    const now=fstatSync(fd);
    check(now.isFile() && now.nlink===1 && now.ino===stat.ino && now.dev===stat.dev &&
      now.size===stat.size && now.mtimeMs===stat.mtimeMs,'file changed during import');
  }
  try {
    unchanged();
    const data=Buffer.alloc(stat.size);
    for (let i=0;i<data.length;) {
      const n=readSync(fd,data,i,data.length-i,i);
      check(n>0,'short read');
      i+=n;
    }
    unchanged();
    return data;
  } finally {closeSync(fd);}
}

function floppy(image,add) {
  const [sectors,slots,fatSectors,media]=formats.get(image.length);
  const u16=i=>image.readUInt16LE(i);
  // Data disks need not be bootable. No executable code or OEM signature
  // is required, only a consistent BPB and the two complete allocation tables.
  check(u16(11)===sector && image[13]===sectors && u16(14)===1 && image[16]===2 &&
    u16(17)===slots && u16(19)*sector===image.length && image[21]===media &&
    u16(22)===fatSectors,'invalid FAT12 geometry');
  const fatSize=fatSectors*sector, root=sector+2*fatSize;
  const start=root+slots*32, block=sectors*sector;
  const fat=image.subarray(sector,sector+fatSize);
  check(fat[0]===media && fat.readUInt16LE(1)===65535 &&
    fat.equals(image.subarray(sector+fatSize,root)),'inconsistent FAT12 tables');
  const used=new Set();
  for(let i=root;i<start && image[i];i+=32) {
    if (image[i]===0xe5) continue;
    const attr=image[i+11],size=image.readUInt32LE(i+28);
    let cluster=u16(i+26);
    if (attr===8 && !cluster && !size) continue; // volume label
    check(!(attr & 0xd8) && !u16(i+20),'expected flat DOS files');
    const base=image.toString('latin1',i,i+8).replace(/ +$/,'');
    const ext=image.toString('latin1',i+8,i+11).replace(/ +$/,'');
    check(!base.includes('.') && !ext.includes('.'),'malformed FAT12 name');
    const path=shortName(base+(ext?'.'+ext:''));
    check(size<=image.length-start && (size || cluster===0),'invalid FAT12 size');
    const data=Buffer.alloc(size);
    for(let j=0;j<size;j+=block) {
      const at=start+(cluster-2)*block;
      check(cluster>=2 && at+block<=image.length && !used.has(cluster),'invalid or shared FAT12 chain');
      used.add(cluster);
      image.copy(data,j,at,at+Math.min(block,size-j));
      const pair=fat.readUInt16LE(Math.floor(cluster*1.5));
      cluster=cluster&1 ? pair>>>4 : pair&0xfff;
    }
    check(!size || cluster>=0xff8,'FAT12 chain exceeds file size');
    add(path,data);
  }
}

export function readWin31Media(paths) {
  check(Array.isArray(paths) && paths.length>=1 && paths.length<=16,'expected 1–16 input paths');
  const files=new Map();
  let remaining=24*1024**2,count=0;
  for (const input of paths) {
    check(typeof input==='string' && input.trim() && !input.includes('\0'),'invalid input path');
    const path=resolve(input),root=parse(path).root;
    check(path!==root && (process.platform!=='win32' ||
      (/^[A-Za-z]:/.test(root) && !path.slice(root.length).includes(':'))),'expected dedicated local media');
    let parent=root;
    for (const part of path.slice(root.length).split(sep).slice(0,-1)) {
      parent=join(parent,part);
      check(lstatSync(parent).isDirectory(),'unsafe parent directory');
    }
    const names=new Set(),stat=lstatSync(path);
    function add(name,data) {
      check(++count<=4096 && (remaining-=data.length)>=0,'media size limit exceeded');
      check(!names.has(name),'duplicate DOS filename on one disk');
      names.add(name);
      // Separate disks sometimes carry identical copies of setup helpers.
      const previous=files.get(name);
      check(!previous || previous.equals(data),'conflicting DOS files across disks');
      if (!previous) files.set(name,data);
    }
    if (stat.isDirectory()) {
      const dir=opendirSync(path);
      try {
        for(let entry; (entry=dir.readSync());) {
          const name=shortName(entry.name),file=join(path,entry.name);
          add(name,readFile(file,lstatSync(file),remaining));
        }
      } finally {dir.closeSync();}
    } else {
      check(/\.(img|ima)$/i.test(path) && formats.has(stat.size),'expected a FAT12 .img or .ima floppy');
      floppy(readFile(path,stat,stat.size),add);
    }
    check(names.size,'empty setup media');
  }
  return [...files.keys()].sort().map(path=>({path,data:files.get(path)}));
}

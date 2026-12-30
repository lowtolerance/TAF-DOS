// Optional logical volumes on v86's second IDE disk. D: remains primary.
// Each logical volume has one track reserved before the FAT boot sector.
import { makeDisk, readDisk } from './disk.js';
import { resourceDriver } from './extras-driver.js';

const SECTOR=512, HEADS=16, TRACK=63, CYL=HEADS*TRACK;
const SMALL=18*CYL*SECTOR;
const TABLE=446, SIGNATURE=510;
function chs(d,offset,lba) {
  const cyl=Math.floor(lba/CYL);
  if (cyl>255) throw Error('DOS volume exceeds expected geometry');
  d.set([Math.floor(lba/TRACK)%HEADS,lba%TRACK+1,cyl],offset);
}
function partition(d,offset,type,start,sectors,base=0) {
  d[offset]=0;
  chs(d,offset+1,start);
  d[offset+4]=type;
  chs(d,offset+5,start+sectors-1);
  d.writeUInt32LE(start-base,offset+8);
  d.writeUInt32LE(sectors,offset+12);
}
function logical(d,offset,volume,label,serial) {
  const diskLba=offset/SECTOR, start=diskLba+TRACK;
  volume.copy(d,offset);
  d.fill(0,offset,offset+SECTOR);
  d.writeUInt16LE(0xaa55,offset+SIGNATURE);
  partition(d,offset+TABLE,4,start,volume.length/SECTOR-TRACK,diskLba);
  d.writeUInt32LE(start,start*SECTOR+28);
  d.writeUInt32LE(serial,start*SECTOR+39);
  d.write(label.padEnd(11),start*SECTOR+43,'ascii');
}

// Only called on a fresh makeDisk image. Follow its directory cluster chains
// so files beyond the first cluster also receive the DOS read-only attribute.
function markResources(d) {
  const vbr=TRACK*SECTOR, fat=vbr+d.readUInt16LE(vbr+14)*SECTOR;
  const clusterSize=d[vbr+13]*SECTOR;
  const root=fat+d[vbr+16]*d.readUInt16LE(vbr+22)*SECTOR;
  const first=root+d.readUInt16LE(vbr+17)*32;
  function directory(pos,end) {
    for (;pos<end && d[pos];pos+=32) {
      if (!(d[pos+11]&16)) d[pos+11]|=1;
      else if (d[pos]!==46) {
        for(let n=d.readUInt16LE(pos+26);n<0xfff8;n=d.readUInt16LE(fat+2*n)) {
          const child=first+(n-2)*clusterSize;
          directory(child,child+clusterSize);
        }
      }
    }
  }
  directory(root,first);
}

export function extraDisks(d,resources) {
  if (!Buffer.isBuffer(d) || d.length!==SMALL) throw Error('Expected TAF-DOS drop disk');
  const temp=makeDisk([],{small:true});
  let resource;
  if (resources!==undefined) {
    if (!Array.isArray(resources)) throw Error('Expected a DOS resource snapshot');
    d=makeDisk([...readDisk(d),{path:'TAFRO.COM',data:resourceDriver}],{small:true});
    try { resource=makeDisk(resources,{small:true}); }
    catch (error) {
      if (error.message!=='TAF-DOS disk: out of space') throw error;
      resource=makeDisk(resources);
    }
    markResources(resource);
  }
  const disk=Buffer.alloc(d.length+temp.length+(resource?.length??0));
  d.copy(disk);
  partition(disk,TABLE+16,5,d.length/SECTOR,(disk.length-d.length)/SECTOR);
  logical(disk,d.length,temp,'TEMP',0x54414632);
  if (!resource) return {disk,readOnlyStart:undefined};
  const readOnlyStart=d.length+temp.length;
  // The next extended partition pointer is relative to the beginning of
  // the entire extended partition, while a volume's own entry is EBR-relative.
  partition(disk,d.length+TABLE+16,5,readOnlyStart/SECTOR,resource.length/SECTOR,d.length/SECTOR);
  logical(disk,readOnlyStart,resource,'RESOURCES',0x54414633);
  return {disk,readOnlyStart};
}

// The guest hook reports DOS error 5 for ordinary mutations. A raw write
// bypassing DOS must not succeed silently or dirty even part of the volume.
export function protectExtras(overlay,readOnlyStart) {
  if (readOnlyStart!==2*SMALL || readOnlyStart>=overlay.byteLength)
    throw Error('Invalid DOS resource boundary');
  const set=overlay.set.bind(overlay);
  overlay.set=(offset,data,done)=>{
    if (offset+data.length>readOnlyStart) throw Error('Read-only DOS resource volume');
    set(offset,data,done);
  };
  return overlay;
}

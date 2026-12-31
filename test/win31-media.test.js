import test from 'node:test';
import assert from 'node:assert/strict';
import {linkSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,truncateSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readWin31Media} from '../src/win31-media.js';

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'taf-d16-media-'));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  const folder=join(root,'install'),image=join(root,'test.IMA');
  mkdirSync(folder);
  function load(disk) {
    writeFileSync(image,disk);
    return readWin31Media([image]);
  }
  return {root,folder,image,load};
}

// A data disk with a volume label, deleted slot, fragmented file crossing
// odd and even FAT12 entries, and an empty setup marker. No boot code.
function sample(kib=1440) {
  const bytes=Buffer.alloc(kib*1024);
  const header={
    720:'0002020100027000a005f9030009000200',
    1200:'000201010002e0006009f907000f000200',
    1440:'000201010002e000400bf0090012000200'
  };
  bytes.write(header[kib],11,'hex');
  const fat=bytes.readUInt16LE(22)*512, root=512+fat*2;
  const start=root+bytes.readUInt16LE(17)*32, block=bytes[13]*512;
  const table=bytes.subarray(512,512+fat);
  table[0]=bytes[21];
  table.write('ffff05f0ff003000',1,'hex'); // 2 → 5 → 3 → end
  table.copy(bytes,512+fat);
  bytes.write('DATA       ',root);
  bytes[root+11]=8;
  bytes[root+32]=0xe5;
  const entry=root+64;
  bytes.write('DEMO    EX_',entry);
  bytes[entry+11]=0x21;
  bytes.writeUInt16LE(2,entry+26);
  bytes.writeUInt32LE(2*block+7,entry+28);
  bytes.write('DISK1      ',entry+32);
  const payload=Buffer.from(Array.from({length:2*block+7},(_,i)=>i%251));
  for(const [i,index] of [0,3,1].entries()) payload.copy(bytes,start+block*index,i*block,(i+1)*block);
  return {bytes,payload,entry,root,fat};
}

test('D16 reads common FAT12 geometries without booting or changing the images',t=>{
  const {image,load}=fixture(t);
  for (const kib of [720,1200,1440]) {
    const {bytes,payload}=sample(kib);
    const entries=load(bytes);
    assert.deepEqual(entries,[{path:'DEMO.EX_',data:payload},{path:'DISK1',data:Buffer.alloc(0)}]);
    entries[0].data.fill(0);
    assert.deepEqual(readFileSync(image),bytes);
  }
});

test('D16 merges flat setup sets in path order and rejects conflicting bytes',t=>{
  const {folder,image,load}=fixture(t);
  const {bytes,payload}=sample();
  load(bytes);
  writeFileSync(join(folder,'demo.ex_'),payload);
  writeFileSync(join(folder,'A.txt'),'one');
  const result=readWin31Media([folder,image]);
  assert.deepEqual(result.map(f=>f.path),['A.TXT','DEMO.EX_','DISK1']);
  assert.deepEqual(result,readWin31Media([image,folder]));
  writeFileSync(join(folder,'demo.ex_'),'different');
  assert.throws(()=>readWin31Media([folder,image]),/conflicting/);
});

test('D16 rejects invalid geometry, chain overruns, cycles, short chains and shared clusters',t=>{
  const {load}=fixture(t);
  for(const mutate of [
    b=>b[13]++,
    b=>b[515]++,
    (b,{entry})=>b.writeUInt32LE(0xffffffff,entry+28),
    (b,{entry})=>b.writeUInt32LE(12,entry+28),
    (b,{entry})=>b.writeUInt16LE(1,entry+26),
    (b,{entry})=>b.writeUInt16LE(0xff7,entry+26),
    (b,{entry})=>{b.writeUInt16LE(3,entry+58);b.writeUInt32LE(1,entry+60);},
    (b,{fat})=>{b[515]=b[515+fat]=2;},
    (b,{fat})=>{b[515]=b[515+fat]=255;b[516]=b[516+fat]=255;}
  ]) {
    const disk=sample();
    mutate(disk.bytes,disk);
    assert.throws(()=>load(disk.bytes),/FAT12/);
  }
});

test('D16 refuses unsafe entries, duplicate names, directories and long-name records',t=>{
  const {load}=fixture(t);
  const {bytes,entry}=sample();
  for (const name of ['../BAD','AUX','X/Y','A.B','DISK1']) {
    const invalid=Buffer.from(bytes);
    invalid.write(name.padEnd(11),entry);
    assert.throws(()=>load(invalid));
  }
  for (const attr of [0x0f,0x10,0x80]) {
    const invalid=Buffer.from(bytes);
    invalid[entry+11]=attr;
    assert.throws(()=>load(invalid),/flat/);
  }
});

test('D16 enforces dedicated, bounded, ordinary input with no links',t=>{
  const {root,folder,load}=fixture(t);
  for (const value of [undefined,[],[''],[{}],Array(17).fill(folder),[folder]])
    assert.throws(()=>readWin31Media(value));
  assert.throws(()=>load(Buffer.alloc(1024)),/floppy/);
  const nested=join(folder,'FOLDER');
  mkdirSync(nested);
  assert.throws(()=>readWin31Media([folder]),/unsafe/);
  rmSync(nested,{recursive:true});
  const file=join(folder,'A.TXT');
  writeFileSync(file,'one');
  const alias=join(root,'alias');
  symlinkSync(folder,alias,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>readWin31Media([alias]));
  assert.throws(()=>readWin31Media([join(alias,'A.TXT')]),/unsafe parent/);
  const link=join(root,'linked');
  linkSync(file,link);
  assert.throws(()=>readWin31Media([folder]),/unsafe/);
  rmSync(link);
  truncateSync(file,24*1024**2+1);
  assert.throws(()=>readWin31Media([folder]),/oversized/);
});

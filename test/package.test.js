import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  linkSync,mkdirSync,mkdtempSync,rmSync,symlinkSync,truncateSync,utimesSync,writeFileSync
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectDosPackage,maxPackageBytes,packDosPackage,unpackDosPackage,validateManifest} from '../src/package.js';

const manifest={
  schema:1,id:'harbor.quick-start',version:'1.2.10',title:'Dock guide',
  description:'Read the tide chart.',author:'Operator',entry:'bin/view.bat',
  display:'vga',storage:'scratch',grants:['time','identity']
};
const batch=Buffer.from('@echo off\r\ntype TIDE.DAT\r\n');
const chart=Buffer.from([0,0x1b,0x82,0xdb,0xff]);
const hash=data=>createHash('sha256').update(data).digest();

function sample(t) {
  const directory=mkdtempSync(join(tmpdir(),'taf-package-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  mkdirSync(join(directory,'bin'));
  writeFileSync(join(directory,'bin','view.bat'),batch);
  writeFileSync(join(directory,'bin','tide.dat'),chart);
  writeFileSync(join(directory,'EMPTY.DAT'),'');
  writeFileSync(join(directory,'PLAYER.SAV'),'never distribute');
  return {directory,manifest,files:['bin/view.bat','bin/tide.dat','EMPTY.DAT']};
}

// Recompute the public checksum to exercise structural validation separately
// from simple corruption detection. No extracted file is executed.
function envelope(header,payload) {
  const prefix=Buffer.alloc(12);
  prefix.write('TAFDOS\x1a\x01');
  prefix.writeUInt32LE(header.length,8);
  const body=Buffer.concat([prefix,header,payload]);
  return Buffer.concat([body,hash(body)]);
}
function forged(paths) {
  const payload=Buffer.from('1');
  const index={manifest:validateManifest(manifest),files:paths.map(path=>{
    const data=path==='BIN/VIEW.BAT' ? payload : Buffer.alloc(0);
    return {path,size:data.length,sha256:hash(data).toString('hex')};
  })};
  return envelope(Buffer.from(JSON.stringify(index)),payload);
}

test('packages include only explicitly selected files in deterministic DOS order',t=>{
  const source=sample(t);
  const bytes=packDosPackage(source);
  utimesSync(join(source.directory,'bin','view.bat'),1234,1234);
  const reversed=Object.fromEntries(Object.entries(manifest).reverse());
  const second=packDosPackage({...source,files:source.files.toReversed(),manifest:{
    ...reversed,grants:manifest.grants.toReversed(),entry:'BIN/VIEW.BAT',xms:false,fossil:false
  }});
  assert.deepEqual(bytes,second);
  assert.equal(bytes.includes('never distribute'),false);
  const report=inspectDosPackage(Uint8Array.from(bytes));
  // This fixture must produce identical package bytes across Windows and Linux.
  assert.equal(bytes.length,673);
  assert.equal(report.sha256,'6157508e11f7da3dd3b0902fbe0b6537acbbd8d485fe3487855abc67c4e9cfc7');
  const entries=[
    {path:'BIN/TIDE.DAT',data:chart},{path:'BIN/VIEW.BAT',data:batch},{path:'EMPTY.DAT',data:Buffer.alloc(0)}
  ];
  assert.deepEqual(report,{
    manifest:{...manifest,entry:'BIN/VIEW.BAT',grants:['identity','time'],xms:false,fossil:false},
    files:entries.map(({path,data})=>({path,size:data.length,sha256:hash(data).toString('hex')})),
    sha256:hash(bytes).toString('hex'),size:chart.length+batch.length
  });
  const unpacked=unpackDosPackage(bytes);
  bytes.fill(0);
  assert.deepEqual(unpacked,{...report,entries});
  assert.deepEqual(manifest.grants,['time','identity']);
});

test('manifest limits are strict and optional settings do not enable devices or grants',()=>{
  const {grants,...basic}=manifest;
  const normalized=validateManifest({...basic,version:'65535.0.0',storage:'private',display:'serial'});
  assert.deepEqual(normalized.grants,[]);
  assert.equal(normalized.xms,false);
  assert.equal(normalized.fossil,false);
  for (const field of Object.keys(basic)) {
    const value={...basic};
    delete value[field];
    assert.throws(()=>validateManifest(value));
  }
  for (const change of [
    {schema:2},{author:'\u00a0'},{title:'line\nexit'},{title:'\x1b[0m'},{title:' title'},{title:'t'.repeat(49)},
    {description:''},{description:'x'.repeat(241)},{author:'x'.repeat(65)},{storage:'shared'},{display:'auto'},
    {xms:1},{fossil:'false'},{command:'format C:'},{grants:['root']},{grants:['time','time']},
    {grants:null},{grants:['time',, 'session']},{entry:'BIN/START.BAT /S'},{entry:'BIN/READ.TXT'},
    {entry:'A/'.repeat(28)+'A.COM'}
  ]) assert.throws(()=>validateManifest({...manifest,...change}));
  for (const version of ['1.0','1.00.2','v1.0.0','1.0.0-b','65536.0.0','1.0.-1','1.2.3.4',1])
    assert.throws(()=>validateManifest({...manifest,version}));
  for (const id of ['local','local.','a.b.c_','A.B','a..b','-a.b','a.b-','con.test','a.1','a.'+'b'.repeat(47)])
    assert.throws(()=>validateManifest({...manifest,id}));
});

test('reject ambiguous DOS names, directories, aliases, empty launch targets and unbounded file lists',t=>{
  const src=sample(t);
  const rejects=files=>assert.throws(()=>packDosPackage({...src,files}));
  for (const extra of [
    '../SAVE.DAT','/BOOT.COM','C:/A.EXE','bin//file','bin\\file','bin/.','bin/..','A.B.C','A.','A.BBBB',
    'TOOLONGXX','bin/NUL.TXT','COM1','LPT1.BAT','con.exe','bin/PRN','BAD%1.EXE','BAD&GO.BAT',
    'bin/FILE:stream','BIN/\u00e4.EXE','bin','bin/view.bat','A/'.repeat(64)+'A'
  ]) rejects([...src.files,extra]);
  for (const files of [undefined,'',[],['EMPTY.DAT'],new Array(4097).fill('A.TXT')]) rejects(files);
  writeFileSync(join(src.directory,'bin','view.bat'),'');
  assert.throws(()=>packDosPackage(src),/missing or empty/);
});

test('source inspection refuses hard links, directory links, linked files and oversized sources',t=>{
  const src=sample(t);
  const root=src.directory;
  const append=extra=>packDosPackage({...src,files:[...src.files,extra]});
  linkSync(join(root,'PLAYER.SAV'),join(root,'DATA.SAV'));
  assert.throws(()=>append('DATA.SAV'),/unsafe/);
  symlinkSync(join(root,'bin'),join(root,'LINK'),process.platform==='win32'?'junction':'dir');
  assert.throws(()=>append('LINK/tide.dat'),/unsafe/);
  assert.throws(()=>packDosPackage({...src,directory:join(root,'LINK')}),/directory/);
  mkdirSync(join(root,'bin','INNER'));
  assert.throws(()=>packDosPackage({...src,directory:join(root,'LINK','INNER')}),/directory/);
  if (process.platform!=='win32') {
    symlinkSync(join(root,'bin','tide.dat'),join(root,'DATA.DAT'));
    assert.throws(()=>append('DATA.DAT'),/unsafe/);
  }
  truncateSync(join(root,'EMPTY.DAT'),32*1024**2+1);
  assert.throws(()=>packDosPackage(src),/oversized/);
});

test('package integrity includes the versioned envelope, index, payload and trailer',t=>{
  const bytes=packDosPackage(sample(t));
  for (const pos of [0,7,8,12,bytes.length-33,bytes.length-1]) {
    const bad=Buffer.from(bytes);
    bad[pos]^=1;
    assert.throws(()=>inspectDosPackage(bad));
  }
  for (const value of [null,'{}',bytes.subarray(1),bytes.subarray(0,-1),Buffer.concat([bytes,Buffer.of(0)]),
    Buffer.alloc(maxPackageBytes+1)]) assert.throws(()=>inspectDosPackage(value));
});

test('checksummed malformed indexes, ambiguous JSON and unclaimed bytes remain invalid',t=>{
  const bytes=packDosPackage(sample(t));
  const start=12+bytes.readUInt32LE(8);
  const text=bytes.toString('utf8',12,start), payload=bytes.subarray(start,-32);
  const first=JSON.parse(text).files[0];
  const invalid=[
    text.replace('"schema":1','"schema":1,"schema":1'),
    text.replace('"schema":1','"schema":1.0'),
    text.replace('"schema":1','"__proto__":{},"schema":1'),
    text.replace('BIN/TIDE.DAT','bin/tide.dat'),
    text.replace(first.sha256,'0'.repeat(64)),
    text.replace('"size":5','"size":-1'),
    text.replace('"size":5','"size":5e100'),
    text.replace('"size":5','"size":5,"extra":1'),
    text+' ','null','{'
  ];
  for (const header of invalid) {
    assert.notEqual(header,text);
    assert.throws(()=>unpackDosPackage(envelope(Buffer.from(header),payload)));
  }
  for (const data of [payload.subarray(1),Buffer.concat([payload,Buffer.of(0)])])
    assert.throws(()=>unpackDosPackage(envelope(Buffer.from(text),data)));
});

test('wire paths are checked against the actual FAT16 geometry before installation',()=>{
  for (const paths of [
    ['../SAVE','BIN/VIEW.BAT'],['BIN/VIEW.BAT','NUL'],['BIN/VIEW.BAT','C:/BAD'],
    ['BIN/VIEW.BAT','Z','Z'],['BIN/VIEW.BAT','A'],['BIN','BIN/VIEW.BAT']
  ]) assert.throws(()=>inspectDosPackage(forged(paths)));
  const full=['BIN/VIEW.BAT',...Array.from({length:512},(_,i)=>'F'+i)].sort();
  assert.throws(()=>inspectDosPackage(forged(full)),/root directory full/);
});

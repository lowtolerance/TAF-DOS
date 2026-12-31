import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDisk,checkDiskLayout,readDisk} from '../src/disk.js';

test('catalog preflight and actual FAT16 reservations enforce the same geometry',()=>{
  const odd=[0,1,2047,2048,2049].map((size,i)=>({path:'A/B/'+i+'.DAT',data:Buffer.alloc(size,i)}));
  for (const small of [false,true]) {
    checkDiskLayout(odd,{small});
    const image=makeDisk(odd,{small});
    const files=new Map(readDisk(image).map(file=>[file.path,file]));
    for (const {data,path} of odd) assert.deepEqual(files.get(path).data,data);
    const huge={path:'FULL.DAT',data:Buffer.alloc(image.length)};
    const tooMany=Array.from({length:513},(_,i)=>({path:i+'.BIN',data:Buffer.alloc(0)}));
    for (const make of [checkDiskLayout,makeDisk]) {
      assert.throws(()=>make([huge],{small}),/out of space/);
      assert.throws(()=>make(tooMany,{small}),/root directory full/);
      assert.throws(()=>make([...odd,{path:'a',data:Buffer.alloc(0)}],{small}),/conflicting/);
    }
  }
});

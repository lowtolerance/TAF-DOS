// The boot driver is a flat device image at offset zero, not a COM file.
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const src=fileURLToPath(new URL('../src/',import.meta.url));
const tmp=mkdtempSync(join(tmpdir(),'taf-sys-'));
try {
  const obj=join(tmp,'sys.o'), bin=join(tmp,'TAF.SYS');
  execFileSync('as',['--32','-I',src,join(src,'taf-sys.S'),'-o',obj]);
  execFileSync('ld',['-m','elf_i386','-Ttext=0','--oformat=binary','-e','start',obj,'-o',bin]);
  const bytes=readFileSync(bin);
  const source='// Generated from src/taf-sys.S by scripts/taf-sys-build.mjs\n'+
    "export const tafSys = Buffer.from('"+bytes.toString('base64')+"', 'base64');\n";
  const path=join(src,'taf-sys.js');
  if (process.argv.includes('--check')) {
    if (readFileSync(path,'utf8').replaceAll('\r\n','\n')!==source)
      throw Error('Run node scripts/taf-sys-build.mjs to regenerate src/taf-sys.js');
  } else writeFileSync(path,source);
  console.log('TAF.SYS',bytes.length,'bytes');
} finally {
  rmSync(tmp,{recursive:true,force:true});
}

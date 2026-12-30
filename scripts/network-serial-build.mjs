// Commit the COM bytes for Windows and other hosts without GNU binutils.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir=mkdtempSync(join(tmpdir(),'taf-network-serial-'));
try {
  const file=new URL('../test/network-serial.js',import.meta.url);
  const source=fileURLToPath(new URL('../test/network-serial.S',import.meta.url));
  const obj=join(dir,'serial.o'), com=join(dir,'serial.com');
  execFileSync('as',['--32',source,'-o',obj]);
  execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',com]);
  const bytes=readFileSync(com);
  const code='// Generated from test/network-serial.S by scripts/network-serial-build.mjs\n'+
    "export const serialProbe = Buffer.from('"+bytes.toString('base64')+"', 'base64');\n";
  if (process.argv.includes('--check')) {
    if (readFileSync(file,'utf8').replaceAll('\r\n','\n')!==code)
      throw Error('Run node scripts/network-serial-build.mjs to regenerate test/network-serial.js');
  } else writeFileSync(file,code);
  console.log('test/network-serial.js',bytes.length,'bytes');
} finally {
  rmSync(dir,{recursive:true,force:true});
}

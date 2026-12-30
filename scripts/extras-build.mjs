// Rebuild the DOS write guard on Linux. The generated JS is portable to Windows.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
const tmp=mkdtempSync(join(tmpdir(),'taf-dos-extras-'));
try {
  const file=fileURLToPath(new URL('../src/extras.S',import.meta.url));
  const driver=new URL('../src/extras-driver.js',import.meta.url);
  const obj=join(tmp,'extras.o'), com=join(tmp,'extras.com');
  execFileSync('as',['--32',file,'-o',obj]);
  execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',com]);
  const bytes=readFileSync(com);
  const source='// Generated from src/extras.S by scripts/extras-build.mjs\n' +
    "export const resourceDriver = Buffer.from('" + bytes.toString('base64') + "', 'base64');\n";
  if (process.argv.includes('--check')) {
    if (readFileSync(driver,'utf8').replaceAll('\r\n','\n')!==source)
      throw Error('Run node scripts/extras-build.mjs to regenerate src/extras-driver.js');
  } else writeFileSync(driver,source);
  console.log('src/extras-driver.js',bytes.length,'bytes');
} finally { rmSync(tmp,{recursive:true,force:true}); }

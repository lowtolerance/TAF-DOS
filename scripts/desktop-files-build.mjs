// Rebuild the DOS desktop file manager on Linux. The generated JS is portable to Windows.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
const tmp=mkdtempSync(join(tmpdir(),'taf-dos-files-'));
try {
  const file=fileURLToPath(new URL('../src/desktop-files.S',import.meta.url));
  const driver=new URL('../src/desktop-files.js',import.meta.url);
  const obj=join(tmp,'files.o'), com=join(tmp,'files.com');
  execFileSync('as',['--32',file,'-o',obj]);
  execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',com]);
  const bytes=readFileSync(com);
  // The COM starts at 0100h. Leave 4 KiB for the trailing copy buffer
  // and at least 1 KiB for the stack inside the guest's 16 KiB block.
  if (0x100+bytes.length+4096+1024>0x4000) throw Error('FILES.COM exceeds its memory budget');
  const source='// Generated from src/desktop-files.S by scripts/desktop-files-build.mjs\n' +
    "export const fileManager = Buffer.from('" + bytes.toString('base64') + "', 'base64');\n";
  if (process.argv.includes('--check')) {
    if (readFileSync(driver,'utf8').replaceAll('\r\n','\n')!==source)
      throw Error('Run node scripts/desktop-files-build.mjs to regenerate src/desktop-files.js');
  } else writeFileSync(driver,source);
  console.log('src/desktop-files.js',bytes.length,'bytes');
} finally { rmSync(tmp,{recursive:true,force:true}); }

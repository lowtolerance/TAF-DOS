// Rebuild the DOS desktop on Linux. The generated JS is portable to Windows.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
const tmp=mkdtempSync(join(tmpdir(),'taf-dos-desktop-'));
try {
  const file=fileURLToPath(new URL('../src/desktop.S',import.meta.url));
  const driver=new URL('../src/desktop-driver.js',import.meta.url);
  const obj=join(tmp,'desktop.o'), com=join(tmp,'desktop.com');
  execFileSync('as',['--32',file,'-o',obj]);
  execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',com]);
  const bytes=readFileSync(com);
  // Allow for the PSP, 80x25 page, size byte, 12 records and 2 KiB of stack.
  if (256+bytes.length+4001+12*128+2048>0x3000) throw Error('DESK.COM exceeds reserved memory');
  const source='// Generated from src/desktop.S by scripts/desktop-build.mjs\n' +
    "export const desktopDriver = Buffer.from('" + bytes.toString('base64') + "', 'base64');\n";
  if (process.argv.includes('--check')) {
    if (readFileSync(driver,'utf8').replaceAll('\r\n','\n')!==source)
      throw Error('Run node scripts/desktop-build.mjs to regenerate src/desktop-driver.js');
  } else writeFileSync(driver,source);
  console.log('src/desktop-driver.js',bytes.length,'bytes');
} finally { rmSync(tmp,{recursive:true,force:true}); }

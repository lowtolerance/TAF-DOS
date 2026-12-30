// Emit the DOS status command as portable JS so Windows needs no assembler.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const sdk=fileURLToPath(new URL('../examples/sdk/',import.meta.url));
const tmp=mkdtempSync(join(tmpdir(),'taf-sdk-'));
try {
  const obj=join(tmp,'demo.o'), com=join(tmp,'taf.com');
  execFileSync('as',['--32','--fatal-warnings','DEMO.S','-o',obj],{cwd:sdk});
  execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',com]);
  const bytes=readFileSync(com);
  if (!bytes.length || bytes.length+0x100+2048>65536) throw Error('Invalid TAF.COM size');
  const source='// Generated from examples/sdk/DEMO.S and TAF.INC by scripts/sdk-build.mjs\n' +
    "export const sdkDemo = Buffer.from('"+bytes.toString('base64')+"', 'base64');\n";
  const path=join(sdk,'demo.js');
  if (process.argv.includes('--check')) {
    if (readFileSync(path,'utf8').replaceAll('\r\n','\n')!==source)
      throw Error('Run node scripts/sdk-build.mjs to regenerate examples/sdk/demo.js');
  } else writeFileSync(path,source);
  console.log('TAF.COM',bytes.length,'bytes');
} finally { rmSync(tmp,{recursive:true,force:true}); }

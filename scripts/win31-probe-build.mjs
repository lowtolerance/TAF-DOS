// The committed probe also runs on Windows without a local assembler.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';

const tmp=mkdtempSync(join(tmpdir(),'taf-win31-probe-'));
try {
  for (const [name,key] of [['win31-probe','win31Probe'],['win31-route','win31Route']]) {
    const file=fileURLToPath(new URL('../test/'+name,import.meta.url));
    const obj=join(tmp,'probe.o'), com=join(tmp,'probe.com');
    execFileSync('as',['--32',file+'.S','-o',obj]);
    execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',com]);
    const bytes=readFileSync(com);
    const source='// Generated from test/'+name+'.S by scripts/win31-probe-build.mjs\n'+
      "export const "+key+" = Buffer.from('"+bytes.toString('base64')+"', 'base64');\n";
    if (process.argv.includes('--check')) {
      if (readFileSync(file+'.js','utf8').replaceAll('\r\n','\n')!==source)
        throw Error('Run node scripts/win31-probe-build.mjs to regenerate the test programs');
    } else writeFileSync(file+'.js',source);
    console.log('test/'+name+'.js',bytes.length,'bytes');
  }
} finally {
  rmSync(tmp,{recursive:true,force:true});
}

// Regenerate the committed guest bytes for machines without a local assembler.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const dir=mkdtempSync(join(tmpdir(),'taf-relay-build-'));
try {
  const src=fileURLToPath(new URL('../test/relay-d15',import.meta.url));
  const obj=join(dir,'relay.o'), com=join(dir,'relay.com');
  execFileSync('as',['--32',src+'.S','-o',obj]);
  execFileSync('ld',['-m','elf_i386','-Ttext=0x100','--oformat=binary','-e','start',obj,'-o',com]);
  const hex=readFileSync(com).toString('hex');
  if (!hex.startsWith('eb020000')) throw Error('Relay patch offsets have changed');
  const original=readFileSync(src+'.js','utf8');
  const marker=/^const image='[a-f0-9]*';$/m;
  if (!marker.test(original.replaceAll('\r\n','\n'))) throw Error('Missing relay image marker');
  const code=original.replace(marker,"const image='"+hex+"';");
  if (process.argv.includes('--check')) {
    if (code!==original) throw Error('Run node scripts/relay-d15-build.mjs to update test/relay-d15.js');
  } else writeFileSync(src+'.js',code);
  console.log('test/relay-d15.js',hex.length/2,'bytes');
} finally {
  rmSync(dir,{recursive:true,force:true});
}

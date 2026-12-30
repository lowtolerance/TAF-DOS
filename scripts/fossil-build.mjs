// The generated modules let Windows and Linux run without native development tools.
// Rebuild from repository root with node scripts/fossil-build.mjs on GNU binutils.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
const tmp = mkdtempSync(join(tmpdir(), 'taf-dos-fossil-'));
try {
  for (const [subdir, name] of [['src', 'fossilDriver'], ['test', 'fossilProbe']]) {
    const file = fileURLToPath(new URL('../' + subdir + '/fossil', import.meta.url));
    const obj = join(tmp, 'fossil.o'), com = join(tmp, 'fossil.com');
    execFileSync('as', ['--32', file+'.S', '-o', obj]);
    execFileSync('ld', ['-m', 'elf_i386', '-Ttext=0x100', '--oformat=binary', '-e', 'start', obj, '-o', com]);
    const bytes = readFileSync(com);
    const source = '// Generated from ' + subdir + '/fossil.S by scripts/fossil-build.mjs\n' +
      'export const ' + name + " = Buffer.from('" + bytes.toString('base64') + "', 'base64');\n";
    if (process.argv.includes('--check')) {
      if (readFileSync(file+'.js', 'utf8').replaceAll('\r\n','\n') !== source)
        throw Error('Run node scripts/fossil-build.mjs to regenerate ' + subdir + '/fossil.js');
    } else writeFileSync(file+'.js', source);
    console.log(subdir + '/fossil.js', bytes.length, 'bytes');
  }
} finally {
  rmSync(tmp, {recursive:true, force:true});
}

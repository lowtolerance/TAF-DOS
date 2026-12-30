// Assemble with GNU binutils. Include the bytes for Windows and offline hosts.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const tmp = mkdtempSync(join(tmpdir(), 'taf-ipx-'));
try {
  const file = fileURLToPath(new URL('../src/ipx.S', import.meta.url));
  const obj = join(tmp, 'ipx.o'), com = join(tmp, 'ipx.com');
  execFileSync('as', ['--32', file, '-o', obj]);
  execFileSync('ld', ['-m', 'elf_i386', '-Ttext=0x100', '--oformat=binary', '-e', 'start', obj, '-o', com]);
  const bytes = readFileSync(com);
  const source = '// Generated from src/ipx.S by scripts/ipx-build.mjs\n' +
    "export const ipxDriver = Buffer.from('" + bytes.toString('base64') + "', 'base64');\n";
  const path = new URL('../src/ipx-driver.js', import.meta.url);
  if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== source)
      throw Error('Run node scripts/ipx-build.mjs to regenerate src/ipx-driver.js');
  } else writeFileSync(path, source);
  console.log('src/ipx-driver.js', bytes.length, 'bytes');
} finally {
  rmSync(tmp, {recursive:true, force:true});
}

// Assemble on Linux. Committed bytes also run on hosts without binutils.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const tmp = mkdtempSync(join(tmpdir(), 'taf-door-api-'));
try {
  for (const [input, output, name] of [
    ['src/door-api.S', 'src/door-api-driver.js', 'apiDriver'],
    ['test/sdk-clip.S', 'test/sdk-clip.js', 'sdkClip'],
    ['src/idle-keys.S', 'src/idle-keys-driver.js', 'idleKeysDriver'],
    ['test/idle-keys.S', 'test/idle-keys.js', 'idleKeysProbe'],
    ['test/temp.S', 'test/temp.js', 'tempProbe'],
    ['examples/hello.S', 'test/door-api-hello.js', 'apiHello'],
    ['test/video.S', 'test/video.js', 'videoProbe'],
    ['test/modes.S', 'test/modes.js', 'modesProbe'],
    ['test/mouse.S', 'test/mouse.js', 'mouseProbe'],
    ['test/midi.S', 'test/midi.js', 'midiProbe'],
    ['test/gamepad.S', 'test/gamepad.js', 'padProbe'],
    ['test/audio.S', 'test/audio.js', 'audioProbe'],
    ['test/door-api.S', 'test/door-api-probe.js', 'apiProbe'],
  ]) {
    const file = fileURLToPath(new URL('../' + input, import.meta.url));
    const obj = join(tmp, 'api.o'), com = join(tmp, 'api.com');
    execFileSync('as', ['--32', '-I', fileURLToPath(new URL('../src/', import.meta.url)),
      '-I', fileURLToPath(new URL('../examples/sdk/', import.meta.url)), file, '-o', obj]);
    execFileSync('ld', ['-m', 'elf_i386', '-Ttext=0x100', '--oformat=binary', '-e', 'start', obj, '-o', com]);
    const bytes = readFileSync(com);
    const source = '// Generated from ' + input + ' by scripts/door-api-build.mjs\n' +
      'export const ' + name + " = Buffer.from('" + bytes.toString('base64') + "', 'base64');\n";
    const path = new URL('../' + output, import.meta.url);
    if (process.argv.includes('--check')) {
      if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== source)
        throw Error('Run node scripts/door-api-build.mjs to regenerate ' + output);
    } else writeFileSync(path, source);
    console.log(output, bytes.length, 'bytes');
  }
} finally {
  rmSync(tmp, {recursive:true, force:true});
}

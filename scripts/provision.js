import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { asset, checked } from '../src/assets.js';

const root = fileURLToPath(new URL('../', import.meta.url));
function step(label, command, args) {
  const result = spawnSync(command, args, {
    cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'inherit', 'pipe']
  });
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw Error(label + ' ' + result.error.message);
  if (result.status !== 0) {
    const lines = (result.stderr || '').trim().split(/\r?\n/);
    const reason = lines.find(line => /Error:|fatal:|not found|permission denied|curl:|checksum|failed|ENOENT/i.test(line));
    throw Error(label + ' ' + (reason || 'failed with ' + (result.signal || result.status)));
  }
}

function provision() {
  let from = process.env.TAF_DOS_SOURCE_DIR;
  if (!from) {
    try {
      for (const file of ['boot.img', 'HIMEMX.EXE']) checked(file, asset(file));
      from = fileURLToPath(new URL('../assets/', import.meta.url));
    } catch {
      // No verified local pair. Fall through to the source build.
    }
  }
  if (!from) {
    if (process.platform !== 'linux' || process.arch !== 'x64')
      throw Error('Set TAF_DOS_SOURCE_DIR to the compiled system folder. See docs/build.md.');
    from = 'assets/source';
    step('build', 'bash', ['scripts/build-freedos.sh', from]);
  }
  step('setup', process.execPath, ['scripts/setup.js', '--from', from]);
  step('preboot', process.execPath, ['scripts/preboot.js']);
}

try { provision(); }
catch (error) {
  console.error('\nTAF-DOS ' + error.message.split(/\r?\n/)[0].slice(0, 280));
  process.exitCode = 1;
}

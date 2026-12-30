import { createHash } from 'node:crypto';
import { sourceHashes } from './source-hashes.js';
import { readFileSync } from 'node:fs';

export const assets = new URL('../assets/', import.meta.url);
export const legacyHashes = {
  'HIMEMX.EXE': 'abd7a5f5cae2a3a34e577e20097076062dd9177bb754058b35d754537d32fbbd',
  'boot.img': '552f7cbb0625960c050a3e682a4d2121cc2ffdfa9dc9d592ccd49edf179333dc',
  'seabios.bin': '73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98',
  'vgabios.bin': 'a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880',
};
export const hashes = {...legacyHashes,...sourceHashes};
export function checked(name, bytes, expected = hashes[name]) {
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error('Unexpected checksum for ' + name);
  return bytes;
}
export function asset(name) {
  const bytes = readFileSync(new URL(name, assets));
  // Explicit compatibility install is permitted. Never accept arbitrary images.
  if (sourceHashes[name] && createHash('sha256').update(bytes).digest('hex') === legacyHashes[name])
    return bytes;
  return checked(name,bytes);
}

// Select one matched system pair. Interrupted upgrades must not silently mix
// the compatibility image with the locally compiled extended memory driver.
export function systemAssets({xms=false,maintenance=false}={}) {
  const image=asset('boot.img');
  const legacy=createHash('sha256').update(image).digest('hex')===legacyHashes['boot.img'];
  if (maintenance && legacy) throw Error('Source-built DOS required for maintenance');
  const drivers={};
  if (xms) {
    const name='HIMEMX.EXE';
    drivers[name]=checked(name,readFileSync(new URL(name,assets)),(legacy?legacyHashes:hashes)[name]);
  }
  return {image,drivers};
}

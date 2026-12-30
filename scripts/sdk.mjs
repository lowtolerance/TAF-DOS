// Unpack a fixed, reviewed list into a new directory. No guest boot, compiler
// or network access is needed to obtain the development kit.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tafSys} from '../src/taf-sys.js';
import {apiDriver} from '../src/door-api-driver.js';
import {sdkDemo} from '../examples/sdk/demo.js';

export function exportSdk(directory) {
  if (typeof directory!=='string' || !directory.trim()) throw Error('Expected a new directory');
  const entries=new Map([['TAF.SYS',tafSys],['TAFAPI.COM',apiDriver],['TAF.COM',sdkDemo]]);
  for (const name of ['TAF.INC','TAF.H','TAF.PAS','TAF.BI','TAF.BAS','DEMO.S','DEMO.C','DEMO.PAS','DEMO.BAS']) {
    const text=readFileSync(new URL('../examples/sdk/'+name,import.meta.url),'utf8');
    entries.set(name,Buffer.from(text.replace(/\r?\n/g,'\r\n')));
  }
  entries.set('README.TXT',readFileSync(new URL('../examples/sdk/README.TXT',import.meta.url),'utf8').replace(/\r?\n/g,'\r\n'));
  mkdirSync(directory,{mode:0o700});
  for (const [name,bytes] of entries) writeFileSync(join(directory,name),bytes,{flag:'wx',mode:0o600});
  return [...entries.keys()];
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length!==3) throw Error('Usage: node scripts/sdk.mjs NEW_DIRECTORY');
  console.log('Exported',exportSdk(process.argv[2]).join(' '));
}

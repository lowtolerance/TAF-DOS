// Local operator console, one dedicated private store per installation.
// A BBS must bind its own authenticated owner and generation through the API.
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {reviewWin31Media,inspectWin31,startTafDos,startWin31} from '../src/index.js';
import {runWin31Terminal} from './win31-terminal.mjs';

const usage=[
  'D16 / Windows 3.1 compatibility study',
  '  npm run win31 -- probe',
  '  npm run win31 -- check MEDIA [MEDIA ...]',
  '  npm run win31 -- setup STORE MEDIA [MEDIA ...]',
  '  npm run win31 -- desktop|notepad|reopen|dos|status STORE',
  'Use your own licensed setup media and a dedicated private store.',
  'The probe runs FreeDOS only. F12 stops the guest.'
].join('\n');

async function probe() {
  const {win31Probe}=await import('../test/win31-probe.js');
  const directory=mkdtempSync(join(tmpdir(),'taf-d16-check-'));
  try {
    writeFileSync(join(directory,'PROBE.COM'),win31Probe,{flag:'wx',mode:0o600});
    await runWin31Terminal(onFrame=>startTafDos({directory,command:'PROBE.COM',display:'vga',
      onFrame,xms:true,memsize:16,idleKeys:false,fps:30,virtualDisk:{mode:'scratch'}}));
    console.log('FreeDOS probe completed. Windows was not run.');
  } finally {rmSync(directory,{recursive:true,force:true,maxRetries:5});}
}

async function main([action,...args]) {
  if (!action || action==='--help') {console.log(usage);return;}
  if (action==='probe' && !args.length) return probe();
  if (action==='check') {console.log(JSON.stringify(reviewWin31Media(args)));return;}
  const [root,...media]=args;
  const setup=action==='setup';
  if (!root?.trim() || (setup ? !media.length : media.length>0) ||
      !['setup','desktop','notepad','reopen','dos','status'].includes(action))
    throw Error('Invalid arguments. Run npm run win31 -- --help');
  const scope={root:resolve(root),owner:1,generation:'offline-1'};
  if (action!=='status') await runWin31Terminal(onFrame=>startWin31({
    ...scope,action,media:setup?media:undefined,onFrame
  }));
  console.log(JSON.stringify(inspectWin31(scope)));
}
try {await main(process.argv.slice(2));}
catch (error) {
  console.error(String(error.message).replace(/[^ -~]/g,'?'));
  process.exitCode=1;
}

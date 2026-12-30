import {dirname,resolve} from 'node:path';
import {lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {createDosCatalog,packDosPackage,inspectDosPackage} from '../src/index.js';
import {readDosPackage} from '../src/catalog.js';

const usage=`node scripts/catalog.mjs
  pack DESCRIPTOR.json OUTPUT.tafdos
  inspect PACKAGE
  discover ROOT SOURCE_DIRECTORY
  list ROOT [SEARCH]
  browse ROOT
  plan ROOT PACKAGE
  install ROOT PACKAGE REVIEW_ID
  rollback ROOT APP_ID [REVIEW_ID]
  remove ROOT APP_ID [REVIEW_ID]`;

async function run([command,path,arg,review,...rest]) {
  if (!command || command==='--help') return console.log(usage);
  if (!path || rest.length) throw Error(usage);
  if (command==='pack' && arg && review===undefined) {
    const stat=lstatSync(path);
    if (!stat.isFile() || stat.nlink!==1 || stat.size>1024**2 || !/\.tafdos$/i.test(arg))
      throw Error('Invalid descriptor or output extension');
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path)));
    if (Object.keys(data).sort().join()!=='files,manifest') throw Error('Expected files and manifest');
    const bytes=packDosPackage({directory:dirname(resolve(path)),manifest:data.manifest,files:data.files});
    const info=inspectDosPackage(bytes);
    writeFileSync(arg,bytes,{flag:'wx',mode:0o600});
    return info;
  }
  if (command==='inspect' && arg===undefined) return inspectDosPackage(readDosPackage(path));
  const catalog=createDosCatalog({root:path});
  if (command==='browse' && arg===undefined) {
    const {browseCatalog}=await import('./catalog-ui.mjs');
    await browseCatalog(catalog);
    return;
  }
  if (command==='list' && review===undefined) return catalog.list(arg);
  if (!arg) throw Error(usage);
  if (command==='discover' && review===undefined) return catalog.discover(arg);
  if (command==='plan' && review===undefined) return catalog.plan(readDosPackage(arg));
  if (command==='install' && review) return catalog.install(readDosPackage(arg),review);
  if (command==='rollback') return review===undefined ? catalog.planRollback(arg) : catalog.rollback(arg,review);
  if (command==='remove') return review===undefined ? catalog.planRemove(arg) : catalog.remove(arg,review);
  throw Error(usage);
}

try {
  const result=await run(process.argv.slice(2));
  if (result!==undefined) console.log(JSON.stringify(result,null,2));
} catch (error) {
  const message=String(error.message);
  console.error(message===usage ? usage : message.replace(/[^ -~]/g,'?').slice(0,256));
  process.exitCode=1;
}

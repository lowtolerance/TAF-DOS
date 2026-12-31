// Isolated, single-operator workbench. Only CLI-selected trusted code can run.
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createDosCatalog,readDosPackage} from '../src/catalog.js';
import {inspectDosPackage,profilePackage,packDosPackage} from '../src/package.js';
import {validateEnhancement} from '../src/enhancement.js';
import {demoPackages} from './catalog-demo.mjs';
import {beacon} from './designer/beacon.mjs';
import {capture,preview} from './designer/preview.mjs';
import {assistant} from './designer/assist.mjs';

export async function launchDesigner({file,probe,taf18,model}={}) {
  if (model && !taf18) throw Error('Provide the TAF 1.8 checkout with --taf18');
  const ai=taf18?await assistant(taf18,model):null;
  const root=mkdtempSync(join(tmpdir(),'taf-design-'));
  const token=randomUUID();
  const server=createServer(handle);
  let guest,latest,frozen,serial=0,origin,bytes,manifest,error,timer;
  async function close() {
    clearTimeout(timer);
    ai?.close();
    server.close();
    server.closeAllConnections();
    guest?.kill();
    await guest?.done;
    rmSync(root,{recursive:true,force:true,maxRetries:5});
  }
  try {
    if (probe) {
      writeFileSync(join(root,'VIDEO.COM'),beacon());
      bytes=packDosPackage({directory:root,files:['VIDEO.COM'],manifest:{
        schema:1,id:'lab.video',title:'Beacon Point',description:'A lighthouse overlooks a sailboat crossing the bay at dusk.',
        author:'TAF-DOS',version:'1.0.0',entry:'VIDEO.COM',display:'vga',storage:'scratch'}});
    } else bytes=file?readDosPackage(resolve(file)):demoPackages()[0].bytes;
    manifest=inspectDosPackage(bytes).manifest;
    if (manifest.display!=='vga'||manifest.storage!=='scratch'||manifest.grants.length)
      throw Error('Choose a trusted VGA scratch package without grants');
    const catalog=createDosCatalog({root:join(root,'catalog')});
    const app=catalog.install(bytes,catalog.plan(bytes).reviewId);
    guest=catalog.launch(manifest.id,{expected:app.sha256,onFrame:f=>{
      latest=f;
    }});
    guest.done.then(e=>{error=e?'Guest stopped':'DOS program exited';});
    timer=setTimeout(()=>guest.kill(),30*60*1000);
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    origin='http://127.0.0.1:'+server.address().port;
    return {url:origin+'/#'+token,close};
  } catch(e){await close();throw e;}

  async function handle(req,res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    function send(body,type='application/json') {
      res.setHeader('Content-Type',type);
      res.end(type==='application/json'?JSON.stringify(body):body);
    }
    try {
      if ('http://'+req.headers.host!==origin) throw Error('Invalid host');
      if (req.method==='GET' && ['/','/editor.js'].includes(req.url)) {
        const js=req.url!=='/';
        return send(readFileSync(new URL(js?'./designer/editor.js':'./designer/index.html',import.meta.url)),
          js?'text/javascript':'text/html; charset=utf-8');
      }
      if (req.method!=='POST'||req.headers.origin!==origin||req.headers['x-designer']!==token)
        throw Error('Open the printed local URL');
      let size=0;
      const chunks=[];
      for await (const chunk of req) {
        if ((size+=chunk.length)>262144) throw Error('Request too large');
        chunks.push(chunk);
      }
      const data=JSON.parse(Buffer.concat(chunks).toString());
      switch (req.url) {
        case '/capture': {
          if (!latest || (probe && !latest.indices) || (!frozen && manifest.id==='harbor.run' && !file && !Buffer.from(latest.bytes??[]).includes('SIGNAL RUN'))) return send({waiting:!error,error});
          const result=capture(latest);
          ai?.clear();
          frozen=latest;
          return send({...result,serial:++serial,manifest,ai:!!ai,error});
        }
        case '/key':
          if (error) throw Error(error);
          if (typeof data.key!=='string'||!/^([ -~]|up|down|left|right|enter|escape|tab|backspace|f[1-9]|f1[0-2])$/.test(data.key))
            throw Error('Use a single key');
          guest.key(data.key);
          return send({ok:true});
      }
      if (!frozen || data.serial!==serial) throw Error('Capture again before editing');
      switch(req.url) {
        case '/preview': return send(preview(frozen,data));
        case '/check': return send(validateEnhancement(data.profile));
        case '/inspect': if (ai) return send(ai.inspect(frozen,data.box)); break;
        case '/suggest': if (ai) return send(await ai.suggest(data.id)); break;
        case '/export': return send(profilePackage(bytes,data.profile,data.version),'application/octet-stream');
      }
      throw Error('Unsupported operation');
    } catch(e){res.statusCode=400;send({error:e.message});}
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {values}=parseArgs({options:{file:{type:'string'},probe:{type:'boolean'},
    taf18:{type:'string'},model:{type:'string'}}});
  const studio=await launchDesigner(values);
  console.log('Open this private address locally. Ctrl+C closes the designer.\n'+studio.url);
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,studio.close);
}

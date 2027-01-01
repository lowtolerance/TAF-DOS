import {learnPixels} from './designer/pixel-font.mjs';
import {localFonts} from './designer/atlas.mjs';
import {observer,automaticProfile,programPackage} from './designer/automatic.mjs';
import {bindProportional,inferInks} from './designer/proportional.mjs';
import {watch,watchScene,tideScene,surfScene,stormScene,driftScene,veilScene,blinkScene,confirmScene} from './designer/watch.mjs';
import {bindBitmap} from './designer/ocr.mjs';
import {detectFields} from './designer/recognize.mjs';
import {generate} from './designer/generate.mjs';
// Isolated, single-operator workbench. Only CLI-selected trusted code can run.
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {createDosCatalog,readDosPackage} from '../src/catalog.js';
import {devicePackage,unpackDosPackage,profilePackage,packDosPackage} from '../src/package.js';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';
import {demoPackages,patrol} from './catalog-demo.mjs';
import {beacon} from './designer/beacon.mjs';
import {capture,preview} from './designer/preview.mjs';
import {assistant} from './designer/assist.mjs';

export async function launchDesigner({file,program,mouse,joystick,probe,hud,ocr,adaptive,joined,storm,drift,veil,blink,change,confirm,taf18,model}={}) {
  if (model && !taf18) throw Error('Provide the TAF 1.8 checkout with --taf18');
  const ai=taf18?await assistant(taf18,model):null;
  const root=mkdtempSync(join(tmpdir(),'taf-design-'));
  const samples=[],recent=[];
  let fonts=[],pixelFont;
  const study=observer(samples);
  let frozenSequence=[];
  const token=randomUUID();
  const server=createServer(handle);
  let initialDeadline,lastChange;
  let guest,latest,frozen,serial=0,origin,bytes,manifest,error,timer;
  async function close() {
    clearTimeout(timer);
    samples.length=0;
    ai?.close();
    server.close();
    server.closeAllConnections();
    guest?.kill();
    await guest?.done;
    rmSync(root,{recursive:true,force:true,maxRetries:5});
  }
  try {
    if(program) bytes=programPackage(program);
    else if (ocr || adaptive || joined || storm || drift || veil || blink || change || confirm) {
      if(confirm) adaptive='joined';
      else if(change) adaptive='change';
      else if(blink) adaptive='blink';
      else if(veil) adaptive='veil';
      else if(drift) adaptive='drift';
      else if(storm) adaptive='storm';
      else if(joined) adaptive='joined';
      writeFileSync(join(root,'WATCH.COM'),watch(adaptive));
      bytes=packDosPackage({directory:root,files:['WATCH.COM'],manifest:{
        schema:1,id:confirm?'lab.confirm':change?'lab.change':blink?'lab.blink':veil?'lab.veil':drift?'lab.drift':storm?'lab.storm':joined?'lab.surf':adaptive?'lab.tide':'lab.watch',title:confirm?'Surf Watch':change?'Change Watch':blink?'Blink Watch':veil?'Veil Watch':drift?'Drift Watch':storm?'Storm Watch':joined?'Surf Watch':adaptive?'Tide Watch':'Coast Watch',description:'Read changing bitmap instruments.',
        author:'TAF-DOS',version:'1.0.0',entry:'WATCH.COM',display:'vga',storage:'scratch',
        enhancement:{version:1,scenes:[confirm?confirmScene:change?{...blinkScene,title:'Change Watch'}:blink?blinkScene:veil?veilScene:drift?driftScene:storm?stormScene:joined?surfScene:adaptive?tideScene:watchScene]}}});
    } else if (probe) {
      writeFileSync(join(root,'VIDEO.COM'),beacon(hud));
      bytes=packDosPackage({directory:root,files:['VIDEO.COM'],manifest:{
        schema:1,id:'lab.video',title:'Beacon Point',description:'A lighthouse overlooks a sailboat crossing the bay at dusk.',
        author:'TAF-DOS',version:'1.0.0',entry:'VIDEO.COM',display:'vga',storage:'scratch'}});
    } else if (hud) {
      writeFileSync(join(root,'PATROL.COM'),patrol());
      bytes=packDosPackage({directory:root,files:['PATROL.COM'],manifest:{
        schema:1,id:'lab.patrol',title:'Harbor Patrol',description:'Watch the readings as the patrol advances.',
        author:'TAF-DOS',version:'1.0.0',entry:'PATROL.COM',display:'vga',storage:'scratch',
        enhancement:{version:1,scenes:[{mode:'text',width:80,height:25,title:'Night patrol',
          description:'Press 1 to advance the patrol.',anchors:[{x:2,y:0,value:'HARBOR PATROL'}]}]}}});
    } else bytes=file?readDosPackage(resolve(file)):demoPackages()[0].bytes;
    if(mouse || joystick) bytes=devicePackage(bytes,{mouse:mouse?readFileSync(mouse):undefined,joystick});
    const source=unpackDosPackage(bytes);
    manifest=source.manifest;
    fonts=localFonts(source.entries);
    if (manifest.display!=='vga'||manifest.storage!=='scratch'||manifest.grants.length)
      throw Error('Choose a trusted VGA scratch package without grants');
    const catalog=createDosCatalog({root:join(root,'catalog')});
    const app=catalog.install(bytes,catalog.plan(bytes).reviewId);
    guest=catalog.launch(manifest.id,{expected:app.sha256,onFrame:f=>{
      const plane=f.mode==='text'?f.bytes:f.indices;
      if(!latest || f.mode!==latest.mode || f.width!==latest.width || f.height!==latest.height ||
         !plane || Buffer.compare(plane,latest.bytes??latest.indices??Buffer.alloc(0))!==0)
        lastChange=performance.now();
      latest=f;
      study.observe(f);
      const time=performance.now();
      if(!f.indices || f.indices.length>1048576) recent.length=0;
      else {
        while(recent.length && (recent.length>=8 || time-recent[0].time>=750)) recent.shift();
        recent.push({time,frame:{mode:f.mode,width:f.width,height:f.height,indices:new Uint8Array(f.indices)}});
      }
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
        case '/begin':
          pixelFont=undefined;
          study.cancel();
          samples.length=0;
          return send({ok:true});
        case '/capture': {
          if (!latest || (probe && !latest.indices)) return send({waiting:!error,error});
          // Imported apps can show BIOS and shell frames before the first
          // scene. Leave unmatched startup menus reachable after a short wait.
          if (!frozen && manifest.enhancement && !error) {
            initialDeadline??=performance.now()+3500;
            if (performance.now()<initialDeadline && !describeFrame(latest,manifest.enhancement))
              return send({waiting:true});
          }
          if(!frozen && !manifest.enhancement && (program || file) && !error) {
            const now=performance.now();
            initialDeadline??=now+3500;
            if(now<initialDeadline && (now-lastChange<350 ||
              (latest.mode==='text' && !latest.bytes.some(b=>b>32 && b<127))))
              return send({waiting:true});
          }
          const result=capture(latest);
          ai?.clear();
          frozen=latest;
          frozenSequence=recent.slice();
          return send({...result,serial:++serial,manifest,ai:!!ai,error});
        }
        case '/device': {
          const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
          const {dx,dy,id}=data;
          if(id==='moveMouse' && [dx,dy].every(v=>Number.isInteger(v)&&Math.abs(v)<=255))
            guest.pointer({dx,dy});
          else if(id==='clickMouse') {
            guest.pointer({left:true});
            await pause(150);
            guest.pointer({});
          } else if(id==='centerPad') guest.gamepad({});
          else if(id==='pressPad') {
            guest.gamepad({buttons:1});
            await pause(650);
            guest.gamepad({});
          } else if(id==='sweepPad') {
            for(const axis of [-1,1,-1,1,0]) {
              guest.gamepad({x:axis,y:axis});
              await pause(250);
            }
          } else throw Error('Invalid device input');
          return send({ok:true});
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
        case '/watch':
          study.start(latest,performance.now(),data.numbers===true);
          return send({count:samples.length});
        case '/finish':
          study.stop();
          return send({count:samples.length});
        case '/learn-inventory': {
          pixelFont=learnPixels(frozen,data,pixelFont);
          return send({count:pixelFont.table.size,h:pixelFont.h,ink:pixelFont.ink,gap:pixelFont.wordGap});
        }
        case '/reset-inventory':
          pixelFont=undefined;
          return send({ok:true});
        case '/draft': return send(automaticProfile(samples,data.inventory,pixelFont?[pixelFont,...fonts]:fonts));
        case '/collect': {
          if (samples.length>=16 || samples.reduce((n,f)=>n+f.width*f.height,0)+frozen.width*frozen.height>8388608)
            throw Error('Capture limit reached. Remove a sample first.');
          if (samples.includes(frozen)) throw Error('Capture a new frame first');
          samples.push(frozen);
          return send({count:samples.length});
        }
        case '/pop':
          samples.pop();
          return send({count:samples.length});
        case '/clear':
          study.cancel();
          samples.length=0;
          return send({count:0});
        case '/adaptive': return send(bindProportional(frozen,data,frozenSequence));
        case '/inks': return send(inferInks(frozen,data.box,samples));
        case '/bitmap': return send(bindBitmap(frozen,data));
        case '/recognize': return send(detectFields(frozen));
        case '/generate': return send(generate(samples));
        case '/recall':
          if (!Number.isInteger(data.index) || !samples[data.index]) throw Error('Sample unavailable');
          ai?.clear();
          frozen=samples[data.index];
          frozenSequence=[];
          return send({...capture(frozen),serial:++serial,manifest,ai:!!ai,error});
        case '/preview': return send(preview(frozen,data,frozenSequence));
        case '/check': return send(validateEnhancement(data.profile));
        case '/inspect': if (ai) return send(ai.inspect(frozen,data.box,data.role===true,data.transcribe===true)); break;
        case '/suggest': if (ai) return send(await ai.suggest(data.id)); break;
        case '/export': return send(profilePackage(bytes,data.profile,data.version),'application/octet-stream');
      }
      throw Error('Unsupported operation');
    } catch(e){res.statusCode=400;send({error:e.message});}
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {values}=parseArgs({options:{mouse:{type:'string'},joystick:{type:'boolean'},program:{type:'string'},file:{type:'string'},probe:{type:'boolean'},hud:{type:'boolean'},ocr:{type:'boolean'},confirm:{type:'boolean'},change:{type:'boolean'},blink:{type:'boolean'},veil:{type:'boolean'},drift:{type:'boolean'},storm:{type:'boolean'},joined:{type:'boolean'},adaptive:{type:'boolean'},
    taf18:{type:'string'},model:{type:'string'}}});
  const studio=await launchDesigner(values);
  console.log('Open this private address locally. Ctrl+C closes the designer.\n'+studio.url);
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,studio.close);
}

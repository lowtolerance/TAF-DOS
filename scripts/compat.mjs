// Short, local D14 diagnostic. Provision the guest and run scripts/preboot.js
// --video first. Each launch uses a new child and a throwaway C: drive.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {startTafDos} from '../src/index.js';
import {idleProgram} from '../test/idle-program.js';
import {modesProbe} from '../test/modes.js';

const {guestView,wire,wireUpdate}=await import('./catalog-ui.mjs');
const now=()=>performance.now();
const round=n=>Math.round(n*100)/100;
const fps=30;
const individual='abcdefghijklmnopqrst', burst='uvwxyz';
const render={text:[],graphics:[]};
function stats(times) {
  assert.ok(times.length);
  const ordered=times.toSorted((a,b)=>a-b);
  const at=q=>round(ordered[Math.ceil(q*ordered.length)-1]);
  return {samples:times.length,p50:at(.5),p95:at(.95),max:at(1)};
}

// Measure through the catalog's 80x25 ANSI 16 row encoder. No socket, terminal
// emulator or physical display contributes to these times.
async function visit(directory,command,{warmBoot=true,idleKeys}={},play) {
  const phases=[], pan={};
  const ansi16Bytes={wholeRows:0,changedCells:0};
  let previous,priorLines;
  let waiting,reason,stopped=false,delivered=0;
  const start=now();
  const guest=startTafDos({directory,command,warmBoot,idleKeys,fps,
    display:'vga',virtualDisk:{mode:'scratch'},onPhase:phase=>phases.push(phase),
    onFrame(frame) {
      const before=now();
      const view=guestView(frame,80,25,pan);
      const delta=wireUpdate(view,previous);
      const at=now();
      render[frame.mode].push(at-before);
      // Compare the same guest frames against the D13 row writer after
      // taking the timestamp, including initial clears and cursor changes.
      const lines=wire(view);
      let rows=previous?'':'\x1b[0m\x1b[2J';
      for (const [y,line] of lines.entries())
        if (line!==priorLines?.[y]) rows+='\x1b['+(y+1)+';1H'+line;
      if (rows || previous?.cursor!==view.cursor)
        ansi16Bytes.wholeRows+=Buffer.byteLength('\x1b[?25l'+rows+'\x1b[0m'+view.cursor);
      ansi16Bytes.changedCells+=Buffer.byteLength(delta);
      previous=view;
      priorLines=lines;
      delivered++;
      if (!waiting) return;
      try {
        assert.doesNotMatch(delta,/\x1b\[[0-9;]*(?:38|48);[25];/);
        const text=lines.join('\n').replace(/\x1b\[[0-9;]*m/g,'');
        if (waiting.match(text,frame)) {
          waiting.resolve({at,frame});
          waiting=undefined;
        }
      } catch(error) {waiting.reject(error);waiting=undefined;}
    }
  });
  const guard=setTimeout(()=>guest.kill(),25000);
  guest.done.then(error=>{
    stopped=true;
    reason=error || 'early exit';
    if (waiting) waiting.reject(Error(command+' waiting for '+waiting.label+': '+reason));
  });
  function wait(label,match,keys=[]) {
    if (stopped) throw Error(command+' before '+label+': '+reason);
    const gate=Promise.withResolvers();
    waiting={...gate,match,label};
    for (const key of keys) guest.key(key);
    return gate.promise;
  }
  try {
    const report=await play({guest,wait,start,count:()=>delivered});
    assert.equal(await guest.done,null,command+' did not exit normally');
    assert.equal(guest.exitCode,0);
    assert.deepEqual(phases,[warmBoot?'resumed':'boot','connected'],
      'Unexpected guest boot path. Run node scripts/preboot.js --video for this revision.');
    return {boot:phases[0],delivered,ansi16Bytes,...(guest.videoStats().indexedFrames?{transfer:guest.videoStats()}:{}),...report};
  } finally {
    clearTimeout(guard);
    guest.kill();
    await guest.done;
  }
}

async function keyboard({guest,wait,start,count},sample) {
  const ready=await wait('poll loop',text=>text.startsWith('READY '));
  const report={readyMs:round(ready.at-start)};
  if (sample) {
    // Exclude boot, dynamic compilation and the driver's initial settling time.
    await sleep(1800);
    const begin=await guest.usage(), from=now(), frames=count();
    await sleep(1200);
    const end=await guest.usage(), elapsed=now()-from;
    assert.equal(begin?.pid,guest.pid);
    assert.equal(end?.pid,guest.pid);
    const cpuUs=end.cpu.user-begin.cpu.user+end.cpu.system-begin.cpu.system;
    report.idle={wallMs:round(elapsed),childCpuMs:round(cpuUs/1000),
      corePercent:round(cpuUs/10/elapsed),frames:count()-frames,rssMiB:round(end.rss/2**20)};
  }
  let expected='READY ';
  const latencies=[];
  for (const key of individual) {
    expected+=key;
    const sent=now();
    const echo=await wait('echo '+key,text=>text.startsWith(expected),[key]);
    latencies.push(echo.at-sent);
  }
  const sent=now();
  const active=await wait('ordered burst',text=>text.startsWith(expected+burst+' ACTIVE'),burst);
  const frames=count();
  await sleep(750);
  const elapsed=now()-active.at, changed=count()-frames;
  assert.ok(changed>=2,'screen stopped updating during active work');
  guest.key('enter');
  return {...report,echoedKeys:individual.length+burst.length,
    firstKeyMs:round(latencies[0]),keyToAnsiMs:stats(latencies),
    burstKeys:burst.length,burstMs:round(active.at-sent),
    active:{frames:changed,wallMs:round(elapsed),fps:round(1000*changed/elapsed)}};
}

async function shell({guest,wait,start}) {
  const prompt=text=>/C:\\>\s*$/i.test(text);
  const ready=await wait('FreeCOM prompt',prompt);
  async function type(line) {
    for (let i=0;i<line.length;i+=4) {
      const prefix=line.slice(0,i+4);
      await wait('FreeCOM echo',text=>text.trimEnd().toLowerCase().endsWith('>'+prefix),line.slice(i,i+4));
    }
  }
  await type('echo copper>note.txt');
  await wait('redirection',prompt,['enter']);
  await type('type note.txt');
  const sent=now();
  const result=await wait('readback',text=>/^copper\s*$/mi.test(text) && prompt(text),['enter']);
  await type('exit');
  guest.key('enter');
  return {promptMs:round(ready.at-start),readbackMs:round(result.at-sent)};
}

async function graphics({guest,wait,start}) {
  const steps=[
    ['cga',320,200,1,0x57ffff],['planar',640,480,4,0xa80000],
    ['mode-x',320,200,1,0x0000a8],['mode-x',320,200,2,0x00a800],
    ['mode-x',320,200,2,0xff00ff],['svga',800,600,9,0x5757ff]
  ];
  const screens=[];
  let prior;
  for (const [layout,width,height,index,rgb] of steps) {
    const sent=screens.length?now():start;
    const {at,frame}=await wait(layout,(_,f)=>f.layout===layout && f.width===width &&
      f.height===height && f.indices?.[0]===index && Buffer.from(f.rgba.subarray(0,3)).readUIntBE(0,3)===rgb,
      screens.length?['enter']:[]);
    assert.equal(frame.indices.length,width*height);
    assert.equal(frame.palette.length,768);
    if (screens.length===4) assert.deepEqual(frame.indices,prior,'palette-only cycle changed indices');
    prior=frame.indices;
    screens.push({layout,width,height,ms:round(at-sent)});
  }
  await wait('CP437 text',text=>text.startsWith('╔'),['enter']);
  guest.key('enter');
  return {screens,returnedToText:true};
}

async function run() {
  // Keep stdout a single JSON record even if a profiling environment is set.
  delete process.env.TAF_DOS_PROFILE;
  const directory=mkdtempSync(join(tmpdir(),'taf-compat-'));
  try {
    writeFileSync(join(directory,'POLL.COM'),idleProgram(individual.length+burst.length));
    writeFileSync(join(directory,'MODES.COM'),modesProbe);
    const cold=await visit(directory,'POLL.COM',{warmBoot:false},ctx=>keyboard(ctx,false));
    const control=await visit(directory,'POLL.COM',{idleKeys:false},ctx=>keyboard(ctx,true));
    const warm=await visit(directory,'POLL.COM',{},ctx=>keyboard(ctx,true));
    const freecom=await visit(directory,'A:\\COMMAND.COM',{},shell);
    const video=await visit(directory,'MODES.COM',{},graphics);
    return {schema:1,platform:process.platform,arch:process.arch,node:process.version,
      requestedFps:fps,cold,control,warm,freecom,video,
      ansi16EncodeMs:{text:stats(render.text),graphics:stats(render.graphics)}};
  } finally {rmSync(directory,{recursive:true,force:true,maxRetries:4});}
}

console.log(JSON.stringify(await run()));

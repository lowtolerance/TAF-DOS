import { serialize } from 'node:v8';
import { workerData,parentPort } from 'node:worker_threads';
import { world } from './world.js';
const request=world(workerData);
const profile=process.env.TAF_DOS_PROFILE==='1';
// Only the first guest can ever read ahead. Before another client (including
// a backup) gets a view, wait for invalidation or the first guest's exit.
let reader, multiple=false;
parentPort.on('message',client=>{
  if (client.id!==0) multiple=true;
  if (!reader) return admit(client);
  const lease=reader;
  if (!lease.waiting.size) {
    lease.port.postMessage({revokeReads:true});
  }
  // An unresponsive guest must not let a new caller bypass revocation.
  // Fail that admission only, keeping the existing game intact.
  const timer=setTimeout(()=>{
    lease.waiting.delete(client);
    client.port.close();
    parentPort.postMessage(client.id);
  },10000);
  lease.waiting.set(client,timer);
});
function releaseReader(port) {
  if (reader?.port!==port) return;
  const {waiting}=reader;
  reader=undefined;
  for (const [client,timer] of waiting) {
    clearTimeout(timer);
    admit(client);
  }
}
function admit({port,id}) {
  try { port.postMessage({files:request.bootFiles()}); }
  catch {
    // A failed flush freezes new admissions without losing live close events.
    port.close();
    parentPort.postMessage(id);
    return;
  }
  let calls=0,ms=0,writes=0;
  port.on('close',()=>{
    if (profile) console.log('broker',id,calls,Math.round(ms),'ms',Math.round(writes),'write ms');
    releaseReader(port);
    request(port,{op:'release'}); parentPort.postMessage(id); });
  port.on('message',m=>{
    if (m.readsRevoked) return releaseReader(port);
    if (multiple || id!==0) m.readAhead=false;
    const start=profile && performance.now();
    let result;
    try {
      const reply=request(port,m);
      if (reply.preview) reader??={port,waiting:new Map()};
      result=serialize(reply);
    }
    catch (error) { result=serialize({error:error.dos||5}); }
    if (profile) {
      const elapsed=performance.now()-start;
      calls++; ms+=elapsed;
      if (m.op==='write') writes+=elapsed;
    }
    port.postMessage(result.length>1024*1024-4?serialize({error:8}):result);
  });
}

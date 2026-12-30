// Keep v86's generated WebAssembly and its lifetime out of Nightline's V8
// process. Only this caller can be lost if the native JIT aborts.
import { Worker, MessageChannel } from 'node:worker_threads';

process.on('disconnect',()=>process.exit(1));
// The broker may still be preparing the initial file list when the first
// measurement arrives. Only launch from the host's configuration message.
process.on('message',message=>{
  if (message.measure) process.send({usage:{pid:process.pid,rss:process.memoryUsage.rss(),cpu:process.cpuUsage()}});
});
process.on('message',function launch(options) {
  if (!options.launch) { if (options.inspect) process.send({screen:null}); return; }
  process.off('message',launch);
  // Only synchronous file and door RPCs need a separate wakeup thread.
  if (!options.shared && !options.apiEnabled) {
    const port={on:process.on.bind(process),once:process.once.bind(process),postMessage:m=>process.send(m)};
    import('./worker.js').then(({run})=>run(options,port)).catch(e=>{
      process.send({failure:e.message},()=>process.exit(1));
    });
    return;
  }
  const {port1,port2}=new MessageChannel();
  const signal=new Int32Array(new SharedArrayBuffer(1024*1024));
  const revoked=options.maintenanceReads ? new Int32Array(new SharedArrayBuffer(4)) : null;
  const rpc={port:port2,signal,revoked};
  const worker=new Worker(new URL('./worker.js',import.meta.url),{
    workerData:{...options,channel:options.shared?rpc:null,apiChannel:options.apiEnabled?rpc:null},
    transferList:[port2],execArgv:[],env:process.env.TZ ? {TZ:process.env.TZ} : {},
  });
  port1.on('message',request=>process.send({request}));
  process.on('message',m=>{
    if (m.measure) return;
    if (m.revokeReads && revoked) {
      // Invalidate even when the VM is inside a synchronous DOS call.
      Atomics.store(revoked,0,1);
      return process.send({readsRevoked:true});
    }
    if (!m.reply) return worker.postMessage(m);
    // redirect.js waits synchronously for exactly one broker response.
    new Uint8Array(signal.buffer,4).set(m.reply);
    Atomics.store(signal,0,m.reply.length);
    Atomics.notify(signal,0);
  });
  worker.on('message',m=>process.send(m));
  let failed=false;
  worker.on('error',e=>{ failed=true; process.send({failure:e.message},()=>process.exit(1)); });
  worker.on('exit',code=>{ if (!failed) process.exit(code); });
});

import {compactFrame} from './frame-transfer.js';
import {openVirtualDisk} from './virtual-disk.js';
import { isAbsolute, relative, sep } from 'node:path';
import { realpathSync, lstatSync } from 'node:fs';
import {sessionState} from './session-state.js';
import { lines, machine, system } from './machine.js';
import { paceSerial } from './idle.js';
import { accelerateOverlayMoves } from './movsw.js';
import { installCalibrationClock } from './pit.js';
import { apiDriver, installDoorApi } from './door-api.js';
import { redirect } from './redirect.js';
import { idleKeysDriver, installKeyIdle } from './idle-keys.js';
// The guest sees a boot floppy and two private in-memory disks. No host
// filesystem mounts, external network, browser terminal or shared writable image.
import { workerData as input, parentPort } from 'node:worker_threads';
import { makeDisk } from './disk.js';
import { extraDisks } from './extras.js';
import { openGame, snapshot } from './storage.js';

if (parentPort) await run(input,parentPort);
// tap is optional and only for a host that runs this in its own process. It receives each
// borrowed frame with the VM, and each FM register write, instead of a serialized frame.
// Read the frame at once and answer with {videoAck:true} on the port.
export async function run(workerData,port,tap) {
  const { tempDrive, resourceDir, fossil, maintenance, xms, channel, directory, drops, command, before, cwd } = workerData;
  const {apiChannel,video,sound,network,idleKeys}=workerData;
  const sysApi=workerData.apiDriver==='sys';
  const {ipxDriver,installIpx}=network?.ipx ? await import('./ipx.js') : {};
  const {installNetwork}=network ? await import('./network-guest.js') : {};
  const {installVideo}=video ? await import('./video.js') : {};
  const {installAudio}=sound ? await import('./audio.js') : {};
  const batch=lines('@echo off','C:', 'cd \\' + cwd.replaceAll('/','\\'),
    'if errorlevel 1 goto bad',
    ...(tempDrive||resourceDir?['set TEMP=E:\\','set TMP=E:\\']:[]),
    ...(resourceDir?['D:\\TAFRO.COM','if errorlevel 1 goto bad']:[]),
    ...(fossil?['A:\\FOSSIL.COM','if errorlevel 1 goto bad']:[]),
    ...(sysApi?['if not exist TAF$ goto bad']:apiChannel?['D:\\TAFAPI.COM','if errorlevel 1 goto bad']:[]),
    ...(ipxDriver?['D:\\TAFIPX.COM','if errorlevel 1 goto bad']:[]),
    ...(idleKeys?['D:\\TAFIDLE.COM','if errorlevel 1 goto bad']:[]),
    ...(sound?['SET BLASTER=A220 I5 D1 H5 P330 T6']:[]),
    ...before, ...(channel?['A:\\TAFSHARE.COM','if errorlevel 1 goto bad']:[]),
    ...(video?['cls','echo TAF-SCREEN>COM2']:[]),
    'call ' + command,'if errorlevel 1 goto bad',
    'echo TAF-OK>COM2','goto end',':bad','echo TAF-FAIL-%ERRORLEVEL%>COM2',':end');
  let game,resources,drop,extras;
  try {
    if (resourceDir) {
      if (!isAbsolute(resourceDir) || !lstatSync(resourceDir).isDirectory()) throw Error('Expected an absolute DOS resource directory');
      const root=realpathSync(directory), source=realpathSync(resourceDir);
      const outside=path=>isAbsolute(path)||path==='..'||path.startsWith('..'+sep);
      if (!outside(relative(root,source)) || !outside(relative(source,root))) throw Error('Overlapping DOS resource and game directories');
      resources=[...snapshot(source).values()];
    }
    const entries=Object.entries(drops).map(([path,data])=>({path,data}));
    if (ipxDriver) entries.push({path:'TAFIPX.COM',data:ipxDriver});
    if (apiChannel && !sysApi) entries.push({path:'TAFAPI.COM',data:apiDriver});
    if (idleKeys) entries.push({path:'TAFIDLE.COM',data:idleKeysDriver});
    entries.push({path:'TAFBOOT.BAT',data:batch});
    drop=makeDisk(entries,{small:true});
    extras=tempDrive||resources ? extraDisks(drop,resources) : null;
    game = workerData.virtualDisk ? openVirtualDisk(directory,workerData.virtualDisk)
      : channel ? {disk:makeDisk(workerData.files)} : openGame(directory, workerData.nodeFiles);
    delete workerData.files;
  }
  catch (error) {
    // Never turn an unsafe tree into a writable native mount on fallback.
    // Keep the port alive until the parent receives the denial and stops us.
    // Throwing here can deliver the worker error ahead of the denial.
    port.ref?.();
    port.postMessage({blocked:true,bootError:error.message});
    await new Promise(()=>{});
  }
  const sys=system(workerData);
  const legacy=workerData.legacyHalt===undefined ? undefined :
    ()=>system({...workerData,idleHalt:workerData.legacyHalt});
  const checkpoint=sessionState(workerData,sys,game.disk,drop,legacy);
  const resume=checkpoint?.image;
  let history=resume?.history??Buffer.alloc(0);
  const {vm,launch,disk,drop:dropDisk,restored}=machine(checkpoint?.legacySystem??sys,game.disk,extras?.disk??drop,{
    resume,
    warm:workerData.warmBoot&&!extras&&!sysApi,readOnlyStart:extras?.readOnlyStart,lowMemory:workerData.lowMemory,
  });

  const metrics=workerData.profile?{wait:0,calls:0,ops:{}}:null;
  let since=performance.now(), usage=process.cpuUsage();
  function report(phase) {
    if (!metrics) return;
    const {user,system}=process.cpuUsage(usage);
    console.log('guest',process.pid,phase,'ms',Math.round(performance.now()-since),
      'cpu',Math.round((user+system)/1000),'rssMiB',Math.round(process.memoryUsage.rss()/1048576),
      'rpcMs',Math.round(metrics.wait),metrics.calls,JSON.stringify(metrics.ops));
    usage=process.cpuUsage();
    since=performance.now();
    metrics.wait=metrics.calls=0;
    metrics.ops={};
  }
  let link, files, restoreClock, pacing, display, disposeAudio, audioPending=0;
  let ready = false, ending = false, output = false, status = '', pending = [];
  function flush() {
    if(checkpoint && pending.length) history=Buffer.concat([history,Buffer.from(pending)]).subarray(-65536);
    if (pending.length) port.postMessage({bytes:Uint8Array.from(pending)});
    pending = [];
  }
  function initialize(){
    if (video) display=installVideo(vm,workerData.fps,frame=>tap?.frame ? tap.frame(frame,vm) : port.postMessage({frame:compactFrame(frame)}));
    if (idleKeys && !checkpoint?.legacySystem) installKeyIdle(vm.v86.cpu,()=>display.quiet());
    if (sound) disposeAudio=installAudio(vm,pcm=>{
      if (audioPending<4) { audioPending++; port.postMessage({audio:pcm}); }
    },undefined,{onFm:tap?.fm});
    if (apiChannel) installDoorApi(vm,apiChannel);
    if (workerData.paceSerial) pacing=paceSerial(vm.v86,undefined,workerData.lowMemory);
    if (workerData.overlayMoves) accelerateOverlayMoves(vm.v86.cpu);
    if (workerData.calibratePit) restoreClock=installCalibrationClock(vm.v86.cpu);
    if (channel) {
      port.postMessage({blocked:true});
      files=redirect(vm,channel,cwd,metrics);
    }
    vm.serial_set_data_set_ready(0,true);
    vm.serial_set_clear_to_send(0,true);
    vm.serial_set_carrier_detect(0,!network?.serial);
    if (network) link=installNetwork(vm,port,network,installIpx);
    ready = true;
    if (!video) link?.start();
    port.postMessage({phase:resume?'restored':restored?'resumed':'boot'});
    if(resume) {
      output=true;
      restoreClock?.();
      if (video) {
        // No launch batch runs on restore. Start a new capture and force a
        // full frame for this terminal, even if the guest is waiting for input.
        port.postMessage({phase:'connected'});
        display.start(history);
      } else port.postMessage({phase:'connected',bytes:history});
    }
  }
  port.on('message', m => {
    if (m.inspect) {
      const screen=(!ready || ending) ? null : display ? display.inspect() :
        vm.screen_adapter?.get_text_screen?.()?.slice(0,60).map(row=>row.slice(0,160).replace(/[\x00-\x1f\x7f-\x9f]/g,' '));
      port.postMessage({screen:screen??null});
      return;
    }
    if (ending && m.videoAck) { display?.handle({videoAck:true}); return; }
    if (!ready || ending) return;
    if (m.net) { link?.receive(m.net);return; }
    if (m.suspend && checkpoint && output) {
      ending=true;
      pacing?.wake(true);
      void (async()=>{
        // Host-held keys, pointer buttons and pad positions belong to this
        // connection. Queue their releases before taking the guest snapshot.
        display?.handle({releaseInput:true});
        await vm.stop();
        display?.stop();
        flush();
        disk.apply();
        dropDisk.apply();
        checkpoint.save(await vm.save_state(),history);
        port.postMessage({suspended:true});
      })().catch(error=>port.postMessage({bootError:error.message,blocked:true}));
      return;
    }
    if (m.audioAck) audioPending=Math.max(0,audioPending-1);
    if (display && output) display.handle(m);
    if (m.drop || m.bytes) pacing?.wake(!!m.drop);
    if (m.drop) { report('connected'); vm.serial_set_carrier_detect(0,false); }
    else if (m.bytes) vm.serial_send_bytes(0,m.bytes);
  });
  vm.add_listener('serial0-output-byte', b => {
    if (video) return;
    if (!output) { report('boot'); restoreClock?.(); port.postMessage({phase:'connected'}); }
    output = true;
    if (!pending.length) { pacing?.output(); setImmediate(flush); }
    pending.push(b);
    if (pending.length >= 4096) flush();
  });

  // COM2 carries the batch file's exit status. COM1 is transparent, including
  // CP437 high bytes and arbitrary caller-visible text that resembles a marker.
  vm.add_listener('serial1-output-byte', b => {
    if (ending) return;
    if (b !== 10) { status = (status + String.fromCharCode(b)).slice(-32); return; }
    const line = status.trim();
    status = '';
    if (video && line==='TAF-SCREEN' && !output) {
      output=true;
      restoreClock?.();
      port.postMessage({phase:'connected'});
      // Video sessions use the history field for the original 8 KiB font.
      // Serial sessions still store their last 64 KiB of terminal output.
      link?.start();
      history=display.start();
      return;
    }
    const failure=/^TAF-FAIL-(.*)$/.exec(line);
    if (line!=='TAF-OK' && !failure) return;
    // Preserve the failure even if a legacy shell cannot expand ERRORLEVEL.
    const code=failure ? Number(failure[1]) : 0;
    const exitCode=Number.isInteger(code) && code>=(failure?1:0) && code<=255 ? code : null;
    ending = true;
    link?.stop();
    setImmediate(() => finish().catch(error=>port.postMessage({bootError:error.message,blocked:true})));
    async function finish() {
      report('exit');
      disposeAudio?.();
      await vm.stop();
      if (display && output && !failure) await display.finish();
      display?.stop();
      flush();
      // Some Usurper boots fail locally before COM1 opens. Never export
      // the guest screen or retry a session that could have published data.
      if (!apiChannel && !sound && !video && !output && files && xms && vm.screen_adapter?.get_text_screen?.().some(
        row=>/^\s*Runtime error 207 at [0-9a-f]{4}:[0-9a-f]{4}\.\s*$/i.test(row))) {
        // Deliver retry eligibility and failure together before worker teardown.
        port.postMessage({early207:!files.touched,bootError:'DOS runtime error 207 before COM1'});
        return;
      }
      if (failure) {
        const reason=exitCode===null ? 'DOS command returned an error' : 'DOS command exited with code '+exitCode;
        port.postMessage({bootError:reason,exitCode,blocked:true});
        return;
      }
      if (!output && !maintenance) throw Error('Door exited without COM1 output');
      // The host must acknowledge the transition to writeback. A startup
      // timeout racing a queued first byte can never publish the guest disk.
      port.once('message', function confirm(m) {
        if (!m.commit) { port.once('message',confirm); return; }
        try { if (!channel) { disk.apply(); game.commit(); } }
        catch(error) { port.postMessage({bootError:error.message,blocked:true}); return; }
        port.postMessage({done:true});
      });
      port.postMessage({saving:true,exitCode});
    }
  });

  await launch(initialize);
}

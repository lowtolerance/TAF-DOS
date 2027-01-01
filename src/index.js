import {expandFrame} from './frame-transfer.js';
import { leaseDisk } from './virtual-disk.js';
export { recoverVirtualDisk } from './virtual-disk.js';
import { connect } from './pool.js';
import { lockFiles } from './locks.js';
export { backupWorld } from './pool.js';
export { recoverWorld } from './shared-journal.js';
import { createApiDispatcher } from './door-api.js';
import {slot} from './session-state.js';
import { fork } from 'node:child_process';
import {bindNetwork} from './network.js';
export {createDosApi} from './sdk.js';
export {createDosCatalog} from './catalog.js';
export {packDosPackage,inspectDosPackage} from './package.js';
export {createDosNetwork} from './network.js';
import {desktopProfile} from './desktop.js';
import {launchWin31} from './win31.js';
export {inspectWin31,reviewWin31Media} from './win31.js';

// Each call owns one VM. Resolve only after the worker has actually exited.
// The caller owns startup and session deadlines, plus the exclusive game slot.
export function startTafDos({
  directory, virtualDisk, checkpoint, network, drops={}, command, nodeFiles, shared=false, onPhase, tempDrive=false, resourceDir,
  lowMemory=false, fossil=false, maintenance=false, warmBoot=false, files=100, buffers=20,
  idleHalt, xms=false, calibratePit=false, overlayMoves=false, paceSerial=false, maintenanceReads=false,
  cwd='', before=[], memsize=16, doorApi, apiDriver='com', display='serial', fps=15, includeFont=false, paddedVesa=false, dacOnly=false, baselineWasm=false, onFrame, sound=false, onAudio,
  idleKeys,
}, onData=()=>{}) {
  // Defaulted callers may resume the original driverless D9-D13 image.
  const legacyHalt=idleKeys===true ? undefined : idleHalt===undefined ? 1 : idleHalt;
  if (idleHalt===undefined) idleHalt=3;
  if (idleKeys===undefined) idleKeys=display==='vga' && !sound;
  if (!Number.isInteger(memsize) || memsize < 1 || memsize > 64) throw Error('Expected 1–64 MiB of guest RAM');
  const video=display==='vga', dispatchApi=createApiDispatcher(doorApi,()=>({
    network:link?.active ? link.profile : undefined,display,apiDriver,sound,fossil,
  }));
  if (apiDriver!=='com' && (apiDriver!=='sys' || !doorApi)) throw Error('Invalid DOS API driver');
  if ((!video && display!=='serial') || (video && typeof onFrame!=='function') ||
      (sound && typeof onAudio!=='function') || (maintenance && (video || sound || doorApi)) || (idleKeys===true && !video))
    throw Error('Invalid DOS device profile');
  const switches=[includeFont,paddedVesa,dacOnly,baselineWasm,idleKeys,maintenanceReads,sound,warmBoot,fossil,maintenance,tempDrive,lowMemory,shared,xms,calibratePit,overlayMoves,paceSerial];
  if (typeof directory!=='string' || !directory.trim() || !Array.isArray(before) ||
      typeof cwd!=='string' || typeof command!=='string' || !command.trim() ||
      before.some(s=>typeof s!=='string') || !switches.every(b=>typeof b==='boolean') ||
      typeof onData!=='function' || (onPhase!=null && typeof onPhase!=='function'))
    throw Error('Invalid DOS launch profile');
  if ([cwd,command,...before].some(s => /[^\x20-\x7e]/.test(s))) throw Error('Expected ASCII DOS command');
  if (shared && nodeFiles) throw Error('Choose shared or nodeFiles');
  for (const [n,min,max] of [[fps,1,30],[files,20,240],[buffers,5,99],[idleHalt,0,3]]) {
    if (!Number.isInteger(n) || n<min || n>max) throw Error('Invalid DOS memory or idle settings');
  }
  if (maintenance && (shared || nodeFiles || fossil || Object.keys(drops).length)) throw Error('Maintenance requires a private offline game');
  if (resourceDir!==undefined && (typeof resourceDir!=='string' || !resourceDir.trim())) throw Error('Invalid resource directory');
  const scoped=slot({directory,checkpoint,virtualDisk,shared,nodeFiles,maintenance,display,sound,doorApi,tempDrive,resourceDir});
  const videoTotals={indexedFrames:0,compactFrames:0,savedBytes:0,originalBytes:0};
  let connected=false, suspended=false, suspending=false;
  const lock = virtualDisk!==undefined
    ? leaseDisk(directory,virtualDisk,{shared,nodeFiles,maintenance,checkpoint,resourceDir})
    : shared ? connect(directory) : scoped ? lockFiles(directory,['TAFVM.LCK']) : nodeFiles && lockFiles(directory,nodeFiles);
  let link, worker, measurement, inspection, exitCode=null, ready=false;
  try {
    link=bindNetwork(network,{video,checkpoint,maintenance},send,()=>{
      if (!killed && !saving && !ok) {
        blocked=killed=true;
        error='DOS UART queue overflow';
        worker.kill('SIGKILL');
      }
    });
    worker = fork(new URL('./guest.js',import.meta.url),[],{
      serialization:'advanced',execArgv:lowMemory||baselineWasm?['--liftoff-only']:[],env:process.env.TZ ? {TZ:process.env.TZ} : {},stdio:['ignore',process.env.TAF_DOS_PROFILE==='1'?'inherit':'ignore','inherit','ipc'],
    });
  } catch (e) { link?.close(); lock?.release(); throw e; }
  function send(m) {
    if (worker.connected) worker.send(m,e=>{ if (e) worker.kill('SIGKILL'); });
  }
  let error = 'TAF-DOS stopped unexpectedly', ok = false, saving = false, killed = false, blocked = false, early207 = false;
  const done = new Promise(resolve => {
    const launch=entries=>send({
      launch:true, network:link?.profile, virtualDisk:lock?.profile, checkpoint, apiEnabled:!!doorApi, apiDriver, idleKeys, video, fps, includeFont, paddedVesa, dacOnly, sound, profile:process.env.TAF_DOS_PROFILE==='1', files:entries, fossil, tempDrive, resourceDir,
      lowMemory, maintenance, warmBoot, handles:files, buffers, idleHalt, legacyHalt, xms, calibratePit,
      overlayMoves, paceSerial, maintenanceReads, shared, directory, drops, command, nodeFiles, cwd, before, memsize,
    });
    if (shared) {
      const {port}=lock.channel;
      port.on('message',message=>{
        if (message.revokeReads) send({revokeReads:true});
        else if (message.files) launch(message.files);
        else send({reply:message});
      });
      port.once('close',()=>{
        if (worker.connected) {
          blocked=true;
          error='DOS file service offline';
          worker.kill('SIGKILL');
        }
      });
    }
    worker.on('message', m => {
      if (m.net) {
        if (!killed && !saving && !ok) link?.receive(m.net);
        return;
      }
      if (Object.hasOwn(m,'screen')) {
        inspection?.resolve(m.screen);
        inspection=undefined;
        return;
      }
      if (m.usage) {
        measurement?.resolve(m.usage);
        measurement=undefined;
        return;
      }
      if (shared && m.readsRevoked) return lock.channel.port.postMessage({readsRevoked:true});
      if (m.blocked || m.request) blocked=true;
      if (m.request && Object.hasOwn(m.request,'doorApi')) {
        if (!killed && !saving && !ok) send({reply:dispatchApi(m.request.doorApi)});
        return;
      }
      if (m.request) return lock.channel.port.postMessage(m.request);
      if (m.failure) error=m.failure;
      if (killed) return;
      if (Number.isInteger(m.exitCode)) exitCode=m.exitCode;
      if (m.phase || m.bytes || m.frame || m.audio) {
        try {
          if (m.frame && video) {
            const frame=expandFrame(m.frame);
            if (frame.indices) {
              videoTotals.indexedFrames++;
              videoTotals.originalBytes+=frame.indices.length+frame.palette.length+frame.rgba.length;
              if (!m.frame.rgba) {
                videoTotals.compactFrames++;
                videoTotals.savedBytes+=frame.rgba.length;
              }
            }
            onFrame(frame);
            send({videoAck:true});
          }
          if (m.audio && sound) { onAudio(Buffer.from(m.audio)); send({audioAck:true}); }
          if (m.phase) { ready=true; if(m.phase==='connected') connected=true; onPhase?.(m.phase); }
          if (m.bytes) onData(Buffer.from(m.bytes));
        } catch {
          blocked = killed = true;
          error='Door terminal unavailable';
          worker.kill('SIGKILL');
        }
        return;
      }
      if (m.suspended) { suspended=true; ok=true; worker.kill('SIGKILL'); return; }
      if (m.bootError) {
        early207 = m.early207;
        error = m.bootError;
        killed = true;
        worker.kill('SIGKILL');
      }
      else if (m.saving) {
        saving = true;
        send({commit:true});
      }
      else if (m.done) { ok = true; worker.kill('SIGKILL'); }
    });
    worker.on('error', e => { error = e.message; });
    worker.once('close', async (code,signal) => {
      link?.close();
      inspection?.resolve(null);
      measurement?.resolve(null);
      measurement=undefined;
      if (signal && !killed && !ok) {
        blocked=true;
        error='TAF-DOS guest stopped by '+signal;
      }
      await lock?.release();
      resolve(ok ? null : error);
    });
    if (!shared) launch();
  });
  return {
    get suspended(){return suspended;},
    suspend(){
      if(!scoped||!connected||killed||ok||saving||suspending)return false;
      suspending=true;
      send({suspend:true});
      return true;
    },
    done, get pid(){return worker.pid;}, get exitCode(){return exitCode;},
    get early207() { return early207; }, get blocked() { return blocked; },
    inspect() {
      // The launcher may still be importing the CPU worker. An unanswered
      // early request would prevent every later inspection on this guest.
      if (!ready || !worker.connected || killed || ok || saving) return Promise.resolve(null);
      if (!inspection) {
        inspection=Promise.withResolvers();
        send({inspect:true});
      }
      return inspection.promise;
    },
    key(name,options={}) {
      if (video && !suspending && typeof name==='string' && name.length<=32)
        send({key:{name,shift:!!options.shift,ctrl:!!options.ctrl,alt:!!options.alt,down:options.down}});
    },
    pointer({dx=0,dy=0,left=false,middle=false,right=false,wheel=0}) {
      if (video && !suspending && [dx,dy,wheel].every(Number.isFinite))
        send({pointer:{dx,dy,left:!!left,middle:!!middle,right:!!right,wheel}});
    },
    gamepad({connected=true,x=0,y=0,buttons=0}={}) {
      if (video && !suspending && typeof connected==='boolean' && [x,y].every(n=>Number.isFinite(n) && Math.abs(n)<=1) &&
          Number.isInteger(buttons) && buttons>=0 && buttons<=15)
        send({gamepad:{connected,x,y,buttons}});
    },
    releaseInput() {
      if (video) send({releaseInput:true});
    },
    videoStats() { return {...videoTotals}; },
    setFPS(value) {
      if (video && Number.isInteger(value) && value>=1 && value<=30) send({fps:value});
    },
    usage() {
      if (!worker.connected || killed || ok) return Promise.resolve(null);
      if (!measurement) {
        measurement=Promise.withResolvers();
        send({measure:true});
      }
      return measurement.promise;
    },
    write: bytes => {if(!suspending && !link?.profile.serial)send({bytes});},
    drop: () => {link?.close(); send({drop:true});},
    kill() {
      // Never interrupt the local two-rename swap. The VM has already stopped.
      if (!saving) { killed = true; worker.kill('SIGKILL'); }
    },
  };
}

// Call with an exclusive, offline copy. Only a zero exit can publish that copy.
export async function runMaintenance({timeoutMs=45*60000,...profile}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>2147483647)
    throw Error('Invalid maintenance time limit');
  const job=startTafDos({...profile,maintenance:true});
  let expired=false;
  const timer=setTimeout(()=>{expired=true;job.kill();},timeoutMs);
  try {
    const error=await job.done;
    if (expired) throw Error('DOS maintenance timed out');
    if (error) throw Object.assign(Error(error),{exitCode:job.exitCode});
  } finally { clearTimeout(timer); }
}

// Use a dedicated authenticated private drive and the normal TAF-VGA path.
export function startTafDesktop(options) {
  const guest=startTafDos(desktopProfile(options));
  const key=guest.key;
  // Keep the advertised session keys functional even on a minimal host.
  // Hosts that consume these locally may call suspend() / kill() directly.
  guest.key=(name,mods={})=>{
    if (typeof name==='string' && /^f1[12]$/i.test(name)) {
      if (mods.down===false) return;
      return name.endsWith('1') ? guest.suspend() : guest.kill();
    }
    return key(name,mods);
  };
  return guest;
}

// D16 keeps licensed setup media and private saves outside the host catalog.
export function startWin31(options) {return launchWin31(startTafDos,options);}
export {contrastFrame,describeFrame,focusFrame,validateEnhancement} from './enhancement.js';
export {hudRows} from './hud.js';

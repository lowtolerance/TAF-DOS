import { protectExtras } from './extras.js';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { V86 } from 'v86';
import { asset, assets, systemAssets } from './assets.js';
import { makeFloppy } from './floppy.js';
import { makeDisk } from './disk.js';
import { driver } from './redirect.js';
import { fossilDriver } from './fossil.js';
import { tafSys } from './taf-sys.js';
import { wait } from './wait.js';
import { DiskOverlay } from './overlay.js';

export const lines = (...rows) => Buffer.from(rows.join('\r\n') + '\r\n','ascii');
const image = name => ({buffer:Uint8Array.from(asset(name)).buffer});
export function system({apiDriver='com',xms=false,maintenance=false,video=false,memsize=16,handles=100,buffers=20,idleHalt=1}={}) {
  const {image,drivers}=systemAssets({xms,maintenance});
  const sysApi=apiDriver==='sys';
  const boot=makeFloppy(image,{
    ...(sysApi?{'TAF.SYS':tafSys}:{}),
    ...drivers,
    'TAFSHARE.COM':driver,'FOSSIL.COM':fossilDriver,'TAFWAIT.COM':wait,
    'FDCONFIG.SYS':lines('!SWITCHES=/F','!LASTDRIVE=Z','!FILES='+handles,'!BUFFERS='+buffers,'!IDLEHALT='+idleHalt,
      ...(xms?['DEVICE=A:\\HIMEMX.EXE']:[]),...(sysApi?['DEVICE=A:\\TAF.SYS']:[]),
      'SHELL=A:\\COMMAND.COM /E:2048 /P=A:\\FDAUTO.BAT'),
    'FDAUTO.BAT':lines('@echo off','A:\\TAFWAIT.COM','D:\\TAFBOOT.BAT'),
  });
  // A restored v86 image contains a fixed-size video aperture. Keep existing
  // serial images and checkpoint IDs intact, never restore them into SVGA.
  const vgaMemory=video ? 8*1024**2 : 262144;
  const profile=video ? '-vram'+vgaMemory : '';
  const id=createHash('sha256').update('v86-0.5.530-disk2-'+memsize+profile).update(boot)
    .update(asset('seabios.bin')).update(asset('vgabios.bin')).digest('hex');
  return {boot,memsize,vgaMemory,id,path:new URL('clean-'+id+'.deflate',assets)};
}

function clock() {
  const now=new Date(), year=now.getFullYear();
  return [1,year&255,year>>8,now.getDate(),now.getMonth()+1,
    now.getMinutes(),now.getHours(),Math.floor(now.getMilliseconds()/10),now.getSeconds()];
}
function decode(path){
  const data=readFileSync(path);
  const body=data.subarray(32);
  if(!createHash('sha256').update(body).digest().equals(data.subarray(0,32))) throw Error('Damaged DOS checkpoint');
  return inflateRawSync(body,{maxOutputLength:96*1024**2});
}

export function machine(sys,c,d,{warm=false,resume,capture,readOnlyStart,lowMemory=false}={}) {
  const vm = new V86({
    wasm_path:fileURLToPath(new URL('v86.wasm',import.meta.resolve('v86'))),
    bios:image('seabios.bin'),vga_bios:image('vgabios.bin'),
    fda:{buffer:sys.boot.buffer},hda:{buffer:c.buffer},hdb:{buffer:d.buffer},
    boot_order:0x321,fastboot:true,boot_menu:false,memory_size:sys.memsize*1024**2,
    disable_jit:lowMemory,disable_keyboard:true,vga_memory_size:sys.vgaMemory,net_device:{type:'none'},disable_mouse:true,disable_speaker:true,
    acpi:false,uart1:true,autostart:false,
  });
  const disk=new DiskOverlay(c), drop=new DiskOverlay(d);
  if(readOnlyStart!=null) protectExtras(drop,readOnlyStart);
  // Inflate while v86 compiles its WebAssembly module. Only a disposable
  // clean boot image may fall back to cold boot. Never lose a caller save.
  let bytes=resume?.bytes;
  if(!bytes && warm && existsSync(sys.path)) {
    try { bytes=decode(sys.path); } catch { /* cold boot */ }
  }
  const restored=!!bytes;
  const launch=async init=>{
    await new Promise(resolve=>vm.add_listener('emulator-loaded',resolve));
    const cpu=vm.v86.cpu, ide=cpu.devices.ide.primary;
    if (ide.master.buffer.buffer!==c.buffer || ide.slave.buffer.buffer!==d.buffer)
      throw Error('Unexpected v86 IDE layout');
    ide.master.buffer=disk;
    ide.slave.buffer=drop;
    let time,started=false;
    cpu.io.register_read(0x506,{},()=>{
      if(capture) {
        if(!started) {started=true;setImmediate(capture);}
        return 0;
      }
      return (time??=clock()).shift()??0;
    });
    if(restored) {
      await vm.restore_state(bytes.byteOffset===0 && bytes.byteLength===bytes.buffer.byteLength ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
      bytes=undefined;
      if(resume)resume.bytes=undefined;
      cpu.devices.rtc.rtc_time=cpu.devices.rtc.last_update=Date.now();
    }
    cpu.devices.fdc.drives[0].read_only=true;
    resume?.claim();
    init();
    await vm.run();
  };
  return {vm,launch,disk,drop,restored};
}

// Only this operator-side routine writes clean boot images. Both hard disks are
// newly formatted and empty. No caller, game directory or command is accepted.
export async function preboot({xms=false,video=false,memsize=16,handles=100,buffers=20,idleHalt=1}={}) {
  if(typeof video!=="boolean")throw Error("Invalid video option");
  if(typeof xms!=="boolean")throw Error("Invalid XMS option");
  if(!Number.isInteger(memsize)||memsize<1||memsize>64) throw Error('Invalid RAM');
  for(const [n,min,max] of [[handles,20,240],[buffers,5,99],[idleHalt,0,3]])
    if(!Number.isInteger(n)||n<min||n>max)throw Error('Invalid DOS boot profile');
  const sys=system({xms,video,memsize,handles,buffers,idleHalt}), gate=Promise.withResolvers();
  const {vm,launch}=machine(sys,makeDisk([]),makeDisk([],{small:true}),{capture:gate.resolve});
  const timer=setTimeout(()=>gate.reject(Error('Checkpoint timed out')),30000);
  try {
    await launch(()=>{});
    await gate.promise;
    await vm.stop();
    const bytes=deflateRawSync(new Uint8Array(await vm.save_state()),{level:1});
    const tmp=new URL(sys.path.href+'.'+process.pid+'.tmp');
    writeFileSync(tmp,Buffer.concat([createHash('sha256').update(bytes).digest(),bytes]),{mode:0o600,flag:'wx'});
    renameSync(tmp,sys.path);
    return sys.id;
  } finally {
    clearTimeout(timer);
    await vm.destroy();
  }
}

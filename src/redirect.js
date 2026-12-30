// Built from redirect.S with GNU binutils
export const driver = Buffer.from('b82135cd21891e32018c063401b82f35cd21891e36018c063801ba3a01b82f25cd21ba5401b82125cd21ba2000b80031cd2100000000000000003d001075105589e5528cca3956045a5d7603b0ffcf2eff2e36019c84e4740f80fc39725580fc6c775080fc4b744b9d665066529c1e0660b4629c2eff1e320153b42f9c2eff1e32010653b4199c2eff1e3201508cd0660fb7c066c1e004660fb7d46601d0ba040566efec83c40884c061071f740b9d83c408cf9d2eff2e32019d665a66582eff2e3201','hex');
import { deserialize } from 'node:v8';
import { posix } from 'node:path';
import { randomBytes } from 'node:crypto';

const stamp=t=>[(t.getHours()<<11)|(t.getMinutes()<<5)|(t.getSeconds()>>1),
  ((t.getFullYear()-1980)<<9)|((t.getMonth()+1)<<5)|t.getDate()];
const pair=(hi,lo)=>hi*65536+lo;

export function redirect(vm,{port,signal,revoked},cwd,metrics) {
  const cpu=vm.v86.cpu;
  const processes=new Map(), searches=new Map();
  // C: has one DOS working directory per guest. A: and D: remain private.
  cwd=posix.resolve('/',cwd.toUpperCase().replaceAll('\\','/')).slice(1);
  let handled=0;
  let touched=false;
  // One small readable open at a time. Never cache across another RPC,
  // including locks, duplicate handles, writes, closes or inherited opens.
  let preview;
  const permitted=()=>revoked && !Atomics.load(revoked,0);
  function rpc(message) {
    preview=undefined;
    // An early startup retry is safe only before any possible mutation.
    // Treat unknown operations and even attempted writes as irreversible.
    if (!touched && !['read','seek','close','release','stat','list','lock','unlock','dup','commit'].includes(message.op)
        && !(message.op==='open' && !message.create && (message.action===undefined || message.action===1)) && !(message.op==='time' && !message.time))
      touched=true;
    Atomics.store(signal,0,0);
    const start=metrics && performance.now();
    port.postMessage(message);
    // A delayed notify for the preceding call can arrive after we have
    // reset the slot. Only a published length means this reply is ready.
    const deadline=Date.now()+10000;
    let size;
    while (!(size=Atomics.load(signal,0))) {
      const left=deadline-Date.now();
      if (left<=0) throw Error('DOS file service timeout');
      Atomics.wait(signal,0,0,left);
    }
    if (metrics) {
      metrics.calls++;
      metrics.wait+=performance.now()-start;
      metrics.ops[message.op]=(metrics.ops[message.op]||0)+1;
    }
    const reply=deserialize(Buffer.from(new Uint8Array(signal.buffer,4,size)));
    if (reply.error) throw reply.error;
    return reply;
  }
  function dispatch(address) {
    handled=0;
    const mem=Buffer.from(cpu.mem8.buffer,cpu.mem8.byteOffset,cpu.mem8.length);
    if (address<0 || address+44>mem.length) return;
    // Stack layout from redirect.S, including the interrupted flags.
    const get=i=>mem.readUInt16LE(address+i*2);
    const set=(i,v)=>mem.writeUInt16LE(v&65535,address+i*2);
    const drive=get(0)&255,dta=get(2)*16+get(1),psp=get(3);
    const di=get(4),si=get(5),bx=get(8),dx=get(9),cx=get(10),ax=get(11);
    const es=get(12)*16,ds=get(13)*16,fn=ax>>8,al=ax&255;
    function path(ptr) {
      const end=ptr+mem.subarray(ptr,ptr+128).indexOf(0);
      if (end<ptr || end-ptr>127) throw 3;
      let s=mem.toString('latin1',ptr,end).toUpperCase().replaceAll('\\','/');
      if (s[1]===':' ? s[0]!=='C' : drive!==2) return;
      s=s.replace(/^C:/,'');
      if (/^(CON|NUL|PRN|AUX|COM\d|LPT\d|CLOCK\$)([.:]|$)/.test(posix.basename(s))) return;
      return posix.resolve('/',cwd.toUpperCase(),s).slice(1);
    }
    const ok=(result=0)=>{set(11,result);set(21,get(21)&~1);handled=1;};
    const call=(op,args={})=>rpc({op,psp,id:bx,...args});
    // FreeCOM closes stdin/stdout and expects open() to reuse the lowest
    // free descriptor. Reserve redirected standard entries in the DOS Job
    // File Table so a subsequent private DOS open cannot steal the number.
    const base=psp*16;
    if (base+0x38>mem.length) return;
    const table=mem.readUInt16LE(base+0x36)*16+mem.readUInt16LE(base+0x34);
    const count=mem.readUInt16LE(base+0x32);
    const inTable=id=>table>=0x100 && id<count && table+id<mem.length;
    const standard=id=>id<=2 && inTable(id);
    const tag=(id,open)=>{
      if (inTable(id) && mem[table+id]===(open?0xff:0xfe)) mem[table+id]=open?0xfe:0xff;
    };
    try {
      if (fn===0x4c || fn===0) {
        call('release');
        for (const id of processes.get(psp)?.keys()??[]) tag(id,false);
        processes.delete(psp);
        for (const [ptr,state] of searches) if (state.psp===psp) searches.delete(ptr);
        return;
      }
      let handles=processes.get(psp);
      if (!handles) {
        if (processes.size>=128) throw 4;
        const parent=mem.readUInt16LE(psp*16+0x16);
        handles=new Map();
        processes.set(psp,handles);
        // Materialize inherited open descriptions only when the new program
        // starts making DOS calls. Its parent is suspended during DOS EXEC.
        for (const [id,description] of processes.get(parent)??[]) {
          if (!description.inherit || parent===psp) continue;
          call('dup',{psp:parent,id,child:psp,newId:id});
          handles.set(id,description);
          tag(id,true);
        }
      }
      const available=()=>{
        for (let id=0;id<=2;id++) if (standard(id) && mem[table+id]===0xff && !handles.has(id)) return id;
        for (let id=100;id<=249;id++)
          if (!handles.has(id) && (!inTable(id) || mem[table+id]===0xff)) return id;
        throw 4;
      };
      if (fn===0x47 && ((dx&255)===3 || (!(dx&255) && drive===2))) {
        const name=cwd.replaceAll('/','\\');
        if (name.length>63) throw 3;
        vm.write_memory(Buffer.from(name+'\0','ascii'),ds+si);
        return ok(0x100);
      }
      if (fn===0x5a) {
        // Create a uniquely named file in the shared folder, and append its
        // name to the caller's path. DOS reserves 13 bytes there for it.
        const start=ds+dx, dir=path(start);
        if (dir===undefined) return;
        const end=start+mem.subarray(start,start+128).indexOf(0);
        const slash=end>start && !/[\\/:]/.test(String.fromCharCode(mem[end-1])) ? '\\' : '';
        // The returned name must fit the same 127-byte path reader used
        // for reopen/rename. Never create an unreachable entry.
        if (end-start+slash.length+8>127 ||
            end+slash.length+13>mem.length || dx+end-start+slash.length+13>0x10000) throw 3;
        if (cx & ~0x20) throw 5; // Broker files support the archive attribute only.
        const id=available();
        for (let attempt=0;;attempt++) {
          const name=randomBytes(4).toString('hex').toUpperCase();
          try { call('open',{key:dir?dir+'/'+name:name,id,mode:2,create:2}); }
          catch (e) { if (e!==80 || attempt>=15) throw e; continue; }
          handles.set(id,{inherit:true,pos:0});
          tag(id,true);
          vm.write_memory(Buffer.from(slash+name+'\0','ascii'),end);
          return ok(id);
        }
      }
      if ([0x39,0x3a,0x3b,0x3c,0x3d,0x5b,0x41,0x43,0x56,0x4e,0x6c].includes(fn)) {
        const key=path(ds+(fn===0x6c?si:dx));
        if (fn===0x4e) searches.delete(dta);
        if (key===undefined) return;
        if (fn===0x3b) {
          if (key.length>63) throw 3;
          if (key) {
            try { if (!(call('stat',{key}).attr&16)) throw 3; }
            catch (e) { throw e===2 ? 3 : e; }
          }
          cwd=key;
          return ok();
        }
        if (!key) return;
        if (fn===0x39) { call('mkdir',{key}); return ok(); }
        if (fn===0x3a) {
          if (key===cwd || cwd.startsWith(key+'/')) throw 16;
          call('rmdir',{key}); return ok();
        }
        if (fn===0x41) { call('remove',{key}); return ok(); }
        if (fn===0x56) {
          const data=path(es+di);
          if (!data) throw 17;
          call('rename',{key,data}); return ok();
        }
        if (fn===0x43) {
          if (al!==0) throw 5;
          set(10,call('stat',{key}).attr);return ok();
        }
        if (fn===0x4e) {
          const pattern=posix.basename(key).replace(/\.\*$/,'*').replace(/\*+/g,'*');
          if (pattern.length>12) throw 18;
          const regex=new RegExp('^'+pattern.split('').map(c=>c==='*'?'.*':c==='?'?'.':/[A-Z0-9]/.test(c)?c:'\\'+c).join('')+'$');
          const name=/^[A-Z0-9_.-]+$/.test(pattern)?pattern:undefined;
          const rows=call('list',{key:posix.dirname(key),name}).filter(r=>(!r.dir || cx&16)&&regex.test(r.name));
          if (searches.size>=32) searches.delete(searches.keys().next().value);
          searches.set(dta,{psp,rows});
        } else {
          const mode=fn===0x3d ? al : fn===0x6c ? bx&255 : 2;
          if (fn===0x6c && al!==0) throw 1;
          if (!(mode&3) && /\.(BAT|EXE|COM)$/.test(key) && (fn===0x3d || (fn===0x6c && dx===1))) return;
          const id=available();
          const result=call('open',{key,id,mode,create:fn===0x3d||fn===0x6c?0:fn===0x5b?2:1,
            action:fn===0x6c?dx:undefined,readAhead:!!permitted() && (mode&7)!==1});
          if (fn===0x6c) set(10,result.status);
          handles.set(id,{inherit:!(mode&128),pos:0});
          if (result.preview) preview={description:handles.get(id),bytes:result.preview};
          tag(id,true);
          return ok(id);
        }
      }
      if (fn===0x4e || fn===0x4f) {
        const state=searches.get(dta);
        if (state?.psp!==psp) return;
        const rows=state.rows;
        const row=rows.shift();
        if (!row) throw 18;
        const [time,date]=stamp(row.time);
        if (dta+43>mem.length) throw 5;
        mem.fill(0,dta+21,dta+43);
        mem[dta+21]=row.dir?16:32;
        mem.writeUInt16LE(time,dta+22);mem.writeUInt16LE(date,dta+24);
        mem.writeUInt32LE(row.size,dta+26);
        mem.write(row.name,dta+30,12,'ascii');
        return ok();
      }
      if (!handles.has(bx)) {
        if (fn===0x46 && handles.has(cx)) {
          call('close',{id:cx}); handles.delete(cx); tag(cx,false);
        }
        return;
      }
      // A description is private to one VM, shared by dup and DOS EXEC.
      // Fold SET/CUR into the next transfer. Only the broker knows the live
      // length, file contents, peer locks and whether a write can commit.
      const description=handles.get(bx);
      switch(fn) {
        case 0x3e:
          call('close');handles.delete(bx);tag(bx,false);return ok();
        case 0x3f: {
          if (preview?.description===description && permitted()) {
            const bytes=preview.bytes.subarray(description.pos,description.pos+cx);
            vm.write_memory(bytes,ds+dx);
            description.pos+=bytes.length;
            return ok(bytes.length);
          }
          const r=call('read',{offset:description.pos,length:cx});
          description.pos+=r.length;
          vm.write_memory(r.data,ds+dx);return ok(r.length);
        }
        case 0x40: {
          const data=Uint8Array.from(mem.subarray(ds+dx,ds+dx+cx));
          const r=call('write',{offset:description.pos,length:cx,data});
          description.pos+=r.length;
          return ok(r.length);
        }
        case 0x42: {
          const start=pair(cx,dx)|0;
          if (al>2) throw 1;
          const pos=al!==2 ? (al?description.pos:0)+start
            : preview?.description===description && permitted() ? preview.bytes.length+start
            : call('seek',{origin:al,start}).pos;
          if (pos<0 || pos>0xffffffff) throw 1;
          description.pos=pos;
          set(9,pos>>>16);return ok(pos);
        }
        case 0x44:
          if (al) throw 1;
          set(9,2);return ok();
        case 0x45: case 0x46: {
          const id=fn===0x45 ? available() : cx;
          // Keep local and redirected handle namespaces disjoint.
          if ((id<100 || id>249) && !(standard(id) && (handles.has(id)||mem[table+id]===0xff))) throw 6;
          if (inTable(id) && !handles.has(id) && mem[table+id]!==0xff) throw 6;
          call('dup',{newId:id});
          handles.set(id,handles.get(bx));
          tag(id,true);
          return ok(id);
        }
        case 0x57: {
          const time=al?new Date(1980+(dx>>9),((dx>>5)&15)-1,dx&31,cx>>11,(cx>>5)&63,(cx&31)*2):null;
          const [t,d]=stamp(call('time',{time}).time);
          set(10,t);set(9,d);return ok();
        }
        case 0x5c:
          if (al>1) throw 1;
          call(al?'unlock':'lock',{start:pair(cx,dx),length:pair(si,di)});return ok();
        case 0x68: case 0x6a: call('commit');return ok();
      }
    } catch (e) {
      if (typeof e!=='number') throw e;
      set(11,e);set(21,get(21)|1);handled=1;
    }
  }
  cpu.io.register_write(0x504,{},undefined,undefined,dispatch);
  cpu.io.register_read(0x504,{},()=>handled);
  return {get touched(){return touched;}};
}

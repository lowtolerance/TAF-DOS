// One explicit, in-process switch per group of trusted guests. Only the
// host can bind an address. Tokens and callbacks never enter guest IPC.
import { createModem, serviceLine } from './modem.js';

const ports=new WeakMap();
const id=n=>Number.isSafeInteger(n) && n>0 && n<0xffffffff;
const digits=s=>typeof s==='string' && /^[0-9]{1,16}$/.test(s);
const broadcast=0xffffffffffff;
const fail=()=>{throw Error('Invalid DOS network profile');};

export function createDosNetwork({network=1,limit=16}={}) {
  if (!id(network) || !Number.isInteger(limit) || limit<2 || limit>32) fail();
  const nodes=new Map(), numbers=new Map();
  let closed=false;
  const counters={packets:0,delivered:0,dropped:0,serialBytes:0};
  function port({node,ipx=false,serial,peer,number,...other}={}) {
    if (closed || Object.keys(other).length || !id(node) || typeof ipx!=='boolean' ||
        (!serial && !ipx) || ![undefined,'cable','modem'].includes(serial) ||
        (serial==='cable' ? !id(peer)||peer===node : peer!==undefined) ||
        (serial==='modem' ? !digits(number) : number!==undefined)) fail();
    const token=Object.freeze({});
    ports.set(token,{serial,bind});
    return token;

    function bind(post,overflow) {
      if (closed || nodes.size>=limit || nodes.has(node) || (number && numbers.has(number)))
        throw Error('DOS network address unavailable');
      let active=false,detached=false,pending=0,tokens=128,last=performance.now();
      function emit(message) {
        if (!active) return false;
        // Datagram loss is allowed. A UART cannot silently lose a byte.
        if (pending>=64 || (message.packet && pending>=48)) {
          if (!message.packet) overflow();
          return false;
        }
        pending++;
        post({net:message});
        return true;
      }
      const line=number ? createModem({emit,lookup:key=>numbers.get(key),node}) : null;
      const self={node,ipx,peer,emit,close,get active(){return active;}};
      nodes.set(node,self);
      if (line) numbers.set(number,line);
      function cable() {
        const other=nodes.get(peer);
        return other?.peer===node && other.active ? other : null;
      }
      function route(bytes) {
        // Charge before parsing or fan-out, and stamp identity a second time
        // here. Workers never select a different source or another switch.
        const now=performance.now();
        tokens=Math.min(128,tokens+(now-last)*0.256);
        last=now;
        if (tokens<1 || !(bytes instanceof Uint8Array) || bytes.length<30 || bytes.length>576)
          return counters.dropped++;
        tokens--;
        const p=Buffer.from(bytes);
        const net=p.readUInt32BE(6), dest=p.readUIntBE(10,6);
        if ((net!==0 && net!==network) || p.readUInt16BE(2)!==p.length ||
            !p.readUInt16BE(16) || !p.readUInt16BE(28)) return counters.dropped++;
        p.writeUInt16BE(65535); p[4]=0;
        p.writeUInt32BE(network,6); p.writeUInt32BE(network,18); p.writeUIntBE(node,22,6);
        counters.packets++;
        let sent=0;
        for (const target of nodes.values()) {
          if (target.ipx && (dest===broadcast ? target!==self : dest===target.node) &&
              target.emit({packet:p})) sent++;
        }
        counters.delivered+=sent;
        if (!sent) counters.dropped++;
      }
      function receive(m) {
        // The operator can revoke a port while its VM is still booting.
        if (detached) {
          if (m.ready) post({net:{offline:true}});
          return;
        }
        if (m.ack) { if (pending) pending--; return; }
        if (m.ready && !active) {
          active=true;
          if (line) line.ready();
          if (peer) {
            const other=cable();
            emit({carrier:!!other});
            other?.emit({carrier:true});
          }
          return;
        }
        if (!active) return;
        if (ipx && m.packet) route(m.packet);
        else if (line && m.dtr===false) line.drop();
        else if (serial && m.bytes instanceof Uint8Array && m.bytes.length<=2048) {
          counters.serialBytes+=m.bytes.length;
          if (line) line.input(m.bytes);
          else cable()?.emit({bytes:Buffer.from(m.bytes)});
        }
        post({net:{ack:true}});
      }
      function close() {
        if (detached) return;
        detached=true;
        nodes.delete(node);
        if (number) numbers.delete(number);
        if (active && peer) cable()?.emit({carrier:false});
        if (active) emit({offline:true});
        active=false;
        line?.close();
      }
      return {profile:{node,network,ipx,serial},get active(){return active;},receive,close};
    }
  }
  function listen(number,accept) {
    if (closed || !digits(number) || typeof accept!=='function' || numbers.has(number) || numbers.size>=64)
      throw Error('Invalid or busy DOS modem number');
    const service=serviceLine(accept);
    numbers.set(number,service);
    return ()=>{
      if (numbers.get(number)!==service) return;
      numbers.delete(number);
      service.close();
    };
  }
  return Object.freeze({port,listen,
    stats:()=>({...counters,nodes:nodes.size}),
    close(){
      closed=true;
      for (const client of nodes.values()) client.close();
      for (const service of numbers.values()) service.close();
      numbers.clear();
    },
  });
}

export function bindNetwork(token,{video,checkpoint,maintenance},post,overflow) {
  if (token===undefined) return;
  const spec=ports.get(token);
  if (!spec || checkpoint || maintenance || (spec.serial && !video)) fail();
  const link=spec.bind(post,overflow);
  ports.delete(token);
  return link;
}

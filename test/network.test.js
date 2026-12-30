import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createDosNetwork,startTafDos} from '../src/index.js';
import {bindNetwork} from '../src/network.js';
import {installNetwork} from '../src/network-guest.js';

function join(lan,spec) {
  const events=[];
  const port=bindNetwork(lan.port(spec),{video:true},({net})=>{
    if (net.ack) return;
    events.push(net);
    port.receive({ack:true});
  },assert.fail);
  port.receive({ready:true});
  return {events,port,write:data=>port.receive({bytes:Buffer.from(data,'latin1')}),
    read:()=>Buffer.concat(events.splice(0).map(e=>e.bytes??Buffer.alloc(0))).toString('latin1')};
}
const phone=node=>({node,serial:'modem',number:String(node)});
const cable=(node,peer)=>({node,peer,serial:'cable'});

test('ports are host-issued, single-use, exclusive and incompatible with serial consoles or checkpoints',()=>{
  const lan=createDosNetwork({limit:2});
  for (const config of [{node:1},{node:0,ipx:true},cable(1,1),{...phone(1),number:'example.com'},
    {...phone(1),address:'private'},{node:1,ipx:'true'}]) assert.throws(()=>lan.port(config));
  const token=lan.port(phone(1));
  for (const opts of [{},{video:true,maintenance:true},{video:true,checkpoint:{}}])
    assert.throws(()=>bindNetwork(token,opts),/profile/);
  assert.throws(()=>startTafDos({directory:'.',command:'a',network:{}}),/profile/);
  const port=bindNetwork(token,{video:true},assert.fail,assert.fail);
  assert.throws(()=>bindNetwork(token,{video:true}),/profile/);
  assert.throws(()=>join(lan,phone(1)),/unavailable/);
  assert.throws(()=>join(lan,{...phone(2),number:'1'}),/unavailable/);
  join(lan,phone(2));
  assert.throws(()=>join(lan,phone(3)),/unavailable/);
  port.close();
  join(lan,phone(1));
  lan.close();
  assert.throws(()=>lan.port(phone(3)));
  assert.equal(lan.stats().nodes,0);
});

test('cable requires a reciprocal peer, sends detached bytes and drops DCD on disconnect',()=>{
  const lan=createDosNetwork(),a=join(lan,cable(1,2));
  const wrong=join(lan,cable(2,3));
  a.write('x');
  assert.equal(wrong.read(),'');
  wrong.port.close();
  const b=join(lan,cable(2,1));
  assert.equal(a.events.at(-1).carrier,true);
  const data=Buffer.from([255,0,27]);
  b.port.receive({bytes:data});
  data.fill(0);
  assert.equal(a.read(),'\xff\0\x1b');
  b.port.close();
  assert.equal(a.events.at(-1).carrier,false);
  const next=join(lan,cable(2,1));
  b.write('old');
  assert.equal(a.read(),'');
  assert.equal(next.read(),'');
  lan.close();
});

test('Hayes dialing, DTR, busy line, autoanswer, backspace and peer loss',()=>{
  const lan=createDosNetwork();
  const a=join(lan,phone(1)),b=join(lan,phone(2)),c=join(lan,phone(3));
  a.write('ATE1\b0\rATDT192.0.2.1\rATDT99\r');
  assert.match(a.read(),/OK\r\n\r\nERROR\r\n\r\nNO CARRIER/);
  a.write('atd');a.write('t2\r');
  assert.ok(b.events.some(e=>e.ring));
  assert.match(b.read(),/RING/);
  c.write('ATD2\r');
  assert.match(c.read(),/BUSY/);
  b.write('ata\r');
  assert.match(a.read(),/CONNECT 38400/);
  assert.match(b.read(),/CONNECT 38400/);
  a.write('bytes+++ATH\r');
  assert.equal(b.read(),'bytes+++ATH\r');
  b.port.receive({dtr:false});
  assert.match(a.read(),/NO CARRIER/);
  b.write('ATS0=1\r');b.read();
  a.write('ATDP2\r');
  assert.match(a.read(),/CONNECT 38400/);
  assert.match(b.read(),/RING[\s\S]*CONNECT/);
  a.port.close();
  assert.match(b.read(),/NO CARRIER/);
  lan.close();
});

test('a guarded escape supports online return, BBS teardown and invalidates old callbacks',async t=>{
  const lan=createDosNetwork();
  t.after(()=>lan.close());
  const calls=[];
  const unlisten=lan.listen('100',call=>{
    calls.push(call);
    call.write(Buffer.from('Hello!\r\n'));
    return bytes=>call.write(bytes);
  });
  const a=join(lan,phone(1));
  a.write('ATE0\rATDT100\r');
  assert.match(a.read(),/CONNECT 38400\r\nHello!/);
  await wait(1050);
  a.write('+');a.write('++');
  await wait(1050);
  assert.match(a.read(),/OK/);
  a.write('ATO\r');
  assert.match(a.read(),/CONNECT/);
  a.write('\xff\0');
  assert.equal(a.read(),'\xff\0');
  a.port.receive({dtr:false});
  assert.equal(calls[0].signal.aborted,true);
  a.write('ATD100\r');
  assert.equal(calls[0].write(Buffer.of(1)),false);
  calls[0].hangup();
  assert.equal(calls[1].signal.aborted,false);
  unlisten();
  assert.equal(calls[1].signal.aborted,true);
  assert.equal(lan.stats().nodes,1);
});

test('IPX stamps source addresses, rejects foreign networks and never crosses separate rooms',()=>{
  const lan=createDosNetwork(), other=createDosNetwork();
  const add=(room,node)=>join(room,{node,ipx:true});
  const a=add(lan,1),b=add(lan,2),c=add(lan,3),x=add(other,2);
  const packet=Buffer.alloc(32,0xaa);
  packet.writeUInt16BE(32,2);
  packet.writeUInt32BE(0,6);
  packet.writeUIntBE(2,10,6);
  a.port.receive({packet});
  const p=b.events[0].packet;
  assert.equal(p.readUInt32BE(6),1);
  assert.equal(p.readUInt32BE(18),1);
  assert.equal(p.readUIntBE(22,6),1);
  assert.equal(c.events.length,0);
  packet.fill(255,10,16);
  a.port.receive({packet});
  packet.writeUInt32BE(2,6);
  a.port.receive({packet});
  a.port.receive({packet:packet.subarray(1)});
  assert.equal(x.events.length,0);
  assert.equal(c.events.length,1);
  assert.equal(b.events.length,2);
  assert.equal(a.events.length,0);
  assert.equal(lan.stats().dropped,2);
  other.close();lan.close();
});

test('per-worker credits cap unacknowledged sends and unread COM1 bytes',()=>{
  const listeners={},messages=[];
  const uart0={input:[]};
  const vm={v86:{cpu:{devices:{uart0}}},add_listener:(name,f)=>listeners[name]=f,
    serial_set_carrier_detect(){},serial_send_bytes(n,b){uart0.input.push(...b);}};
  const g=installNetwork(vm,{postMessage:m=>messages.push(m)},{serial:'cable'});
  g.start();
  for(let n=0;n<65537;n++) listeners['serial0-output-byte'](0);
  g.stop();
  assert.equal(messages.filter(m=>m.net?.bytes).length,32);
  assert.match(messages.at(-1).bootError,/overflow/);
  const rx=installNetwork(vm,{postMessage:m=>messages.push(m)},{serial:'cable'});
  rx.start();
  for(let n=0;n<33;n++) rx.receive({bytes:Buffer.alloc(2048)});
  assert.equal(uart0.input.length,65536);
  assert.match(messages.at(-1).bootError,/overflow/);
});

test('closing a room during boot denies late ready and never reconnects stale tokens',()=>{
  const lan=createDosNetwork();
  const events=[];
  const port=bindNetwork(lan.port(phone(1)),{video:true},m=>events.push(m.net),assert.fail);
  const revoked=lan.port(phone(2));
  lan.close();
  port.receive({ready:true});
  assert.deepEqual(events,[{offline:true}]);
  assert.throws(()=>bindNetwork(revoked,{video:true}),/unavailable/);
  assert.equal(lan.stats().nodes,0);
});

test('one silent receiver cannot grow the host queue or block other IPX destinations',()=>{
  const lan=createDosNetwork();
  let n=0;
  bindNetwork(lan.port({node:2,ipx:true}),{},m=>{if (m.net.packet) n++;},assert.fail).receive({ready:true});
  const a=join(lan,{node:1,ipx:true}),b=join(lan,{node:3,ipx:true});
  const packet=Buffer.alloc(30,255);
  packet.writeUInt16BE(30,2);packet.writeUInt32BE(0,6);
  for(let i=0;i<60;i++) a.port.receive({packet});
  assert.equal(n,48);
  assert.equal(b.events.length,60);
  lan.close();
});

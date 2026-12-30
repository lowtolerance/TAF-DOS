import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paceSerial } from '../src/idle.js';

test('only repeated quiet modem polling yields and input or DCD wakes immediately',async()=>{
  let time=0;
  const calls=[];
  const read=()=>128, port={read8:read}, schedule=(ms,n)=>calls.push([ms,n]);
  const machine={cpu:{io:{ports:{0x3fe:port}}},yield:schedule,
    next_tick:ms=>calls.push(['wake',ms]),yield_callback:n=>calls.push(['timer',n])};
  const pacing=paceSerial(machine,()=>time);
  const poll=(n,ms=0)=>{
    for(let i=0;i<8;i++) assert.equal(port.read8(0x3fe),128);
    machine.yield(ms,n);
  };
  poll(1);
  pacing.output();
  poll(2);
  time=500;
  machine.yield(0,3);
  poll(4,5);
  poll(5);
  assert.deepEqual(calls,[[0,1],[0,2],[0,3],[5,4]]);
  pacing.wake();
  poll(6);
  time=900;
  poll(7);
  pacing.wake(true);
  assert.equal(machine.yield,schedule);
  assert.equal(port.read8,read);
  await new Promise(r=>setTimeout(r,60));
  assert.deepEqual(calls.slice(4),[['wake',0],[0,6],['wake',0]]);
});

test('line status polling sleeps progressively and pending data aborts backoff',()=>{
  const called=[];
  let time=0,value=0x60;
  const read=()=>value, line={read8:read};
  const machine={cpu:{io:{ports:{0x3fe:{read8:()=>128},0x3fd:line}}},
    yield:(ms,i)=>called.push(i),next_tick:()=>called.push('wake'),yield_callback:()=>{}};
  const pace=paceSerial(machine,()=>time);
  pace.output();
  const cycle=i=>{for(let k=0;k<5;k++) line.read8(0x3fd);machine.yield(0,i);};
  time=400;
  cycle(1);
  pace.wake();
  time=950;
  value=0x61;
  cycle(2);
  pace.wake(true);
  assert.deepEqual(called,['wake',2]);
  assert.equal(line.read8,read);
});

test('interpreter mode backs off quiet polling early and cancels pending timers on data or hangup',()=>{
  const calls=[];
  let time=0;
  const modem={read8:()=>128};
  const machine={cpu:{io:{ports:{0x3fe:modem}}},yield:()=>calls.push('active'),
    next_tick:()=>calls.push('wake'),yield_callback:()=>calls.push('timer')};
  const pacing=paceSerial(machine,()=>time,true);
  const poll=()=>{
    for(let k=0;k<8;k++) modem.read8(0x3fe);
    machine.yield(0,1);
  };
  poll();
  pacing.output();
  time=30;
  poll();
  pacing.wake();
  poll();
  time=90;
  poll();
  pacing.wake(true);
  poll();
  assert.deepEqual(calls,['active','wake','active','wake','active']);
});

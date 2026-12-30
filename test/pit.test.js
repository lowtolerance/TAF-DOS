import test from 'node:test';
import assert from 'node:assert/strict';
import { installCalibrationClock } from '../src/pit.js';

function fixture() {
  const pit={counter_mode:[2],counter_reload:[65535],counter_latch_value:[0]};
  const control={write8(command,port) {
    assert.equal(this,control);
    assert.equal(port,0x43);
    if (!command) pit.counter_latch_value[0]=this.hardware;
  }};
  const cpu={io:{ports:{0x43:control}},devices:{pit},instruction_counter:new Uint32Array(1)};
  const original=control.write8;
  const restore=installCalibrationClock(cpu);
  function sample(count,raw) {
    cpu.instruction_counter[0]+=count;
    control.hardware=raw;
    control.write8(0,0x43);
    return pit.counter_latch_value[0];
  }
  return {control,pit,sample,restore,original};
}

test('DOS overhead subtraction stays positive when wall-time samples invert',()=>{
  const {sample}=fixture();
  // Measured failure: 40 instructions took six host timer ticks, 58 took four.
  const overhead=sample(0,60000)-sample(40,59994);
  const work=sample(750,59900)-sample(58,59896);
  assert.equal(overhead,4);
  assert.equal(work,6);
  assert.ok(work>overhead);
});

test('resynchronize between bursts, across wraps and after control writes',()=>{
  const {sample,pit,control,restore,original}=fixture();
  assert.equal(sample(0xfffffff0,2000),2000);
  assert.equal(sample(40,1900),1996); // instruction counter wrap
  control.write8(0xb6,0x43); // speaker channel
  assert.equal(sample(51,1800),1990);
  assert.equal(sample(750,1400),1400);
  assert.equal(sample(58,1399),1394);
  assert.equal(sample(750,1396),1394);
  assert.equal(sample(750,3),256);
  assert.equal(sample(58,1),250);
  assert.equal(sample(40,65520),246);
  assert.equal(sample(750,65500),65500);
  control.write8(0x34,0x43);
  assert.equal(sample(40,60000),60000);
  pit.counter_mode[0]=3;
  assert.equal(sample(40,59600),59600);
  pit.counter_mode[0]=2;
  pit.counter_reload[0]=1000;
  assert.equal(sample(40,900),900);
  assert.equal(sample(40,800),800);
  restore();
  assert.equal(control.write8,original);
});

test('a hardware wrap during the timed block cannot invert the DOS overhead measurement',()=>{
  // Across a two-core scheduling delay the counter can reload between OUTs
  // even though the guest executed only 40 or 58 instructions. Sweep the
  // boundary through every sample of the 20 measured Usurper iterations.
  for (let wrap=1;wrap<=40;wrap++) {
    for (const margin of [0,2,40,550]) {
      const {sample}=fixture();
      const raw=i=>(margin+100*(wrap-i))&0xffff;
      let value=sample(0,raw(1));
      for (let i=2;i<=41;i++) {
        const count=i%2===0?40:56;
        const next=sample(count,raw(i));
        assert.equal(value-next,count===40?4:6);
        value=next;
      }
      assert.equal(sample(1040,64000),64000);
    }
  }
  for (let at=0;at<20;at++) {
    const {sample}=fixture();
    for (let pair=0;pair<20;pair++) {
      const start=(2+200*(at-pair))&0xffff;
      const value=sample(791,start);
      const end=sample(58,(start-100)&0xffff);
      assert.equal(value-end,6);
    }
  }
});

test('all 160 Usurper latches stay on one clock through preemption',()=>{
  const {sample,control}=fixture();
  control.write8(0x34,0x43);
  let previous=sample(0,1);
  const repeat=pattern=>Array(20).fill(pattern).flat();
  const trace=[...repeat([40,57]),...repeat([50,42,840,755]),...repeat([58,791]).slice(0,-1)];
  for (const [i,count] of trace.entries()) {
    const value=sample(count,i%2?65535:35535);
    assert.equal(previous-value,Math.ceil(count/10));
    previous=value;
  }
  assert.equal(sample(840,35000),35000);
});

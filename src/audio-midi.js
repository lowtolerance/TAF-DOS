// v86's SB16 acknowledges an MPU reset but ignores data writes. Supply
// the polled UART and a local, per-guest receiver. No MIDI leaves the VM
// process. A bounded voice list and parser avoid guest-sized event queues.
const TAU=2*Math.PI;
const sine=Float32Array.from({length:2048},(_,i)=>Math.sin(TAU*i/2048));
const MAX_VOICES=24;

// Second/third harmonic weights and decay time for 16 program families.
// A zero duration sustains while the key or pedal is down.
const colors=[
  [.25,.08,1.5],[.1,.35,.45],[.42,.23,0],[.38,.12,.8],
  [.3,.1,1.1],[.2,.2,0],[.08,.07,0],[.5,.3,0],
  [.04,.46,0],[.04,.02,0],[.55,.35,0],[.17,.09,0],
  [.05,.6,.6],[.3,.44,.9],[.21,.36,.3],[.44,.25,.15],
];

function channel() {
  return {volume:100,expression:127,program:0,bend:0,pedal:false};
}

export function installMidi(replace,advance,rate) {
  const channels=Array.from({length:16},channel);
  const voices=[];
  const attack=1/(rate*.004), release=Math.exp(-1/(rate*.009));
  let uart=false, ack=false, status=0, first=-1, seed=1;
  function reset() {
    if (voices.length) advance();
    voices.length=0;
    for (const ch of channels) Object.assign(ch,channel());
    status=0;
    first=-1;
  }
  function command(b) {
    if (b===0xff) {
      reset();
      uart=false;
      ack=true;
    } else if (b===0x3f) {
      uart=true;
      ack=true;
    }
  }
  function note(ch,key,velocity) {
    const drum=ch===channels[9];
    if (voices.length>=MAX_VOICES) {
      const i=voices.findIndex(v=>v.released);
      voices.splice(i<0?0:i,1);
    }
    const [h2,h3,seconds]=colors[ch.program>>3];
    const decay=drum ? (key<38 ? .065 : .034) : seconds;
    voices.push({ch,key,velocity,drum,h2,h3,phase:0,envelope:0,held:true,
      released:false,attacking:true,decay:decay?Math.exp(-1/(rate*decay)):1});
  }
  function off(v) {
    v.held=false;
    if (!v.ch.pedal) v.released=true;
  }
  function pedal(ch,value) {
    ch.pedal=value;
    if (!value) for (const v of voices) if (v.ch===ch && !v.held) v.released=true;
  }
  function control(ch,cc,value) {
    switch(cc) {
      case 7: ch.volume=value; break;
      case 11: ch.expression=value; break;
      case 64: pedal(ch,value>=64); break;
      case 120: // All Sound Off, including sustained and releasing notes.
        for (let i=voices.length-1;i>=0;i--) if (voices[i].ch===ch) voices.splice(i,1);
        break;
      case 121:
        ch.bend=0;
        ch.expression=127;
        pedal(ch,false);
        break;
      case 123:
        for (const v of voices) if (v.ch===ch) off(v);
        break;
    }
  }
  function message(type,ch,a,b) {
    if (type===0xc0) { ch.program=a; return; }
    if (type===0xd0 || type===0xa0) return;
    if (voices.length || (type===0x90 && b)) advance();
    if (type===0x90 && b) note(ch,a,b);
    else if (type===0x90 || type===0x80) {
      const v=voices.find(v=>v.ch===ch && v.key===a && v.held);
      if (v) off(v);
    } else if (type===0xb0) control(ch,a,b);
    else if (type===0xe0) ch.bend=((b<<7|a)-8192)/4096;
  }
  function data(b) {
    if (!uart) return;
    if (b>=0xf8) {
      // Real-time bytes may interrupt incomplete messages.
      if (b===0xff) reset();
      return;
    }
    if (b&128) {
      // System common and SysEx cancel running status. Drop their data
      // in constant space until a new channel status arrives.
      status=b<0xf0?b:0;
      first=-1;
      return;
    }
    if (!status) return;
    const type=status&0xf0, ch=channels[status&15];
    if (type===0xc0 || type===0xd0) message(type,ch,b,0);
    else if (first<0) first=b;
    else { message(type,ch,first,b); first=-1; }
  }
  const read=()=>{ const b=ack?0xfe:0xff; ack=false; return b; };
  const state=()=>ack?0:0x80;
  replace(0x330,'read8',read);
  replace(0x331,'read8',state);
  replace(0x330,'write8',data);
  replace(0x331,'write8',command);
  // v86 registers word I/O separately and retains its original closures.
  replace(0x330,'read16',()=>read()|(state()<<8));
  replace(0x330,'write16',w=>{ data(w&255); command(w>>>8&255); });

  return {
    active:()=>voices.length>0,
    mix(out,start,count,volume) {
      for (let n=voices.length-1;n>=0;n--) {
        const v=voices[n], ch=v.ch;
        const step=440*2**((v.key-69+ch.bend)/12)/rate;
        const h2=step<.25?v.h2:0, h3=step<1/6?v.h3:0;
        const gain=volume*.16*v.velocity*ch.volume*ch.expression/(127**3*(1+h2+h3));
        for (let i=start;i<start+count;i++) {
          if (v.released) v.envelope*=release;
          else if (v.attacking) {
            v.envelope=Math.min(1,v.envelope+attack);
            if (v.envelope===1) v.attacking=false;
          } else v.envelope*=v.decay;
          if (v.envelope<.0001) { voices.splice(n,1); break; }
          const p=v.phase*2048|0;
          let sample=sine[p]+h2*sine[2*p&2047]+h3*sine[3*p&2047];
          if (v.drum) {
            seed=(Math.imul(seed,1664525)+1013904223)>>>0;
            sample=sample*.4+.6*(seed/2147483648-1);
          }
          if (step<.5 || v.drum) out[i]+=gain*sample*v.envelope;
          v.phase+=step;
          if (v.phase>=1) v.phase--;
        }
      }
    },
  };
}

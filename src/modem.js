// Small Hayes-compatible command set. A dial string is only a key in this
// host's switch. Guest bytes are never interpreted as host addresses.
const codes={'OK':0,'CONNECT 38400':1,'RING':2,'NO CARRIER':3,'ERROR':4,'BUSY':7,'NO ANSWER':8};
export function createModem({emit,lookup,node}) {
  let enabled=false,peer=null,online=false,dataMode=false,ringing=false;
  let line='',echo=true,verbose=true,quiet=false,auto=0,rings=0,ignoreDtr=false;
  let timer,escape,pluses=0,last=0;
  const bytes=value=>emit({bytes:Buffer.from(value,'latin1')});
  function result(label) {
    if (!quiet) bytes(verbose ? '\r\n'+label+'\r\n' : codes[label]+'\r');
  }
  function reset() {
    clearTimeout(timer);
    clearTimeout(escape);
    if (ringing) emit({ring:false});
    if (online) emit({carrier:false});
    peer=null;line='';pluses=rings=0;
    ringing=online=dataMode=false;
  }
  function hangup() {
    const other=peer;
    reset();
    other?.lost();
  }
  function connect() {
    clearTimeout(timer);
    if (ringing) emit({ring:false});
    ringing=false;
    online=dataMode=true;
    last=performance.now();
    emit({carrier:true});
    result('CONNECT 38400');
  }
  function answer() {
    if (!ringing) return result('NO CARRIER');
    connect();
    peer.connect();
  }
  function ring() {
    if (++rings>8) { hangup();return; }
    emit({ring:true});
    result('RING');
    if (auto && rings>=auto) return answer();
    timer=setTimeout(()=>{
      emit({ring:false});
      timer=setTimeout(ring,1500).unref();
    },500).unref();
  }
  function dial(number) {
    if (peer) return result('BUSY');
    const other=lookup(number);
    if (!other) return result('NO CARRIER');
    if (other===self || other.busy) return result('BUSY');
    peer=other;
    other.call(self);
  }
  function command(text) {
    let cmd=text.toUpperCase().replaceAll(' ','');
    if (!cmd) return;
    if (!cmd.startsWith('AT')) return result('ERROR');
    cmd=cmd.slice(2);
    while (cmd) {
      const token=/^(D[TP]?[0-9]{1,16}$|S0=[0-8]|[EVQ][01]|&D[02]|&F0?|Z0?|H0?|O0?$|A$)/.exec(cmd)?.[0];
      if (!token) return result('ERROR');
      cmd=cmd.slice(token.length);
      switch (token[0]) {
        case 'D': return dial(token.replace(/^D[TP]?/,''));
        case 'A': return answer();
        case 'O':
          if (!online) return result('NO CARRIER');
          dataMode=true; last=performance.now(); return result('CONNECT 38400');
        case 'H': hangup();break;
        case 'S': auto=Number(token.at(-1));break;
        case 'E': echo=token==='E1';break;
        case 'V': verbose=token==='V1';break;
        case 'Q': quiet=token==='Q1';break;
        default:
          if (token.startsWith('&D')) ignoreDtr=token==='&D0';
          else { hangup(); echo=verbose=true;quiet=ignoreDtr=false;auto=0; }
      }
    }
    result('OK');
  }
  function input(chunk) {
    // Coalesce echo and ordinary data. Only a full second of silence on
    // both sides of +++ may turn a binary stream back into commands.
    let batch=[];
    function flush() {
      if (!batch.length) return;
      const out=Buffer.from(batch);batch=[];
      if (dataMode) peer.write(out);
      else bytes(out);
    }
    for (const b of chunk) {
      if (!enabled) break;
      if (dataMode) {
        const now=performance.now();
        if (b===43 && (pluses || now-last>=1000) && pluses<3) {
          flush();
          pluses++;
          clearTimeout(escape);
          escape=setTimeout(()=>{
            const count=pluses;pluses=0;
            if (count===3) { dataMode=false;result('OK'); }
            else peer.write(Buffer.alloc(count,43));
          },1000).unref();
        } else {
          if (pluses) {
            clearTimeout(escape);
            while (pluses>0) { batch.push(43);pluses--; }
          }
          batch.push(b);
        }
        last=now;
      } else if (b!==10) {
        if (echo) batch.push(b);
        if (b===13) {
          flush();
          const value=line;line='';
          command(value);
        } else if (b===8 || b===127) line=line.slice(0,-1);
        else if (line.length<128 && b>=32 && b<127) line+=String.fromCharCode(b);
        else line='!'; // reject an overlong or non-printable command
      }
    }
    flush();
  }
  const self={node,input,connect,
    ready(){ enabled=true; },
    get busy(){ return !enabled || !!peer; },
    call(other){ peer=other;ringing=true;ring(); },
    write(data){ return dataMode && bytes(data); },
    drop(){ if (peer && !ignoreDtr) { hangup();result('NO CARRIER'); } },
    lost(){ reset();result('NO CARRIER'); },
    close(){ enabled=false;hangup(); },
  };
  return self;
}

// A host may bind a virtual number to a trusted local BBS handler. Tie
// write/hangup to this call, so a stale handler can't reach its successor.
export function serviceLine(accept) {
  let active,closed=false;
  function end(notify) {
    if (!active) return;
    const {caller,controller}=active;
    active=null;
    if (notify) caller.lost();
    controller.abort();
  }
  return {
    get busy(){return closed || !!active;},
    call(caller) {
      const call=active={caller,controller:new AbortController()};
      caller.connect();
      try {
        call.data=accept(Object.freeze({node:caller.node,signal:call.controller.signal,
          write(data) {
            if (active!==call || !(data instanceof Uint8Array) || data.length>2048) return false;
            return caller.write(data);
          },
          hangup(){ if (active===call) end(true); },
        }));
        if (typeof call.data!=='function' && active===call) end(true);
      } catch { if (active===call) end(true); }
    },
    write(bytes) {
      const current=active;
      try { current.data(bytes); }
      catch { if (current===active) end(true); }
    },
    lost(){end(false);},
    close(){closed=true;end(true);},
  };
}

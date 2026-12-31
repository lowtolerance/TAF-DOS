// D15. Fixtures are created here so the caller cannot point this at a real door.
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {backupWorld,startTafDos} from '../src/index.js';
import {sharedWorldProbe} from '../test/shared-world.js';

export async function runSharedWorld({signal}={}) {
  signal?.throwIfAborted();
  const root=mkdtempSync(join(tmpdir(),'taf-d15-world-'));
  const directory=join(root,'WORLD'), snapshot=join(root,'COPY');
  const score=dir=>readFileSync(join(dir,'SCORE.DAT'),'latin1');
  const guests=new Set();
  let launches=0, commits=0, denied=0;
  const stop=()=>guests.forEach(vm=>vm.kill());
  signal?.addEventListener('abort',stop,{once:true});
  let expired=false;
  const watchdog=setTimeout(()=>{expired=true;stop();},45000);

  async function connect() {
    signal?.throwIfAborted();
    if (expired) throw Error('Shared world timed out');
    let response='', pending=Promise.withResolvers(), closed=false;
    const vm=startTafDos({directory,command:'SCORE.COM',shared:true,warmBoot:true},bytes=>{
      response+=bytes.toString('latin1');
      if (!pending || response.length>2) throw Error('Unexpected scoreboard output');
      if (response.length===2) {
        pending.resolve(response);
        pending=null;
        response='';
      }
    });
    guests.add(vm);
    launches++;
    vm.done.then(reason=>{
      closed=true;
      guests.delete(vm);
      pending?.reject(Error(reason||'Scoreboard stopped before replying'));
    });
    assert.equal(await pending.promise,'RD');
    return {
      vm,
      async send(command) {
        assert.ok(!closed && !pending,'Scoreboard unavailable');
        pending=Promise.withResolvers();
        vm.write(Buffer.from(command));
        const reply=await pending.promise;
        if (reply==='XX') denied++;
        if ((command==='A' || command==='B') && /^\d{2}$/.test(reply)) commits++;
        return reply;
      },
      async quit() {
        vm.write(Buffer.from('Q'));
        assert.equal(await vm.done,null);
      }
    };
  }

  try {
    mkdirSync(directory);
    writeFileSync(join(directory,'SCORE.COM'),sharedWorldProbe);
    writeFileSync(join(directory,'SCORE.DAT'),'00');
    const [first,peer]=await Promise.all([connect(),connect()]);
    assert.equal(await first.send('A'),'10');
    assert.equal(await peer.send('B'),'XX');
    assert.equal(score(directory),'10');
    await backupWorld(directory,snapshot);

    // No DOS close or unlock on the lost connection. Await broker release
    // before reusing that seat. The other open handle must remain usable.
    first.vm.kill();
    assert.ok(await first.vm.done,'Expected a forced disconnect');
    assert.equal(await peer.send('B'),'11');
    const replacement=await connect();
    assert.equal(await replacement.send('A'),'XX');
    assert.equal(await peer.send('U'),'UN');
    assert.equal(await replacement.send('R'),'11');

    // Race both DOS programs. The winner holds its lock until the loser's
    // unprotected write has been rejected. Then the loser retries its turn.
    const seats=[replacement,peer], commands=['A','B'];
    for (let round=1;round<=7;round++) {
      const replies=await Promise.all(seats.map((seat,i)=>seat.send(commands[i])));
      const loser=replies.indexOf('XX');
      assert.notEqual(loser,-1,'Expected one denied score update');
      const winner=1-loser;
      const afterWin=[round,round];
      afterWin[winner]++;
      assert.equal(replies[winner],afterWin.join(''));
      assert.equal(score(directory),afterWin.join(''));
      assert.equal(await seats[winner].send('U'),'UN');
      assert.equal(await seats[loser].send(commands[loser]),String(round+1).repeat(2));
      assert.equal(await seats[loser].send('U'),'UN');
    }
    assert.deepEqual(await Promise.all(seats.map(seat=>seat.send('R'))),['88','88']);
    await Promise.all(seats.map(seat=>seat.quit()));
    const finalScore=score(directory), backupScore=score(snapshot);
    assert.equal(finalScore,'88');
    assert.equal(backupScore,'10');
    return {players:2,launches,reconnects:launches-2,commits,deniedLocks:denied,
      deniedWrites:denied,finalScore,backupScore};
  } finally {
    signal?.removeEventListener('abort',stop);
    clearTimeout(watchdog);
    stop();
    await Promise.all(Array.from(guests,vm=>vm.done));
    rmSync(root,{force:true,recursive:true,maxRetries:5});
  }
}

if (import.meta.main) console.log(JSON.stringify(await runSharedWorld()));

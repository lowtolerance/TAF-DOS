// Local D15 qualification. Never accept paths, caller data or network hosts.
import {parseArgs} from 'node:util';
import {relaySettings,runRelayWorlds} from './relay-world.mjs';
import {runSharedWorld} from './shared-world.mjs';

const {values}=parseArgs({options:{worlds:{type:'string'},players:{type:'string'},seconds:{type:'string'}}});
const options={};
for (const [name,value] of Object.entries(values)) {
  if (!/^\d+$/.test(value)) throw Error('Expected integer for --'+name);
  options[name]=Number(value);
}
const profile=relaySettings(options);
const abort=new AbortController();
const cancel=()=>abort.abort(Error('Multiplayer check interrupted'));
process.on('SIGINT',cancel);
process.on('SIGTERM',cancel);
try {
  const {signal}=abort;
  const shared=await runSharedWorld({signal});
  const relay=await runRelayWorlds(profile,{signal,onProgress:({seconds,lap,guestMiB})=>{
    console.error('Beacon Relay',seconds+'s',lap,'laps per world',guestMiB,'MiB total guest RSS');
  }});
  console.log(JSON.stringify({schema:1,platform:process.platform,arch:process.arch,node:process.version,shared,relay}));
} finally {
  process.off('SIGINT',cancel);
  process.off('SIGTERM',cancel);
}

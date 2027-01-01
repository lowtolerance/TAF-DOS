import {flight} from './flight.mjs';
import {arcade} from './arcade.mjs';
// Isolated, short-lived Signal Run demo. Bring your own ssh2 and RBI.
// One authorized address, ephemeral host key and no shell or filesystem access.
import ssh2 from 'ssh2';
import {randomBytes,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {isIPv4} from 'node:net';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {play} from './rbi-session.mjs';

const [path,ip,port,file]=process.argv.slice(2);
if(!path || !isIPv4(ip) || !Number.isInteger(+port) || +port<1024 || +port>65535 || !file)
  throw Error('Pass RBI checkout, allowed IPv4, test port and fresh private credentials path');
const rbi=await import(pathToFileURL(resolve(path,'index.mjs')));
const pair=ssh2.utils.generateKeyPairSync('ecdsa',{bits:256});
const pin='SHA256:'+createHash('sha256').update(Buffer.from(pair.public.split(' ')[1],'base64')).digest('base64').replace(/=+$/,'');
const secret=randomBytes(24).toString('hex');
let busy=false;
const server=new ssh2.Server({hostKeys:[pair.private]},(client,info)=>{
  client.on('error',()=>client.end());
  if(info.ip!==ip || busy) return client.end();
  client.setNoDelay(true);
  const timeout=setTimeout(()=>client.end(),45000);
  let claimed=false;
  client.on('close',()=>{if(claimed) busy=false;clearTimeout(timeout);});
  client.on('authentication',ctx=>{
    if(ctx.method==='password' && ctx.username==='signal' && ctx.password===secret) ctx.accept();
    else ctx.reject(['password']);
  });
  client.on('ready',()=>client.on('session',(accept,reject)=>{
    if(busy) return reject();
    busy=claimed=true;
    accept().on('pty',ok=>ok?.()).once('shell',ok=>{
      try {if(['WING','VERTIGO'].includes(process.argv[6])) flight(ok(),rbi,process.argv[6]);else if(process.argv[6]) arcade(ok(),rbi,process.argv[6]);else play(ok(),rbi,title=>console.log(Date.now(),title));}
      catch {client.end();}
    });
  }));
});
server.listen(+port,'0.0.0.0',()=>{
  writeFileSync(file,JSON.stringify({pin,secret}),{flag:'wx',mode:0o600});
  console.log('Ready');
});

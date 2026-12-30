// Synthetic caller and one private FreeDOS guest. Filter bytes before writing
// to the operator's terminal. No board, game files or clipboard are used.
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDosApi,createDosNetwork,startTafDos} from '../src/index.js';
import {sdkDemo} from '../examples/sdk/demo.js';

const room=createDosNetwork({network:8});
const directory=mkdtempSync(join(tmpdir(),'taf-sdk-'));
const border=new Map([[201,'╔'],[205,'═'],[187,'╗'],[186,'║'],[204,'╠'],[185,'╣'],[200,'╚'],[188,'╝'],
  [176,'░'],[177,'▒'],[178,'▓'],[219,'█']]);
try {
  writeFileSync(join(directory,'TAF.COM'),sdkDemo,{flag:'wx'});
  const doorApi=createDosApi({
    grants:['identity','time','network','session'],
    handler:({op})=>op==='identity' ? {status:0,data:Buffer.from('42 3 Harbor')} :
      op==='time' ? {status:0,data:Buffer.from('1800')} : {status:2}
  });
  const guest=startTafDos({
    directory,command:'TAF.COM /S',doorApi,apiDriver:'sys',network:room.port({node:3,ipx:true})
  },data=>process.stdout.write(Array.from(data,b=>border.get(b) ??
    (b===10 || b===13 || (b>=32 && b<=126) ? String.fromCharCode(b) : '?')).join('')));
  const timeout=setTimeout(()=>guest.kill(),30000);
  try {
    const failure=await guest.done;
    if (failure) throw Error(failure);
  } finally { clearTimeout(timeout); }
} finally {
  room.close();
  rmSync(directory,{recursive:true,force:true});
}

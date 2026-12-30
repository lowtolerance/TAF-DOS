// Keep all policy, revocation and caller data in the host. A token contains
// no transferable state. Reusing a profile always creates a fresh clipboard.
const profiles=new WeakMap();
const permission={
  identity:'identity',time:'time',online:'online',send:'messages',receive:'messages',
  get:'storage',put:'storage',notify:'notify',score:'scores',leader:'scores',
  award:'achievements',achievements:'achievements',bitmap:'graphics',audio:'audio',
  link:'links',network:'network',session:'session',clipboardGet:'clipboard-read',
  clipboardSet:'clipboard-write'
};
const allowed=new Set(Object.values(permission));
const validText=data=>data instanceof Uint8Array && data.length<=512 &&
  data.every(byte=>byte>=32 && byte!==127);
const denied=()=>({status:2});
const ok=data=>({status:0,data:Buffer.from(data)});

export function createDosApi({grants=[],handler,signal,clipboard=Buffer.alloc(0)}={}) {
  if (!Array.isArray(grants) || grants.length>allowed.size ||
      new Set(grants).size!==grants.length || grants.some(item=>!allowed.has(item)) ||
      (handler!==undefined && typeof handler!=='function') ||
      (signal!==undefined && !(signal instanceof AbortSignal)) || !validText(clipboard))
    throw TypeError('Invalid TAF-DOS SDK profile');
  const access=new Set(grants);
  const token=Object.freeze({});
  profiles.set(token,{access,handler,signal,seed:Buffer.from(clipboard)});
  return token;
}

export function openDosApi(token,context) {
  const profile=profiles.get(token);
  if (!profile) return;
  const {access,handler,signal,seed}=profile;
  let clipboard=Buffer.from(seed);
  return request=>{
    if (signal?.aborted) return denied();
    const {op,data}=request;
    if (op==='permissions') return data.length ? {status:3} : ok([...access].join(','));
    if (!access.has(permission[op])) return denied();
    if (op==='clipboardSet') {
      if (!validText(data)) return {status:3};
      clipboard=Buffer.from(data);
      return {status:0};
    }
    if (op==='clipboardGet' || op==='session' || op==='network') {
      if (data.length) return {status:3};
      if (op==='clipboardGet') return clipboard.length ? ok(clipboard) : {status:5};
      const {network,display,apiDriver,sound,fossil}=context();
      if (op==='session') return ok('driver='+apiDriver+' display='+display+' sound='+Number(sound)+' fossil='+Number(fossil));
      if (!network) return {status:5};
      return ok('net='+network.network+' node='+network.node+' ipx='+Number(network.ipx)+' serial='+(network.serial??'off'));
    }
    // A grant permits delegation only. The adapter must validate the data
    // and implement the operation for the current account.
    const response=handler ? handler(request) : {status:5};
    return signal?.aborted ? denied() : response;
  };
}

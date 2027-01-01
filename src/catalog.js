import {createFrameReader} from './enhancement.js';
// Trusted local catalog. A review names one immutable package and the exact
// state it would replace. Only one small atomic rename changes visibility.
import {createHash,randomUUID} from 'node:crypto';
import {
  lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,
  rmdirSync,utimesSync,writeFileSync,openSync,closeSync,fsyncSync,unlinkSync
} from 'node:fs';
import {dirname,join,parse,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {inspectDosPackage,unpackDosPackage,maxPackageBytes} from './package.js';
import {startTafDos} from './index.js';
import {createDosApi} from './sdk.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const stat=path=>lstatSync(path,{throwIfNoEntry:false});
const maxIndex=1024*1024;
const limit=128;
function check(ok,reason) {
  if (!ok) throw Error('DOS catalog: '+reason);
}
function regular(path,n) {
  const item=stat(path);
  check(item?.isFile() && item.nlink===1 && item.size<=n,'missing, linked or oversized file');
  const bytes=readFileSync(path);
  check(bytes.length===item.size,'file changed during read');
  return bytes;
}
export function readDosPackage(file) {
  const path=resolve(file),parent=dirname(path);
  if (parent!==parse(parent).root) check(directory(parent),'package directory missing');
  return regular(path,maxPackageBytes);
}
function directory(path,create=false) {
  const base=parse(path).root;
  check(path!==base,'dedicated directory required');
  let here=base;
  for (const part of path.slice(base.length).split(sep)) {
    here=join(here,part);
    if (create && !stat(here)) {
      try {mkdirSync(here,{mode:0o700});} catch(error) {if (error.code!=='EEXIST') throw error;}
    }
    const info=stat(here);
    if (!info && !create) return false;
    check(info?.isDirectory(),'unsafe directory');
  }
  return true;
}
function syncDirectory(path) {
  if (process.platform==='win32') return;
  const fd=openSync(path,'r');
  try {fsyncSync(fd);} finally {closeSync(fd);}
}
function write(path,bytes) {
  const stage=join(dirname(path),'.'+randomUUID()+'.tmp');
  writeFileSync(stage,bytes,{flag:'wx',mode:0o600,flush:true});
  try {renameSync(stage,path);} catch(error) {unlinkSync(stage);throw error;}
  syncDirectory(dirname(path));
}
function compare(a,b) {
  const av=a.split('.').map(Number),bv=b.split('.').map(Number);
  return av[0]-bv[0] || av[1]-bv[1] || av[2]-bv[2];
}
function launchFiles(entries) {
  // FAT save deltas depend on timestamps for both nested files and their
  // parent directories. Normalize them after all files have been created.
  const dir=mkdtempSync(join(tmpdir(),'tafdos-run-'));
  try {
    const dirs=new Set();
    const stamp=new Date(2000,0,1,12);
    for (const {path,data} of entries) {
      const file=join(dir,...path.split('/'));
      for (let parent=dirname(file);parent!==dir;parent=dirname(parent)) dirs.add(parent);
      mkdirSync(dirname(file),{recursive:true,mode:0o700});
      writeFileSync(file,data,{flag:'wx',mode:0o600});
      utimesSync(file,stamp,stamp);
    }
    for (const path of dirs) utimesSync(path,stamp,stamp);
    return dir;
  } catch (error) {rmSync(dir,{recursive:true,force:true});throw error;}
}

export function createDosCatalog({root}={}) {
  check(typeof root==='string' && root.trim(),'missing catalog root');
  root=resolve(root);
  const registry=join(root,'catalog.json'), lock=join(root,'.writer');
  const archive=sha=>join(root,sha+'.tafdos');

  function state() {
    if (!directory(root) || !stat(registry)) return {schema:1,revision:0,apps:[]};
    const raw=regular(registry,maxIndex);
    const saved=JSON.parse(raw);
    check(saved?.schema===1 && Number.isSafeInteger(saved.revision) && saved.revision>0 &&
      Array.isArray(saved.apps) && saved.apps.length<=limit,'invalid index');
    const names=new Set();
    for (const row of saved.apps) {
      check(typeof row?.id==='string' && /^[a-z][a-z0-9.-]{1,47}$/.test(row.id) && !names.has(row.id) &&
        (row.active===null || digest(row.active)) && (row.previous===null || digest(row.previous)) &&
        row.active!==row.previous && Array.isArray(row.pins) && row.pins.length>0 &&
        row.pins.every(p=>digest(p?.sha) && typeof p.version==='string') &&
        new Set(row.pins.map(p=>p.version)).size===row.pins.length,'invalid app record');
      names.add(row.id);
    }
    return saved;
  }
  function stored(row,sha=row.active) {
    check(digest(sha),'not installed');
    const bytes=readDosPackage(archive(sha));
    check(hash(bytes)===sha,'installed archive changed');
    const info=unpackDosPackage(bytes);
    check(info.manifest.id===row.id && row.pins.some(p=>p.sha===sha && p.version===info.manifest.version),
      'installed identity changed');
    return info;
  }
  function list(query='') {
    check(typeof query==='string' && query.length<=128,'invalid search');
    const results=[];
    for (const row of state().apps) if (row.active) {
      const {entries,...info}=stored(row);
      const {id,title,author,description}=info.manifest;
      if ([id,title,author,description].some(part=>part.toLowerCase().includes(query.toLowerCase())))
        results.push({...info,previous:row.previous});
    }
    return results.sort((a,b)=>a.manifest.id.localeCompare(b.manifest.id,'en'));
  }
  function review(index,op,input) {
    const candidate=op==='install' ? inspectDosPackage(input) : null;
    const id=candidate?.manifest.id ?? input;
    const row=index.apps.find(r=>r.id===id);
    const old=row?.active ? stored(row) : null;
    let next=candidate,action=op;
    if (candidate) {
      const version=candidate.manifest.version;
      const pinned=row?.pins.find(p=>p.version===version);
      check(!pinned || pinned.sha===candidate.sha256,'different package for a known version');
      if (old) {
        check(compare(version,old.manifest.version)>0,'update must be newer');
        action='update';
      }
      check(row || index.apps.length<limit,'catalog capacity reached');
    } else if (op==='rollback') {
      check(row?.previous,'no prior version');
      next=stored(row,row.previous);
      if (!old) action='restore';
    } else {
      check(old && op==='remove','not installed');
    }
    const {entries,...info}=next??old;
    const was=old?.manifest.grants??[], requested=next?.manifest.grants??[];
    const reviewId=hash(JSON.stringify(['TAF-DOS review 1',root,index,action,id,info.sha256]));
    return {...info,action,current:old?.manifest??null,reviewId,
      addedGrants:requested.filter(k=>!was.includes(k)),removedGrants:was.filter(k=>!requested.includes(k))};
  }
  function apply(op,input,reviewId) {
    check(digest(reviewId),'review required');
    // Check once before creating any folders, then again under the writer lock.
    check(review(state(),op,input).reviewId===reviewId,'review expired');
    directory(root,true);
    mkdirSync(lock,{mode:0o700});
    try {
      const index=state(), plan=review(index,op,input);
      check(plan.reviewId===reviewId,'review expired');
      const {id,version}=plan.manifest;
      let row=index.apps.find(r=>r.id===id);
      if (!row) {
        row={id,active:null,previous:null,pins:[]};
        index.apps.push(row);
      }
      if (op==='install' && !row.pins.some(p=>p.version===version))
        row.pins.push({version,sha:plan.sha256});
      row.previous=row.active;
      row.active=op==='remove' ? null : plan.sha256;
      index.revision++;
      const raw=JSON.stringify(index);
      check(Number.isSafeInteger(index.revision) && Buffer.byteLength(raw)<=maxIndex,'index capacity reached');
      if (op==='install') {
        const path=archive(plan.sha256);
        if (stat(path)) check(hash(readDosPackage(path))===plan.sha256,'stored archive changed');
        else write(path,input);
      }
      write(registry,raw);
      return plan;
    } finally {rmdirSync(lock);}
  }
  function discover(source) {
    check(typeof source==='string' && source.trim(),'missing package source');
    const path=resolve(source);
    check(directory(path),'source not found');
    const names=readdirSync(path).filter(n=>/\.tafdos$/i.test(n)).sort();
    check(names.length<=limit,'too many packages');
    // A pinned release stays pinned after rollback or removal. Compare
    // every source against the same revision, including dormant releases.
    const known=new Map();
    for (const row of state().apps) {
      const pins=new Map(row.pins.map(p=>[p.version,p.sha]));
      const current=row.active && stored(row).manifest.version;
      known.set(row.id,{pins,current});
    }
    const found=new Map();
    for (const name of names) {
      check(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}\.tafdos$/i.test(name),'invalid package filename');
      const info=inspectDosPackage(readDosPackage(join(path,name)));
      const {id,version}=info.manifest;
      const {pins,current}=known.get(id)??{};
      const key=id+'@'+version;
      check(!found.has(key),'duplicate release in source');
      const difference=current ? compare(version,current) : null;
      const pinned=pins?.get(version);
      const status=pinned && pinned!==info.sha256 ? 'conflict' : !current ? 'available' :
        difference>0 ? 'update' : difference<0 ? 'older' : 'installed';
      found.set(key,{name,status,manifest:info.manifest,sha256:info.sha256,size:info.size});
    }
    return [...found.values()];
  }
  function launch(id,{expected,onFrame,onData,onPhase,owner,generation,quotaBytes,api,fps,sound=false,onAudio,includeFont=false,warmBoot=true,idleKeys,idleHalt,...other}={}) {
    check(!Object.keys(other).length,'unsupported launch option');
    const row=state().apps.find(r=>r.id===id);
    check(row?.active && expected===row.active,'selection changed or not installed');
    const {manifest,entries}=stored(row);
    const {entry,display,storage,xms,fossil}=manifest;
    let doorApi;
    if (api!==undefined) {
      // Validate exactly the values bound to the driver, even if a host
      // supplies live getters for its current policy.
      const {grants:requested,handler,signal,clipboard}=api??{};
      check(Array.isArray(requested),'unrequested API grant');
      const length=requested.length;
      check(length<=manifest.grants.length,'unrequested API grant');
      const grants=Array.from({length},(_,i)=>requested[i]);
      check(grants.every(name=>manifest.grants.includes(name)),'unrequested API grant');
      doorApi=createDosApi({grants,handler,signal,clipboard});
    }
    let virtualDisk={mode:'scratch'};
    if (storage==='private') {
      check(Number.isSafeInteger(owner) && owner>0 && typeof generation==='string' && generation.length,
        'private disk requires an authenticated account and generation');
      virtualDisk={mode:'private',root:join(root,'saves'),owner,generation,door:expected,quotaBytes};
    }
    const directory=launchFiles(entries);
    const parts=entry.split('/'), command=parts.pop();
    const clean=()=>rmSync(directory,{recursive:true,force:true,maxRetries:4});
    try {
      const describe=createFrameReader(manifest.enhancement);
      const guest=startTafDos({directory,command,cwd:parts.join('/'),display,xms,fossil,virtualDisk,
        onFrame:manifest.enhancement && typeof onFrame==="function" ?
          frame=>onFrame(frame,describe(frame)) : onFrame,
        onPhase,fps,sound,onAudio,includeFont,warmBoot,idleKeys,idleHalt,doorApi,apiDriver:doorApi?'sys':'com'},onData);
      guest.done=guest.done.finally(clean);
      return guest;
    } catch (error) {clean();throw error;}
  }
  return Object.freeze({
    list,discover,launch,
    plan:bytes=>review(state(),'install',bytes),
    install(bytes,reviewId) {
      check(bytes instanceof Uint8Array && bytes.length<=maxPackageBytes,'invalid archive');
      return apply('install',Buffer.from(bytes),reviewId);
    },
    planRollback:id=>review(state(),'rollback',id),rollback:(id,token)=>apply('rollback',id,token),
    planRemove:id=>review(state(),'remove',id),remove:(id,token)=>apply('remove',id,token)
  });
}

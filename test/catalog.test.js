import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,linkSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,symlinkSync,writeFileSync
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDosCatalog,readDosPackage} from '../src/catalog.js';
import {packDosPackage} from '../src/package.js';

const id='harbor.tides';
function fixture(t) {
  const base=mkdtempSync(join(tmpdir(),'d13-catalog-'));
  t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:5}));
  const root=join(base,'catalog'),inbox=join(base,'inbox'),directory=join(base,'app');
  mkdirSync(inbox);
  mkdirSync(directory);
  const catalog=createDosCatalog({root});
  function build(version='1.2.0',options={}) {
    const manifest={schema:1,id,title:'Tides',author:'North Wharf',description:'Check the harbor levels.',
      entry:'START.BAT',version,storage:'scratch',display:'vga',...options};
    writeFileSync(join(directory,'START.BAT'),'@echo off\r\necho '+version+'\r\n');
    return packDosPackage({directory,manifest,files:['START.BAT']});
  }
  const add=bytes=>catalog.install(bytes,catalog.plan(bytes).reviewId);
  return {catalog,root,inbox,base,build,add};
}

test('read-only review, inspection and invalid approval do not create a catalog',t=>{
  const {catalog,root,build,inbox}=fixture(t);
  const archive=build('1.2.0',{grants:['time','identity']});
  writeFileSync(join(inbox,'tides.tafdos'),archive);
  const plan=catalog.plan(archive);
  assert.equal(plan.action,'install');
  assert.deepEqual(plan.addedGrants,['identity','time']);
  assert.deepEqual(plan.removedGrants,[]);
  assert.equal(plan.current,null);
  assert.equal(plan.files.length,1);
  assert.equal(plan.entries,undefined);
  assert.deepEqual(catalog.list(),[]);
  assert.equal(catalog.discover(inbox)[0].status,'available');
  const other=build('1.2.0',{grants:['clipboard-write']});
  assert.throws(()=>catalog.install(other,plan.reviewId),/expired/);
  assert.throws(()=>catalog.install(archive),/review/);
  assert.throws(()=>catalog.install(archive,plan.sha256),/expired/);
  assert.throws(()=>catalog.planRemove(id));
  assert.throws(()=>catalog.planRollback(id));
  assert.equal(existsSync(root),false);
  plan.manifest.grants.push('messages');
  const installed=catalog.install(archive,plan.reviewId);
  assert.deepEqual(installed.manifest.grants,['identity','time']);
  assert.deepEqual(readFileSync(join(root,installed.sha256+'.tafdos')),archive);
  assert.equal(existsSync(join(root,'.writer')),false);
});

test('numeric updates and reversible removals report permission changes and retain immutable pins',t=>{
  const {catalog,root,build,add}=fixture(t);
  const first=add(build('1.2.0',{grants:['identity','time']}));
  const bytes=build('1.10.0',{grants:['time','storage'],storage:'private'});
  const upgrade=catalog.plan(bytes);
  assert.equal(upgrade.action,'update');
  assert.equal(upgrade.current.version,'1.2.0');
  assert.deepEqual(upgrade.addedGrants,['storage']);
  assert.deepEqual(upgrade.removedGrants,['identity']);
  catalog.install(bytes,upgrade.reviewId);
  const fresh=createDosCatalog({root});
  assert.equal(fresh.list()[0].previous,first.sha256);
  assert.throws(()=>fresh.plan(bytes),/newer/);
  assert.throws(()=>fresh.plan(build('1.9.0')),/newer/);
  const old=fresh.planRollback(id);
  assert.equal(old.action,'rollback');
  assert.deepEqual(old.addedGrants,['identity']);
  assert.deepEqual(old.removedGrants,['storage']);
  assert.throws(()=>fresh.remove(id,old.reviewId),/expired/);
  fresh.rollback(id,old.reviewId);
  assert.equal(catalog.list()[0].sha256,first.sha256);
  assert.throws(()=>catalog.plan(build('1.10.0',{author:'Other'})),/known version/);
  const remove=catalog.planRemove(id);
  assert.deepEqual(remove.removedGrants,['identity','time']);
  catalog.remove(id,remove.reviewId);
  assert.deepEqual(catalog.list(),[]);
  assert.throws(()=>catalog.plan(build('1.2.0',{author:'Other'})),/known version/);
  const restore=fresh.planRollback(id);
  assert.equal(restore.action,'restore');
  assert.deepEqual(restore.addedGrants,['identity','time']);
  fresh.rollback(id,restore.reviewId);
  assert.equal(catalog.list()[0].sha256,first.sha256);
  assert.throws(()=>catalog.remove(id,remove.reviewId),/expired/);
});

test('review binds the catalog root and state, and a contending writer cannot release another lock',t=>{
  const {base,catalog,root,build,add}=fixture(t);
  const release=build(),other=join(base,'different');
  const approval=catalog.plan(release).reviewId;
  assert.throws(()=>createDosCatalog({root:other}).install(release,approval),/expired/);
  assert.equal(existsSync(other),false);
  add(build('1.0.0',{id:'river.guide',title:'River guide'}));
  assert.throws(()=>catalog.install(release,approval),/expired/);
  const token=catalog.plan(release).reviewId;
  const lock=join(root,'.writer');
  mkdirSync(lock);
  const before=readdirSync(root).sort();
  assert.throws(()=>catalog.install(release,token),{code:'EEXIST'});
  assert.deepEqual(readdirSync(root).sort(),before);
  assert.equal(catalog.list().length,1);
  rmSync(lock,{recursive:true});
  catalog.install(release,token);
  assert.deepEqual(catalog.list().map(row=>row.manifest.id),[id,'river.guide']);
  assert.deepEqual(catalog.list('WhArF').map(row=>row.manifest.id),[id,'river.guide']);
  assert.deepEqual(catalog.list('TIDES').map(row=>row.manifest.id),[id]);
  assert.throws(()=>catalog.list('a'.repeat(129)));
});

test('changed, linked or substituted installed content blocks use and never publishes a pending update',t=>{
  const {root,catalog,build,add}=fixture(t);
  const installed=add(build()),next=build('2.0.0');
  const archive=join(root,installed.sha256+'.tafdos');
  const token=catalog.plan(next),registry=join(root,'catalog.json');
  const before=readFileSync(registry);
  writeFileSync(archive,next);
  assert.throws(()=>catalog.list(),/archive changed/);
  assert.throws(()=>catalog.launch(id,{expected:installed.sha256}),/archive changed/);
  assert.throws(()=>catalog.install(next,token.reviewId),/archive changed/);
  assert.deepEqual(readFileSync(registry),before);
  writeFileSync(archive,build());
  const target=join(root,token.sha256+'.tafdos');
  writeFileSync(target,'wrong archive');
  assert.throws(()=>catalog.install(next,token.reviewId),/archive changed/);
  assert.equal(existsSync(join(root,'.writer')),false);
  assert.deepEqual(readFileSync(registry),before);
  linkSync(archive,join(root,'second-reference'));
  assert.throws(()=>catalog.list(),/linked/);
});

test('discovery compares releases, flags conflicting bytes and never follows package links',t=>{
  const {root,catalog,inbox,build,add}=fixture(t);
  const current=build();
  add(current);
  const records=[
    ['a',current,'installed'],['b',build('1.1.9'),'older'],['c',build('1.10.0'),'update'],
    ['d',build('1.0.0',{id:'other.app'}),'available']
  ];
  for (const [name,data] of records) writeFileSync(join(inbox,name+'.tafdos'),data);
  writeFileSync(join(inbox,'skip.txt'),'ignored');
  const result=catalog.discover(inbox);
  assert.deepEqual(result.map(r=>r.status),records.map(r=>r[2]));
  assert.equal(result[0].sha256,catalog.list()[0].sha256);
  writeFileSync(join(inbox,'a.tafdos'),build('1.2.0',{title:'Impostor'}));
  assert.equal(catalog.discover(inbox)[0].status,'conflict');
  const duplicate=join(inbox,'copy.TAFDOS');
  writeFileSync(duplicate,current);
  assert.throws(()=>catalog.discover(inbox),/duplicate/);
  rmSync(duplicate);
  linkSync(join(inbox,'a.tafdos'),duplicate);
  assert.throws(()=>catalog.discover(inbox),/linked/);
  const alias=join(root,'alias');
  symlinkSync(inbox,alias,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>catalog.discover(alias),/unsafe/);
  assert.equal(catalog.list()[0].manifest.title,'Tides');
});

test('launch rejects stale selections, missing identities, profile overrides and undeclared services',t=>{
  const {catalog,build,add}=fixture(t);
  const {sha256:expected}=add(build('1.0.0',{storage:'private',grants:['time']}));
  for (const options of [
    {},{expected:'0'.repeat(64)},{expected,doorApi:()=>{}},{expected,command:'OTHER.BAT'},
    {expected,api:{grants:['identity']}},{expected,owner:42},{expected,generation:'generation'}
  ]) assert.throws(()=>catalog.launch(id,options),/selection|unsupported|unrequested|account/);
});

test('discovery respects historical version pins after update, rollback and removal',t=>{
  const {inbox,catalog,build,add}=fixture(t);
  const original=build('1.0.0'),revision=build('2.0.0');
  add(original);
  add(revision);
  const status=data=>{
    writeFileSync(join(inbox,'candidate.tafdos'),data);
    return catalog.discover(inbox)[0].status;
  };
  assert.equal(status(original),'older');
  assert.equal(status(build('1.0.0',{title:'Changed'})),'conflict');
  catalog.rollback(id,catalog.planRollback(id).reviewId);
  assert.equal(status(revision),'update');
  assert.equal(status(build('2.0.0',{grants:['identity']})),'conflict');
  catalog.remove(id,catalog.planRemove(id).reviewId);
  assert.equal(status(original),'available');
  assert.equal(status(build('1.0.0',{storage:'private'})),'conflict');
});

test('source and registry resolution check actual native directories, including literal backslashes',t=>{
  const {base,build,catalog,inbox}=fixture(t);
  const release=build();
  const name=process.platform==='win32' ? 'nested' : 'dir\\nested';
  const path=join(base,name);
  const local=createDosCatalog({root:path});
  local.install(release,local.plan(release).reviewId);
  assert.ok(existsSync(join(path,'catalog.json')));
  assert.equal(local.list().length,1);
  assert.deepEqual(catalog.list(),[]);
  if (process.platform!=='win32') assert.equal(existsSync(join(base,'dir')),false);
  writeFileSync(join(inbox,'tides.tafdos'),release);
  assert.throws(()=>catalog.discover(''));
  const link=join(base,'symlink');
  symlinkSync(inbox,link,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>readDosPackage(join(link,'tides.tafdos')),/unsafe/);
});

test('exhausting the revision counter leaves the registry and archive directory unchanged',t=>{
  const {catalog,root,build,add}=fixture(t);
  add(build());
  const file=join(root,'catalog.json');
  const index=JSON.parse(readFileSync(file));
  index.revision=Number.MAX_SAFE_INTEGER;
  writeFileSync(file,JSON.stringify(index));
  const previous=readdirSync(root).sort();
  const next=build('2.0.0');
  assert.throws(()=>catalog.install(next,catalog.plan(next).reviewId),/capacity/);
  assert.deepEqual(readdirSync(root).sort(),previous);
  assert.deepEqual(JSON.parse(readFileSync(file)),index);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {existsSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('catalog CLI previews without side effects, binds reviews and requires explicit restore',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'taf-cli-')),root=join(cwd,'catalog');
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  function cli(...args) {
    const reject=args[0]===false;
    if (reject) args.shift();
    const r=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/catalog.mjs',import.meta.url)),...args],{cwd,encoding:'utf8'});
    assert.equal(r.status,reject?1:0,r.stderr);
    if (!reject) return JSON.parse(r.stdout);
  }
  const id='bay.news',pkg='news.tafdos';
  const manifest={schema:1,id,title:'Bay News',author:'Bay',version:'1.0.0',
    entry:'READ.BAT',description:'Headlines',display:'vga',storage:'scratch'};
  const descriptor=join(cwd,'news.json');
  writeFileSync(descriptor,JSON.stringify({manifest,files:['READ.BAT']}));
  writeFileSync(join(cwd,'READ.BAT'),'@echo Headline\r\n');
  const info=cli('pack',descriptor,pkg);
  cli(false,'pack',descriptor,pkg);
  assert.deepEqual(cli('inspect',pkg),info);
  assert.equal(cli('discover',root,cwd)[0].status,'available');
  const {reviewId}=cli('plan',root,pkg);
  cli(false,'install',root,pkg);
  cli(false,'install',root,pkg,'0'.repeat(64));
  assert.equal(existsSync(root),false);
  cli('install',root,pkg,reviewId);
  assert.equal(cli('list',root,'HEAD')[0].sha256,info.sha256);
  const remove=cli('remove',root,id);
  assert.equal(cli('list',root).length,1);
  cli('remove',root,id,remove.reviewId);
  assert.deepEqual(cli('list',root),[]);
  const restore=cli('rollback',root,id);
  assert.equal(restore.action,'restore');
  cli('rollback',root,id,restore.reviewId);
  assert.equal(cli('list',root)[0].manifest.id,id);
  const tampered=readFileSync(join(cwd,pkg));
  tampered[tampered.length-1]^=1;
  writeFileSync(join(cwd,pkg),tampered);
  cli(false,'inspect',pkg);
  cli(false,'discover',root,cwd);
});

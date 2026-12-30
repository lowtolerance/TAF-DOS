import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openGame, transactionPath } from '../src/storage.js';
import { makeDisk } from '../src/disk.js';

function fixture(t) {
  const parent = mkdtempSync(join(tmpdir(),'taf-storage-'));
  t.after(() => rmSync(parent,{recursive:true,force:true}));
  const root=join(parent,'game');
  mkdirSync(join(root,'sub'),{recursive:true});
  const file=join(root,'sub','Score.Dat');
  writeFileSync(file,'first');
  return {root,file};
}
function change(game) {
  game.disk.set(makeDisk([{path:'SUB/SCORE.DAT',data:Buffer.from('second')},
    {path:'SUB/SAVE.BIN',data:Buffer.from([0,254])}]));
}

test('successful swaps preserve existing host case and import new saves',t => {
  const {root,file}=fixture(t);
  const g=openGame(root);
  change(g);
  g.commit();
  assert.equal(readFileSync(file,'utf8'),'second');
  assert.deepEqual(readFileSync(join(root,'sub','SAVE.BIN')),Buffer.from([0,254]));
  assert.ok(!existsSync(transactionPath(root)));
});

test('external edits, bad media, links and incomplete swaps fail closed',t => {
  const {root,file}=fixture(t);
  const g=openGame(root);
  change(g);
  writeFileSync(file,'external');
  assert.throws(g.commit,/changed/);
  assert.equal(readFileSync(file,'utf8'),'external');
  assert.ok(!existsSync(transactionPath(root)));
  g.disk.fill(0);
  assert.throws(g.commit,/geometry/);
  const other=openGame(root);
  change(other);
  mkdirSync(transactionPath(root));
  assert.throws(other.commit,/EEXIST/);
  assert.ok(existsSync(transactionPath(root)));
  linkSync(file,join(root,'alias'));
  assert.throws(()=>openGame(root),/ordinary/);
});

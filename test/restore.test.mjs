import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('rollback verifies the current revision, preserves a backup, and pauses publishing', () => {
  const root = mkdtempSync(join(tmpdir(), 'bond-rollback-test-'));
  try {
    const catalog = JSON.parse(readFileSync(new URL('../data/bonds.json', import.meta.url)));
    for (const dir of ['tools','site','public','worker/backups']) mkdirSync(join(root,dir), { recursive:true });
    for (const file of ['tools/restore-master.mjs','tools/discover.mjs','site/catalog.mjs','site/engine.mjs']) {
      cpSync(new URL('../'+file,import.meta.url),join(root,file));
    }
    const write = (path,value) => writeFileSync(join(root,path),JSON.stringify(value));
    const read = path => JSON.parse(readFileSync(join(root,path)));
    write('public/bonds.json',{...catalog,revision:3});
    write('worker/backups/revision-2.json',catalog);
    write('worker/state.json',{revisionHistory:[]});
    assert.throws(() => execFileSync('node',[join(root,'tools/restore-master.mjs'),'2','4'],{stdio:'pipe'}));
    assert.equal(read('public/bonds.json').revision,3);
    execFileSync('node',[join(root,'tools/restore-master.mjs'),'2','3']);
    assert.equal(read('public/bonds.json').revision,4);
    assert.equal(read('worker/backups/revision-3.json').revision,3);
    assert.equal(read('worker/state.json').paused,true);
    assert.equal(read('worker/state.json').revisionHistory[0].restoredFrom,2);
  } finally { rmSync(root,{recursive:true,force:true}); }
});

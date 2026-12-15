import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { validateCatalog } from '../site/catalog.mjs';
import { fingerprint } from './discover.mjs';

if (!/^\d+$/.test(process.argv[2] ?? '') || !/^\d+$/.test(process.argv[3] ?? '')) {
  throw new Error('Usage: node tools/restore-master.mjs TARGET_REVISION EXPECTED_CURRENT_REVISION');
}
const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const write = (path, data) => writeFile(new URL(path, import.meta.url), JSON.stringify(data, null, 2) + '\n');
const master = await read('../public/bonds.json');
const backup = await read('../worker/backups/revision-' + process.argv[2] + '.json');
const state = await read('../worker/state.json');
if (master.revision !== Number(process.argv[3]) || backup.revision >= master.revision) throw new Error('Revision changed or target is not older');
validateCatalog(backup);
validateCatalog(master);
const now = new Date();
const restored = { ...backup, updated: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(now),
  revision: master.revision + 1 };
validateCatalog(restored);
await mkdir(new URL('../worker/backups/', import.meta.url), { recursive: true });
await write('../worker/backups/revision-' + master.revision + '.json', master);
state.paused = true;
state.revisionHistory.push({ revision: restored.revision, restoredFrom: backup.revision, publishedAt: now.toISOString(),
  previousHash: fingerprint(JSON.stringify(master)), changes: [] });
await write('../worker/state.json', state);
await write('../public/bonds.json', restored);
try {
  const status = await read('../public/status.json');
  await write('../public/status.json', { ...status, publishedRevision: restored.revision, sourceStatus: 'partial' });
} catch (error) { if (error.code !== 'ENOENT') throw error; }
console.log('Rollback prepared as revision ' + restored.revision + '. Publish files together in a single commit.');

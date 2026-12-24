import { spawnSync } from 'node:child_process';
import { readFile, writeFile, rename, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateCatalog } from '../site/catalog.mjs';
import { day, iso, schedule } from '../site/engine.mjs';
import { discovery, fingerprint, sourceReader } from './discover.mjs';
import { refreshMarket } from './update-market.mjs';

import { checkProduction, CATALOG_URL } from './production-health.mjs';
import { recordSoak, recordRecoverySoak } from './soak-v43.mjs';
const ROOT = new URL('../', import.meta.url);
const toFile = path => fileURLToPath(new URL(path, ROOT));
const RULES = ['series', 'isin', 'coupon schedule', 'issue and maturity', 'payments',
  'XI', 'lock-up', 'business-day convention'];
const isoTime = date => date.toISOString();
const localDay = date => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(date);
const digest = value => fingerprint(JSON.stringify(value));
const by = values => [...new Set(values)];
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const isChecksumValid = value => {
  if (typeof value !== 'string' || !/^TH[A-Z0-9]{9}[0-9]$/.test(value)) return false;
  const digits = value.replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
  return Array.from(digits).reverse().reduce((sum, ch, i) => {
    const n = Number(ch) * (i % 2 === 0 ? 1 : 2);
    return sum + (n > 9 ? n - 9 : n);
  }, 0) % 10 === 0;
};

export function blankState() {
  return { sourceFingerprints: {}, checks: {}, pending: {}, lastChecked: null, lastSuccessfulCheck: null,
    lastSchedulerRun: null, lastSuccessfulScheduledCheck: null, lastDeepCheck: null,
    failureStreak: 0, outbox: {}, revisionHistory: [] };
}

export function backupClockRun(env) {
  const { GITHUB_EVENT_NAME:event, GITHUB_ACTOR:actor, GITHUB_REPOSITORY_OWNER:owner,
    GITHUB_RUN_ATTEMPT:attempt, GITHUB_RUN_ID:runId, BOND_CLOCK_TICKET:ticket } = env;
  return event === 'workflow_dispatch' && !!owner && actor === owner && attempt === '1' &&
    /^\d+$/.test(runId ?? '') && /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(ticket ?? '')
    ? { runId, ticket } : null;
}

function pending(state, key, fields, now) {
  const old = state.pending[key];
  const record = { ...fields, state: 'PENDING', firstSeen: old?.firstSeen ?? now, lastChecked: now };
  state.pending[key] = record;
  const stamp = digest(fields).slice(0, 24);
  if (old?.eventKey !== stamp) {
    const kind = key.startsWith('series:') ? 'new series' : 'review needed';
    state.outbox[stamp] ??= { id: stamp, kind, summary: fields.reason, sources: fields.sources ?? [] };
  }
  record.eventKey = stamp;
}

const sourceList = events => by(events.map(event => event.url));

function fromRegistrar(base, normalized, observed, holidays, now) {
  const updated = structuredClone(base);
  const bonds = schedule(normalized, holidays);
  const sourceURLs = sourceList(observed);
  const reject = reason => ({ reason, sources: sourceURLs });
  const ids = by(observed.map(event => event.isin).filter(Boolean));
  if (ids.length !== 1 || !isChecksumValid(ids[0])) return reject('ISIN missing, invalid or conflicting in BOT calendar');
  if (base.isin && ids[0] !== base.isin) return reject('BOT ISIN conflicts with the published ISIN');
  const duplicate = new Set();
  const ordinal = observed.filter(event => {
    const key = [event.event, event.date, event.isin].join('/');
    if (duplicate.has(key)) return false;
    duplicate.add(key);
    return true;
  });
  const payments = ordinal.filter(event => event.event === 'PI');
  const holds = ordinal.filter(event => event.event === 'XP');
  if (holds.length > 1) return reject('Conflicting principal lock dates');
  for (const held of holds) {
    const lower = day(base.firstSale), maturity = day(base.maturity);
    if (day(held.date) < lower || day(held.date) >= maturity ||
      (base.principalCutoff && base.principalCutoff !== held.date)) return reject('Principal lock date conflicts with the published terms');
    if (!base.principalCutoff) {
      updated.principalCutoff = held.date;
      updated.cutoffSources = by([...(updated.cutoffSources ?? []), held.url]);
    }
  }
  const cutoffMap = new Map();
  for (const event of ordinal.filter(item => item.event === 'XI')) {
    const when = day(event.date);
    const openCoupon = bonds.find(coupon => coupon.end > when);
    if (!openCoupon || when < openCoupon.start) return reject('XI event is outside the contracted coupon dates');
    const key = iso(openCoupon.end);
    const prior = cutoffMap.get(key);
    if (prior && prior.date !== event.date) return reject('Multiple XI dates for one coupon in the source calendar');
    cutoffMap.set(key, event);
    if (openCoupon.cutoff !== null && openCoupon.cutoff !== when) return reject('BOT XI date conflicts with the published XI date');
  }
  for (const [due, cutoff] of cutoffMap) {
    const coupon = bonds.find(row => iso(row.end) === due);
    if (coupon.cutoff !== null) continue;
    if (!payments.some(event => event.date === due || event.date === iso(coupon.pay))) {
      return reject('Awaiting the corresponding published coupon payment event to pair with XI');
    }
    if (Array.isArray(updated.coupons)) updated.coupons.find(row => row.end === due).cutoff = cutoff.date;
    else (updated.cutoffs ??= {})[due] = cutoff.date;
    updated.cutoffSources = by([...(updated.cutoffSources ?? []), cutoff.url]);
  }
  for (const event of payments) {
    const exact = bonds.filter(row => event.date === iso(row.end) || event.date === iso(row.pay));
    if (exact.length !== 1) return reject('Published PI does not uniquely match the contracted/adjusted payment schedule');
    const coupon = exact[0];
    if (event.date === iso(coupon.end)) continue;
    const due = iso(coupon.end);
    if (Array.isArray(updated.coupons)) updated.coupons.find(row => row.end === due).pay = event.date;
    else (updated.payments ??= {})[due] = event.date;
  }
  if (!updated.isin) {
    updated.isin = ids[0];
    updated.isinStatus = 'verified';
  }
  if (same(base, updated)) return {};
  updated.lastVerified = now;
  updated.sources = by([...updated.sources, ...sourceURLs]);
  return { updated, evidence: ordinal.map(({url, hash, row, event, date}) => ({url, hash, row, event, date})) };
}

export function reconcile(previous, oldState, report, options = {}) {
  const last = validateCatalog(previous);
  const date = options.now ?? new Date();
  const now = isoTime(date), verifiedDate = localDay(date);
  const state = structuredClone(oldState ?? blankState());
  const next = structuredClone(previous), changes = [], accepted = new Set();
  state.lastChecked = now;
  if (options.scheduled) state.lastSchedulerRun = now;
  if (options.backupClock) state.lastBackupClockRun = { ...options.backupClock, checkedAt: now };
  if (options.deep) state.lastDeepCheck = now;
  for (const [url, observation] of Object.entries(report.sources)) state.checks[url] = observation;
  const healthy = report.status === 'complete' && options.productionOK && (options.errors?.length ?? 0) === 0;
  if (healthy) {
    state.lastSuccessfulCheck = now;
    if (options.scheduled) state.lastSuccessfulScheduledCheck = now;
    if (options.backupClock) state.lastSuccessfulBackupClockCheck = now;
  }
  state.failureStreak = healthy ? 0 : state.failureStreak + 1;
  if (healthy && options.scheduled) state.schedulerIncident = null;
  const nativeSuccess = Date.parse(state.lastSuccessfulScheduledCheck);
  if (options.backupClock && Number.isFinite(nativeSuccess) && +date - nativeSuccess >= 60 * 60_000 &&
      !state.schedulerIncident) {
    const id = 'scheduler-delay-' + digest(state.lastSuccessfulScheduledCheck).slice(0, 12);
    state.schedulerIncident = { id, firstDetectedAt: now };
    state.outbox[id] ??= { id, kind: 'scheduler delay',
      summary: 'GitHub schedule has not completed a successful check for at least one hour. The fallback clock has invoked the worker; check the workflow history.',
      sources: ['https://github.com/siegfriedken/thai-gov-bond-master/actions/workflows/bond-master.yml'] };
  }
  if (state.failureStreak === 3) {
    const id = 'source-failure-' + digest(now).slice(0, 12);
    state.outbox[id] = { id, kind: 'consecutive check failures',
      summary: 'Official sources or production catalog failed three consecutive checks.',
      sources: by(report.errors.map(item => item.url).concat(options.productionOK ? [] : [CATALOG_URL])) };
  }
  for (const entry of report.documents) {
    const old = state.sourceFingerprints[entry.url];
    if (old && old.hashBasis === entry.hashBasis && old.hash !== entry.hash && entry.kind !== 'xi') {
      pending(state, 'source:' + entry.url, { discovered: 'DISCOVERED', reason: 'Changed official ' + entry.kind +
        ' requires matching source evidence and review', fields: entry.kind === 'holidays' ? ['bank holidays'] : RULES,
      sources: [entry.url], sourceHash: entry.hash }, now);
    }
    const evidence = entry.facts ? { hash: entry.hash, observedAt: now, facts: entry.facts } : null;
    // Never reconstruct old evidence from today's response. Once a baseline
    // exists, Git history keeps all observed revisions available for review.
    const previousEvidence = evidence && old?.hash !== entry.hash ? old?.evidence ?? null : old?.previousEvidence ?? null;
    state.sourceFingerprints[entry.url] = { hash: entry.hash, hashBasis: entry.hashBasis,
      lastChecked: now, lastVerified: old?.hash === entry.hash ? old.lastVerified : null,
      ...(evidence ? {
        evidence: old?.evidence?.hash === entry.hash ? old.evidence : evidence,
        previousEvidence
      } : {}) };
  }
  for (const entry of report.candidates) {
    if (!last.series.some(row => row.symbol === entry.symbol)) pending(state, 'series:' + entry.symbol,
      { discovered: 'DISCOVERED', reason: 'New symbol ' + entry.symbol + ' requires matching issue terms and BOT authority',
        fields: RULES, sources: entry.sources }, now);
  }
  for (const article of report.announcements.filter(item => !item.symbols.length)) {
    pending(state, 'announcement:' + article.url, { discovered: 'DISCOVERED',
      reason: 'New official announcement without identifiable bond symbols in HTML', sources: [article.url] }, now);
  }
  for (const problem of options.errors ?? []) {
    pending(state, 'parse:' + problem.url, { discovered: 'DISCOVERED', reason: problem.error,
      fields: ['XI', 'payment schedule'], sources: [problem.url] }, now);
  }

  const mayPublish = !state.paused && !options.holdPublication && options.productionOK && report.status === 'complete' && !options.errors?.length;
  const events = options.events ?? [];
  const grouped = new Map();
  for (const event of events) {
    if (!grouped.has(event.symbol)) grouped.set(event.symbol, []);
    grouped.get(event.symbol).push(event);
  }
  if (mayPublish) for (const base of next.series.slice()) {
    if (!grouped.has(base.symbol) || base.status !== 'verified') continue;
    const patch = fromRegistrar(base, last.series.find(row => row.symbol === base.symbol), grouped.get(base.symbol), last.holidays, verifiedDate);
    const key = 'registrar:' + base.symbol;
    if (patch.reason) {
      pending(state, key, { discovered: 'DISCOVERED', reason: base.symbol + ' · ' + patch.reason,
        fields: ['ISIN', 'XI', 'payment schedule'], sources: patch.sources }, now);
      continue;
    }
    delete state.pending[key];
    if (!patch.updated) continue;
    const index = next.series.findIndex(row => row.symbol === base.symbol);
    const trial = structuredClone(next);
    trial.series[index] = patch.updated;
    try { validateCatalog(trial); }
    catch {
      pending(state, key, { discovered: 'DISCOVERED', reason: base.symbol + ' · registrar update failed catalog validation',
        fields: ['ISIN', 'XI', 'payment schedule'], sources: sourceList(grouped.get(base.symbol)) }, now);
      continue;
    }
    next.series[index] = patch.updated;
    accepted.add(base.symbol);
    changes.push({ symbol: base.symbol, states: ['DISCOVERED', 'PENDING', 'VERIFIED', 'PUBLISHED'], evidence: patch.evidence });
  }
  if (mayPublish) for (const entry of options.reviewed ?? []) {
    const symbol = entry.record?.symbol;
    const existing = next.series.find(row => row.symbol === symbol);
    const key = 'reviewed:' + (symbol ?? 'invalid');
    const reviewHash = digest(entry);
    if (state.revisionHistory.some(revision => revision.changes.some(change => change.reviewHash === reviewHash))) continue;
    try {
      if (!entry.approved || accepted.has(symbol) || entry.record.status !== 'verified' || !isChecksumValid(entry.record.isin) ||
        (existing ? entry.previousHash !== digest(existing) : entry.previousHash !== null)) throw new Error('Terms conflict with current catalog or lack review approval');
      if (!Array.isArray(entry.evidence) || !entry.evidence.some(x => /(^|\.)pdmo\.go\.th$/.test(new URL(x.url).hostname)) ||
        !entry.evidence.some(x => /(^|\.)bot\.or\.th$/.test(new URL(x.url).hostname)) ||
        !entry.evidence.every(x => x.quote && /^[a-f0-9]{64}$/.test(x.hash) && entry.record.sources.includes(x.url) && options.evidence?.[x.url] === x.hash)) {
        throw new Error('Issue terms must match the current SHA-256 hashes and reviewed citations from PDMO and BOT');
      }
      const trial = structuredClone(next);
      const row = { ...entry.record, lastVerified: verifiedDate };
      trial.series = next.series.filter(bond => bond.symbol !== symbol).concat(row);
      validateCatalog(trial);
      next.series = trial.series;
      delete state.pending['series:' + symbol];
      delete state.pending[key];
      accepted.add(symbol);
      changes.push({ symbol, states: ['DISCOVERED', 'PENDING', 'VERIFIED', 'PUBLISHED'], evidence: entry.evidence, reviewHash });
    } catch (error) {
      pending(state, key, { discovered: 'DISCOVERED', reason: (symbol ?? 'Record') + ' · ' + error.message,
        fields: RULES, sources: entry.evidence?.map(row => row.url) ?? [] }, now);
    }
  }
  const approvedCalendar = options.reviewedCalendar;
  if (mayPublish && approvedCalendar?.approved && !same(next.calendar, approvedCalendar.calendar)) {
    const evidence = approvedCalendar.evidence;
    const key = 'reviewed:bank-holidays';
    try {
      if (approvedCalendar.previousHash !== digest(next.calendar) || !evidence.quote || !/^[a-f0-9]{64}$/.test(evidence.hash) ||
        !/^https:\/\/www\.bot\.or\.th\//.test(evidence.url) ||
        !approvedCalendar.calendar.sources.includes(evidence.url) ||
        options.evidence?.[evidence.url] !== evidence.hash) throw new Error('Holiday calendar evidence or previous revision does not match');
      validateCatalog({ ...next, calendar: approvedCalendar.calendar });
      next.calendar = approvedCalendar.calendar;
      delete state.pending[key];
      changes.push({ symbol: 'bank-holidays', states: ['DISCOVERED', 'PENDING', 'VERIFIED', 'PUBLISHED'], evidence: [evidence] });
    } catch (error) {
      pending(state, key, { discovered: 'DISCOVERED', reason: error.message,
        fields: ['bank holidays'], sources: evidence?.url ? [evidence.url] : [] }, now);
    }
  }
  if (changes.length) {
    next.revision += 1;
    next.updated = verifiedDate;
    const revision = { revision: next.revision, previousHash: digest(previous), publishedAt: now, changes };
    state.revisionHistory.push(revision);
    for (const { evidence } of changes) for (const row of evidence) {
      const record = state.sourceFingerprints[row.url];
      if (record?.hash === row.hash) record.lastVerified = now;
    }
    const id = 'published-' + next.revision;
    state.outbox[id] = { id, kind: 'important published change', summary: changes.map(row => row.symbol).join(', '),
      sources: by(changes.flatMap(row => row.evidence.map(entry => entry.url))) };
  }
  validateCatalog(next);
  const health = { schema: 1, intervalMinutes: 5, scheduled: !!state.lastSchedulerRun,
    lastSchedulerRun: state.lastSchedulerRun, lastChecked: now, lastSuccessfulCheck: state.lastSuccessfulCheck,
    lastSuccessfulScheduledCheck: state.lastSuccessfulScheduledCheck ?? null,
    lastBackupClockRun: state.lastBackupClockRun ?? null,
    lastSuccessfulBackupClockCheck: state.lastSuccessfulBackupClockCheck ?? null,
    publishedRevision: next.revision, sourceStatus: healthy ? 'complete' : 'partial',
    productionOK: !!options.productionOK, pending: Object.keys(state.pending).length,
    failures: state.failureStreak, sources: state.checks };
  return { next, state, health, changes };
}

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(toFile(path), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' && fallback !== undefined) return fallback; throw error; }
}
async function writeJson(path, record) {
  const pathToWrite = toFile(path);
  await writeFile(pathToWrite + '.pending', JSON.stringify(record, null, 2) + '\n');
  await rename(pathToWrite + '.pending', pathToWrite);
}
async function verifiedEvidence(docs, reader, errors) {
  const fetched = {};
  const items = new Map(docs.map(item => [item.url, item]));
  for (const [url] of items) {
    try {
      const kind = /\.pdf(?:$|[?#])/i.test(url) ? 'pdf' : 'html';
      fetched[url] = (await reader(url, kind)).hash;
    } catch (error) { errors.push({url, error: error.message}); }
  }
  return fetched;
}
async function readCalendars(files, dir, errors) {
  const events = [];
  for (let i = 0; i < files.length; i++) {
    const entry = files[i], year = /\/(25\d{2})-Intand/.exec(entry.url)?.[1];
    const path = join(dir, 'calendar-' + i + '.xlsx');
    await writeFile(path, entry.body);
    const run = spawnSync('python3', [toFile('tools/read-bot-events.py'), path, year], { encoding: 'utf8', maxBuffer: 3_000_000 });
    if (run.status !== 0) { errors.push({url: entry.url, error: 'BOT workbook format could not be validated'}); continue; }
    events.push(...JSON.parse(run.stdout).map(row => ({ ...row, url: entry.url, hash: entry.hash })));
  }
  return events;
}
export async function runUpdate() {
  const previous = await readJson('public/bonds.json');
  const state = await readJson('worker/state.json', blankState());
  const deep = process.env.BOND_FORCE_DEEP === 'true' || !state.lastDeepCheck || Date.now() - Date.parse(state.lastDeepCheck) >= 59 * 60_000;
  const reader = sourceReader();
  const [report, production, reviewed, reviewedCalendar] = await Promise.all([
    discovery(previous, fetch, { reader, deep }), checkProduction(previous), readJson('worker/reviewed.json', []),
    readJson('worker/reviewed-calendar.json', null)
  ]);
  const errors = [], dir = await mkdtemp(join(tmpdir(), 'thai-bond-master-'));
  try {
    const records = reviewed.filter(entry => !state.revisionHistory.some(rev => rev.changes.some(row => row.reviewHash === digest(entry))));
    const reviewDocs = records.flatMap(item => item.evidence ?? []);
    if (reviewedCalendar && !same(previous.calendar, reviewedCalendar.calendar)) reviewDocs.push(reviewedCalendar.evidence);
    const [events, evidence] = await Promise.all([readCalendars(report.calendarFiles, dir, errors),
      deep ? verifiedEvidence(reviewDocs, reader, errors) : {}]);
    const holdPublication = process.env.BOND_V43_OBSERVE === 'true';
    const result = reconcile(previous, state, report, { productionOK: production.ok, holdPublication, events, evidence,
      reviewed: deep ? records : [], reviewedCalendar: deep ? reviewedCalendar : null,
      errors, deep, scheduled: process.env.GITHUB_EVENT_NAME === 'schedule', backupClock: backupClockRun(process.env) });
    if (result.changes.length) {
      await mkdir(toFile('worker/backups'), { recursive: true });
      await writeJson('worker/backups/revision-' + previous.revision + '.json', previous);
      await writeJson('public/bonds.json', result.next);
    }
    if (holdPublication) {
      const before=await readJson('worker/soak-v43.json',null);
      const observation={now:result.health.lastChecked,runId:process.env.GITHUB_RUN_ID,
        automatic:process.env.GITHUB_EVENT_NAME==='schedule'||!!backupClockRun(process.env),
        healthy:result.health.sourceStatus==='complete'&&production.ok,deep,production,
        sourceErrors:report.errors.concat(errors).length,
        restricted:Object.values(result.health.sources).filter(x=>x.status==='restricted').length,
        publishedRevision:previous.revision};
      const soak=recordSoak(before,observation);
      if(JSON.stringify(before)!==JSON.stringify(soak))await writeJson('worker/soak-v43.json',soak);
      if (process.env.BOND_V431_RETEST === 'true') {
        const priorRetest=await readJson('worker/soak-v431.json',null);
        const retest=recordRecoverySoak(priorRetest,soak,{...observation,
          automatic:observation.automatic && process.env.GITHUB_RUN_ATTEMPT === '1'});
        if(JSON.stringify(priorRetest)!==JSON.stringify(retest))await writeJson('worker/soak-v431.json',retest);
      }
    }
    result.health.probe=production;
    result.health.publicationHeld=holdPublication;
    result.health.sourceCoverage={requiredStatus:report.status,errors:report.errors.concat(errors).length,
      restricted:Object.values(result.health.sources).filter(x=>x.status==='restricted').length};
    await writeJson('worker/state.json', result.state);
    await writeJson('public/status.json', result.health);
    const market = await refreshMarket({reader,force:process.env.BOND_FORCE_DEEP === 'true'});
    console.log(JSON.stringify({ run: process.env.GITHUB_RUN_ID ?? 'manual', ...result.health, market,
      errors: report.errors.concat(errors), changes: result.changes.map(change => change.symbol) }, null, 2));
  } finally { await rm(dir, { recursive: true, force: true }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runUpdate();


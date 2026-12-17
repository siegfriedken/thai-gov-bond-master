import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupClockRun, blankState, reconcile } from '../tools/update-master.mjs';
import { fingerprint } from '../tools/discover.mjs';
import { hasFreshScheduledCheck } from '../site/catalog.mjs';

const master = JSON.parse(readFileSync(new URL('../data/bonds.json', import.meta.url)));
const source = 'https://www.bot.or.th/content/dam/bot/calendar/2570-IntandRedeemSchedule_Th.xlsx';
const pdmo = 'https://www.pdmo.go.th/th/press-conference/9898';
const bot = 'https://www.bot.or.th/th/new-savings-bond.pdf';
const sourceHash = fingerprint('workbook test fixture');
const issuerHash = fingerprint('issuer test fixture'), registrarHash = fingerprint('registrar test fixture');
const now = new Date('2027-01-04T08:00:00Z');
const observe = options => ({ status:'complete', documents:[], candidates:[], announcements:[], sources:{}, errors:[], ...options });
const settings = options => ({ now, productionOK:true, errors:[], scheduled:true, deep:true, ...options });
const event = (kind, date) => ({ symbol:'SBST357A', isin:'TH062303F707', url:source, hash:sourceHash, row:90, event:kind, date });

test('matching XI plus payment adds verified row, audit and one publication alert', () => {
  const input = settings({events:[event('XI','2027-03-31'), event('PI','2027-04-30')]});
  const result = reconcile(master, blankState(), observe({documents:[{url:source, kind:'xi', hash:sourceHash}]}), input);
  assert.equal(result.next.revision, master.revision+1);
  assert.equal(result.next.series.find(x=>x.symbol==='SBST357A').cutoffs['2027-04-30'], '2027-03-31');
  assert.deepEqual(result.changes[0].states, ['DISCOVERED','PENDING','VERIFIED','PUBLISHED']);
  assert.equal(result.health.lastSuccessfulCheck, now.toISOString());
  assert.ok(result.health.scheduled);
  assert.equal(result.state.revisionHistory[0].previousHash,fingerprint(JSON.stringify(master)));
  const repeated = reconcile(result.next, result.state, observe(), input);
  assert.deepEqual(repeated.changes, []);
  assert.deepEqual(repeated.state.outbox, result.state.outbox);
});

test('XI conflict, missing counterpart and duplicate input do not replace verified data', () => {
  const existing = event('XI','2026-12-30');
  const changed = reconcile(master, blankState(), observe(),
    settings({events:[existing, existing, event('PI','2027-01-30')]}));
  assert.equal(changed.next.revision, master.revision);
  assert.match(changed.state.pending['registrar:SBST357A'].reason, /conflicts/);
  const missing = reconcile(master, blankState(), observe(), settings({events:[event('XI','2027-03-31')]}));
  assert.equal(missing.next.revision, master.revision);
  assert.match(missing.state.pending['registrar:SBST357A'].reason, /corresponding/);
});

test('new issue requires validated issuer and registrar evidence and protects ISIN uniqueness', () => {
  const known = master.series.find(x => x.symbol === 'SBST357A');
  const announcement = observe({candidates:[{symbol:'SBST358X', sources:[pdmo]}]});
  const detected = reconcile(master, blankState(), announcement, settings());
  assert.equal(detected.state.pending['series:SBST358X'].state,'PENDING');
  assert.deepEqual(detected.next,master);
  const record = {...known, symbol:'SBST358X', sources:[pdmo,bot], cutoffs:{}, cutoffSources:[]};
  const approved = { approved:true, previousHash:null, record, evidence:[
    {url:pdmo, hash:issuerHash, quote:'Issue terms'},
    {url:bot, hash:registrarHash, quote:'ISIN, XI, dates'}
  ]};
  const bad = reconcile(master, detected.state, announcement, settings({reviewed:[approved], evidence:{[pdmo]:'bad',[bot]:registrarHash}}));
  assert.equal(bad.next.revision,master.revision);
  assert.match(bad.state.pending['reviewed:SBST358X'].reason, /SHA-256/);
  const duplicate = reconcile(master, detected.state, announcement, settings({reviewed:[approved], evidence:{[pdmo]:issuerHash,[bot]:registrarHash}}));
  assert.equal(duplicate.next.revision,master.revision);
  const valid = {...approved, record:{...record,isin:'TH062303X708'}};
  const unused = Array.from({length:10},(_,i)=>'TH062303X70'+i).find(isin => {
    const nums=isin.replace(/[A-Z]/g, c=>c.charCodeAt(0)-55);
    return Array.from(nums).reverse().reduce((sum,d,i)=> {
      const x=Number(d)*(i%2?2:1);return sum+x-(x>9?9:0);
    },0)%10===0;
  });
  valid.record.isin=unused;
  const result = reconcile(master, detected.state, announcement, settings({reviewed:[valid],evidence:{[pdmo]:issuerHash,[bot]:registrarHash}}));
  assert.equal(result.next.series.length,23);
  assert.equal(result.next.revision,master.revision+1);
  assert.ok(!result.state.pending['series:SBST358X']);
});

test('announcement revisions and prolonged failures are quiet on repetition', () => {
  const baseline = reconcile(master, blankState(), observe({ documents:[{url:pdmo,kind:'terms',hash:'before'}]}), settings());
  const after = observe({ status:'partial', errors:[{url:bot}], documents:[{url:pdmo,kind:'terms',hash:'after'}]});
  let state = baseline.state;
  for (let i = 0; i < 5; i++) state = reconcile(master,state,after,settings({productionOK:false})).state;
  assert.equal(state.failureStreak,5);
  assert.equal(state.lastSuccessfulCheck,now.toISOString());
  assert.equal(Object.keys(state.outbox).length,2);
});

test('source outage and paused rollback hold data despite valid evidence', () => {
  const events=[event('XI','2027-03-31'),event('PI','2027-04-30')];
  for (const [state, report] of [[blankState(),observe({status:'partial'})],[{...blankState(),paused:true},observe()]]) {
    const result = reconcile(master,state,report,settings({events}));
    assert.deepEqual(result.next,master);
  }
});

test('a manual refresh cannot conceal a stale or failed scheduled check', () => {
  const initial = reconcile(master, blankState(), observe(), settings());
  assert.equal(initial.health.lastSuccessfulScheduledCheck, now.toISOString());
  assert.equal(hasFreshScheduledCheck(initial.health, master.revision, +now), true);
  assert.equal(hasFreshScheduledCheck(initial.health, master.revision + 1, +now), false);
  const later = new Date(+now + 16 * 60_000);
  const manual = reconcile(master, initial.state, observe(), settings({now:later, scheduled:false}));
  assert.equal(manual.health.lastSuccessfulCheck, later.toISOString());
  assert.equal(hasFreshScheduledCheck(manual.health, master.revision, +later), false);
  const failed = reconcile(master, initial.state, observe({status:'partial'}), settings({now:later}));
  const retry = reconcile(master, failed.state, observe(), settings({now:later, scheduled:false}));
  assert.equal(hasFreshScheduledCheck(retry.health, master.revision, +later), false);
  const recovered = reconcile(master, retry.state, observe(), settings({now:later}));
  assert.equal(hasFreshScheduledCheck(recovered.health, master.revision, +later), true);
});

test('the backup clock publishes its own heartbeat and manual runs cannot renew it', () => {
  const env = { GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_ACTOR:'owner', GITHUB_REPOSITORY_OWNER:'owner',
    GITHUB_RUN_ATTEMPT:'1', GITHUB_RUN_ID:'123', BOND_CLOCK_TICKET:'12345678-1234-4234-8234-123456789abc' };
  const clock = backupClockRun(env);
  assert.equal(clock.runId, '123');
  for (const fields of [{ BOND_CLOCK_TICKET:'' }, { GITHUB_ACTOR:'other' }, { GITHUB_RUN_ATTEMPT:'2' }]) {
    assert.equal(backupClockRun({ ...env, ...fields }), null);
  }
  const live = reconcile(master, blankState(), observe(), settings({ scheduled:false, backupClock:clock }));
  assert.equal(live.health.scheduled, false);
  assert.equal(live.health.lastBackupClockRun.ticket, env.BOND_CLOCK_TICKET);
  assert.equal(hasFreshScheduledCheck(live.health, master.revision, +now), true);
  const minutesLater = new Date(+now + 16 * 60000);
  const manual = reconcile(master, live.state, observe(), settings({ now:minutesLater, scheduled:false }));
  assert.equal(hasFreshScheduledCheck(manual.health, master.revision, +minutesLater), false);
});

test('notice evidence preserves the last observed facts without inventing missing historical facts', () => {
  const notice = (hash, numbers) => ({url:pdmo,kind:'announcement',hashBasis:'notice-content-v2',hash,
    facts:{symbols:['SBST357A'],numbers,attachments:[]}});
  const previous = blankState();
  previous.sourceFingerprints[pdmo] = {hash:'legacy',hashBasis:'notice-content-v2'};
  const first = reconcile(master,previous,observe({documents:[notice('a',['2.80'])]}),settings());
  assert.equal(first.state.sourceFingerprints[pdmo].previousEvidence,null);
  assert.deepEqual(first.next,master);
  const second = reconcile(master,first.state,observe({documents:[notice('b',['2.85'])]}),settings());
  assert.deepEqual(second.state.sourceFingerprints[pdmo].previousEvidence.facts.numbers,['2.80']);
  assert.deepEqual(second.state.sourceFingerprints[pdmo].evidence.facts.numbers,['2.85']);
  assert.equal(second.state.pending['source:'+pdmo].state,'PENDING');
  assert.deepEqual(second.next,master);
  const third = reconcile(master,second.state,observe({documents:[notice('b',['2.85'])]}),settings());
  assert.deepEqual(third.state.sourceFingerprints[pdmo].previousEvidence,second.state.sourceFingerprints[pdmo].previousEvidence);
  assert.deepEqual(third.state.outbox,second.state.outbox);
});

test('fallback detects prolonged native scheduler delay once per incident', () => {
  const first = reconcile(master,blankState(),observe(),settings());
  const backupClock = {runId:'123',ticket:'12345678-1234-4234-8234-123456789abc'};
  const run = (state, minutes, scheduled=false) => reconcile(master,state,observe(),
    settings({now:new Date(+now+minutes*60000),scheduled,backupClock:scheduled?null:backupClock}));
  const short = run(first.state,30);
  assert.equal(Object.keys(short.state.outbox).length,0);
  const delayed = run(short.state,61);
  const id = delayed.state.schedulerIncident.id;
  assert.equal(delayed.state.outbox[id].kind,'scheduler delay');
  delete delayed.state.outbox[id]; // simulate delivery
  const repeated = run(delayed.state,70);
  assert.equal(Object.keys(repeated.state.outbox).length,0);
  const recovered = run(repeated.state,71,true);
  assert.equal(recovered.state.schedulerIncident,null);
  const next = run(recovered.state,132);
  assert.notEqual(next.state.schedulerIncident.id,id);
});

import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const script = readFileSync(new URL('../ops/apps-script/Code.gs', import.meta.url), 'utf8');
const now = Date.parse('2026-12-16T02:00:00Z');

function fixture({ native = null, backup = null, previous = null, offset = 90_000, dispatchCode = 200, healthCode = 200 } = {}) {
  const saved = new Map([['BOND_MASTER_GITHUB_TOKEN', 'test-credential']]);
  if (previous !== null) saved.set('BOND_MASTER_CLOCK_LAST_ATTEMPT', String(previous));
  const requests = [], logs = [], triggers = [];
  const context = {
    Date: class extends Date { static now() { return now + offset; } },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => saved.get(key) ?? null,
      setProperty: (key, value) => saved.set(key, value)
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: name => ({timeBased: () => ({everyMinutes: minutes => ({create: () => {
        assert.equal(minutes, 5);
        const trigger = { getHandlerFunction: () => name, getUniqueId: () => 'clock-id' };
        triggers.push(trigger);
        return trigger;
      }})})})
    },
    UrlFetchApp: { fetch: (url, options) => {
      requests.push({ url, options });
      return options.method === 'post' ?
        { getResponseCode: () => dispatchCode, getContentText: () => '{"workflow_run_id":123}' } :
        { getResponseCode: () => healthCode, getContentText: () => JSON.stringify({ schema:1,
          lastSuccessfulScheduledCheck:native, lastSuccessfulBackupClockCheck:backup, sourceStatus:'complete', productionOK:true }) };
    } },
    Utilities: { getUuid: () => '00000000-0000-4000-8000-000000000001' },
    console: { info: message => logs.push(message) }
  };
  runInNewContext(script, context);
  return { ...context, requests, logs, triggers };
}

test('clock installs once and only its trigger can dispatch the existing worker', () => {
  const app = fixture();
  app.installBondMasterClock();
  app.installBondMasterClock();
  assert.equal(app.triggers.length, 1);
  assert.throws(() => app.runBondMasterClock(), /installed Bond Master clock/);
  assert.equal(app.requests.length, 0);
  app.runBondMasterClock({ triggerUid:'clock-id' });
  app.runBondMasterClock({ triggerUid:'clock-id' });
  assert.equal(app.requests.length, 2);
  assert.equal(app.requests[0].options.headers.Authorization, undefined);
  assert.equal(app.requests[1].options.followRedirects, false);
  assert.equal(JSON.parse(app.requests[1].options.payload).ref, 'main');
  assert.match(app.logs.at(-1), /Run 123/);
  assert.doesNotMatch(app.logs.join(' '), /test-credential/);
});

test('a fresh GitHub cron check suppresses the fallback dispatch', () => {
  const app = fixture({ native:new Date(now + 60_000).toISOString() });
  app.installBondMasterClock();
  app.runBondMasterClock({ triggerUid:'clock-id' });
  assert.equal(app.requests.length, 1);
  assert.match(app.logs.at(-1), /automatic check already succeeded/);
});

test('health and dispatch errors are visible without printing the credential', () => {
  for (const [settings, expected, requestCount] of [
    [{ healthCode:503 }, /health check returned HTTP 503/, 1],
    [{ dispatchCode:403 }, /dispatch returned HTTP 403/, 2]
  ]) {
    const app = fixture(settings);
    app.installBondMasterClock();
    assert.throws(() => app.runBondMasterClock({ triggerUid:'clock-id' }), expected);
    assert.equal(app.requests.length, requestCount);
    assert.doesNotMatch(app.logs.join(' '), /test-credential/);
  }
});


test('previous-slot native success never suppresses backup, even within 15 minutes', () => {
  for (const age of [1, 60_000, 299_999, 600_000]) {
    const app = fixture({native:new Date(now-age).toISOString()});
    app.installBondMasterClock();
    app.runBondMasterClock({triggerUid:'clock-id'});
    assert.equal(app.requests.length,2);
    assert.match(app.requests[0].url, /\?slot=\d+$/);
  }
});

test('same-slot backup success suppresses duplicate, but future timestamp does not', () => {
  const good=fixture({backup:new Date(now+20_000).toISOString()});
  good.installBondMasterClock();good.runBondMasterClock({triggerUid:'clock-id'});
  assert.equal(good.requests.length,1);
  const future=fixture({native:new Date(now+120_000).toISOString()});
  future.installBondMasterClock();future.runBondMasterClock({triggerUid:'clock-id'});
  assert.equal(future.requests.length,2);
});

test('timer jitter across slot boundary does not swallow the next slot', () => {
  const app=fixture({previous:now-10_000,offset:5_000});
  app.installBondMasterClock();app.runBondMasterClock({triggerUid:'clock-id'});
  assert.equal(app.requests.length,2);
});

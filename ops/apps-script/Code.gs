const BOND_CLOCK = Object.freeze({
  tokenKey: 'BOND_MASTER_GITHUB_TOKEN',
  triggerKey: 'BOND_MASTER_CLOCK_ID',
  lastAttemptKey: 'BOND_MASTER_CLOCK_LAST_ATTEMPT',
  handler: 'runBondMasterClock',
  intervalMinutes: 5,
  statusUrl: 'https://raw.githubusercontent.com/siegfriedken/thai-gov-bond-master/main/public/status.json',
  dispatchUrl: 'https://api.github.com/repos/siegfriedken/thai-gov-bond-master/actions/workflows/bond-master.yml/dispatches'
});

function installBondMasterClock() {
  const properties = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    if (!properties.getProperty(BOND_CLOCK.tokenKey)) throw new Error('Set the GitHub token in Script Properties');
    const existing = ScriptApp.getProjectTriggers().find(trigger => trigger.getHandlerFunction() === BOND_CLOCK.handler);
    if (existing) {
      properties.setProperty(BOND_CLOCK.triggerKey, existing.getUniqueId());
      console.info('Bond Master clock already installed');
      return;
    }
    const trigger = ScriptApp.newTrigger(BOND_CLOCK.handler).timeBased().everyMinutes(BOND_CLOCK.intervalMinutes).create();
    try {
      properties.setProperty(BOND_CLOCK.triggerKey, trigger.getUniqueId());
    } catch (error) {
      ScriptApp.deleteTrigger(trigger);
      throw error;
    }
    console.info('Bond Master clock installed for every five minutes');
  } finally {
    lock.releaseLock();
  }
}

function runBondMasterClock(event) {
  const properties = PropertiesService.getScriptProperties();
  const triggerId = properties.getProperty(BOND_CLOCK.triggerKey);
  if (!triggerId || String(event?.triggerUid) !== triggerId) {
    throw new Error('This function must be run by the installed Bond Master clock');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const now = Date.now();
    const previous = Number(properties.getProperty(BOND_CLOCK.lastAttemptKey));
    const slot = Math.floor(now / (BOND_CLOCK.intervalMinutes * 60000));
    const inCurrentSlot = time => Number.isFinite(time) && time <= now &&
      Math.floor(time / (BOND_CLOCK.intervalMinutes * 60000)) === slot;
    if (inCurrentSlot(previous)) return;
    const token = properties.getProperty(BOND_CLOCK.tokenKey);
    if (!token) throw new Error('GitHub token is missing from Script Properties');
    const status = UrlFetchApp.fetch(BOND_CLOCK.statusUrl + '?slot=' + slot, {
      muteHttpExceptions: true, followRedirects: false, headers: { 'Cache-Control': 'no-cache' }
    });
    if (status.getResponseCode() !== 200) throw new Error('Bond Master health check returned HTTP ' + status.getResponseCode());
    const health = JSON.parse(status.getContentText());
    if (health.schema !== 1) throw new Error('Bond Master health payload has an unexpected schema');
    const scheduled = Date.parse(health.lastSuccessfulScheduledCheck);
    const backup = Date.parse(health.lastSuccessfulBackupClockCheck);
    // Coverage is measured in five-minute UTC slots, not a rolling 15-minute window.
    // Only a confirmed automatic success in this slot can suppress the fallback.
    if ((inCurrentSlot(scheduled) || inCurrentSlot(backup)) &&
        health.sourceStatus === 'complete' && health.productionOK === true) {
      console.info('Skipped fallback because an automatic check already succeeded in this slot');
      return;
    }
    const ticket = Utilities.getUuid();
    properties.setProperty(BOND_CLOCK.lastAttemptKey, String(now));
    const reply = UrlFetchApp.fetch(BOND_CLOCK.dispatchUrl, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' },
      payload: JSON.stringify({ ref: 'main', inputs: { clock_ticket: ticket } })
    });
    const code = reply.getResponseCode();
    if (code !== 204 && code !== 200) {
      const body = reply.getContentText();
      let message = '';
      try { message = String(JSON.parse(body).message || ''); } catch { /* non-JSON response */ }
      let reason = 'unspecified';
      if (/rate limit/i.test(message)) reason = 'API rate limit';
      else if (/resource not accessible by personal access token|insufficient permission/i.test(message)) reason = 'token lacks access to this repository or Actions';
      else if (/bad credentials|expired/i.test(message)) reason = 'invalid or expired token';
      else if (/organization|SSO|policy/i.test(message)) reason = 'account or organization policy';
      else if (/api version/i.test(message)) reason = 'API version rejected';
      else if (/site unavailable|unable to access this site/i.test(body)) reason = 'HTTP gateway access restriction';
      else if (!message) reason = 'non-JSON response';
      throw new Error('GitHub dispatch returned HTTP ' + code + ' (' + reason + ')');
    }
    let runId = null;
    if (code === 200) {
      try { runId = JSON.parse(reply.getContentText()).workflow_run_id; } catch { /* the ticket still correlates the run */ }
    }
    console.info('GitHub accepted the Bond Master timer request · ' + ticket +
      (Number.isSafeInteger(runId) && runId > 0 ? ' · Run ' + runId : ''));
  } finally {
    lock.releaseLock();
  }
}


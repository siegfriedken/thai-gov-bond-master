import { addMonths, day, iso } from './engine.mjs';

const symbolPattern = /^[A-Z][A-Z0-9]{3,15}$/;
const isDay = value => Number.isFinite(day(value));
const officialHosts = ['pdmo.go.th', 'bot.or.th', 'thaibma.or.th', 'set.or.th'];
const official = value => {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && officialHosts.some(host => u.hostname === host || u.hostname.endsWith('.' + host));
  } catch { return false; }
};
const rateOK = rate => Number.isFinite(rate) && rate >= 0 && rate <= 30;

function couponsFor(raw) {
  if (Array.isArray(raw.coupons)) return raw.coupons;
  const { frequency, anchor, rates, startCoupon, cutoffs = {}, payments = {} } = raw;
  if (![1, 2, 4, 12].includes(frequency) || !Number.isInteger(anchor) || anchor < 1 || anchor > 31 ||
      !isDay(startCoupon) || !Array.isArray(rates) || rates[0]?.[0] !== raw.issue ||
      !rates.every(([start, rate], index) => isDay(start) && rateOK(rate) &&
        (index === 0 || start > rates[index - 1][0]))) return [];
  const result = [];
  let start = raw.issue;
  const last = day(raw.maturity), first = day(startCoupon);
  for (let i = 0; i < 721; i++) {
    const end = iso(Math.min(last, addMonths(first, i * 12 / frequency, anchor)));
    const rate = rates.filter(([effective]) => effective <= start).at(-1)?.[1];
    result.push({ start, end, rate, pay: payments[end] ?? null, cutoff: cutoffs[end] ?? null });
    if (end === raw.maturity) {
      const starts = new Set(result.map(row => row.start));
      const ends = new Set(result.map(row => row.end));
      return rates.every(([effective]) => starts.has(effective)) &&
        Object.keys(payments).every(date => ends.has(date)) &&
        Object.keys(cutoffs).every(date => ends.has(date)) ? result : [];
    }
    start = end;
  }
  return [];
}

function validatedSeries(raw) {
  if (!raw || typeof raw !== 'object' || !symbolPattern.test(raw.symbol) ||
      typeof raw.name !== 'string' || raw.name.length > 120 || !isDay(raw.lastVerified) ||
      !Array.isArray(raw.sources) || raw.sources.length === 0 || raw.sources.length > 12 ||
      !raw.sources.every(official)) return null;
  if (raw.status === 'unverified') return { ...raw, reason: String(raw.reason ?? 'ข้อมูลยังไม่ครบ').slice(0, 230) };
  if (raw.status !== 'verified' || !['wallet', 'broker', 'bank'].includes(raw.channel) ||
      !['ACT/365F', 'ACT/360', 'ACT/PERIOD', '30E/360'].includes(raw.basis) ||
      !['FOLLOWING', 'UNADJUSTED'].includes(raw.roll) ||
      !['WINDOW', 'ISSUE'].includes(raw.primaryMode) ||
      typeof raw.extendFinal !== 'boolean' ||
      ![1, 2, 4, 12].includes(raw.frequency) ||
      ![raw.issue, raw.maturity, raw.firstSale, raw.primaryEnd].every(isDay) ||
      !(raw.issue < raw.firstSale && raw.firstSale < raw.maturity) ||
      !(raw.issue <= raw.primaryEnd && raw.primaryEnd < raw.firstSale) ||
      ![null, 'verified'].includes(raw.isinStatus) ||
      (raw.isinStatus === 'verified' ? !/^TH[A-Z0-9]{9}[0-9]$/.test(raw.isin) : raw.isin !== null) ||
      (raw.principalCutoff !== null && (!isDay(raw.principalCutoff) ||
        raw.principalCutoff < raw.firstSale || raw.principalCutoff > raw.maturity)) ||
      !Array.isArray(raw.blackouts) || !raw.blackouts.every(b =>
        [b.from, b.to].every(isDay) && raw.issue <= b.from && b.from <= b.to && b.to < raw.maturity)) return null;
  const rows = couponsFor(raw);
  if (rows.length === 0 || rows.length > 720 || rows.at(-1).end !== raw.maturity ||
    !rows.every(({ start, end, rate, pay, cutoff }, index) => [start, end].every(isDay) &&
      start === (index === 0 ? raw.issue : rows[index - 1].end) && start < end &&
      rateOK(rate) && (pay == null || (isDay(pay) && pay >= end && day(pay) - day(end) <= 21)) &&
      (cutoff == null || (isDay(cutoff) && day(cutoff) >= day(start) && cutoff <= end)))) return null;
  const hasCutoffs = raw.principalCutoff !== null || rows.some(row => row.cutoff != null);
  if (hasCutoffs && (!Array.isArray(raw.cutoffSources) || raw.cutoffSources.length === 0 ||
    !raw.cutoffSources.every(official))) return null;
  return { ...raw, coupons: rows };
}

export function validateCatalog(data) {
  if (data?.schema !== 1 || !Number.isInteger(data.revision) || data.revision < 1 || !isDay(data.updated) || !Array.isArray(data.series) ||
      data.series.length === 0 || data.series.length > 700 ||
      !isDay(data.calendar?.from) || !isDay(data.calendar?.through) ||
      data.calendar.from > data.calendar.through ||
      !Array.isArray(data.calendar.sources) || data.calendar.sources.length === 0 ||
      !data.calendar.sources.every(official) || !Array.isArray(data.calendar.holidays) ||
      !data.calendar.holidays.every(date => isDay(date) && date >= data.calendar.from && date <= data.calendar.through) ||
      new Set(data.calendar.holidays).size !== data.calendar.holidays.length) {
    throw new Error('รูปแบบฐานข้อมูลไม่ถูกต้อง');
  }
  const series = data.series.map(validatedSeries);
  if (series.some(row => row === null) || new Set(series.map(row => row.symbol)).size !== series.length) {
    throw new Error('พบข้อมูลรุ่นพันธบัตรที่ไม่ผ่านการตรวจ');
  }
  const isins = series.filter(row => row.status === 'verified' && row.isin).map(row => row.isin);
  if (new Set(isins).size !== isins.length) throw new Error('พบ ISIN ซ้ำในฐานข้อมูล');
  return { ...data, series, holidays: new Set(data.calendar.holidays) };
}

export function hasFreshScheduledCheck(health, revision, now = Date.now()) {
  if (health?.schema !== 1 || health.sourceStatus !== 'complete' ||
      health.productionOK !== true || health.publishedRevision !== revision ||
      !Number.isInteger(health.intervalMinutes) || health.intervalMinutes < 1 || health.intervalMinutes > 60) return false;
  const current = (successful, latest) => {
    const success = Date.parse(successful);
    return Number.isFinite(success) && success === Date.parse(latest) && success < now + 60000 &&
      now - success < 3 * health.intervalMinutes * 60000;
  };
  return (health.scheduled === true && current(health.lastSuccessfulScheduledCheck, health.lastSchedulerRun)) ||
    current(health.lastSuccessfulBackupClockCheck, health.lastBackupClockRun?.checkedAt);
}

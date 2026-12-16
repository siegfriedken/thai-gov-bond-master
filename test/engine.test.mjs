import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, day, DEFAULT_TAX, price, schedule, tradeDates } from '../site/engine.mjs';
import { validateCatalog } from '../site/catalog.mjs';

const raw = JSON.parse(readFileSync(new URL('../site/bonds.json', import.meta.url)));
const catalog = validateCatalog(raw);
const { holidays } = catalog;
const fixed = catalog.series.find(row => row.symbol === 'RBP36DA');
const stepped = catalog.series.find(row => row.symbol === 'SBST357A');
const defaults = { investment: 100_000, buy: fixed.issue, sell: '2027-06-21', yield: 2.8, sellRight: 'before' };
const python = fileURLToPath(new URL('./independent.py', import.meta.url));
const benchmarks = JSON.parse(execFileSync('python', [python], { encoding: 'utf8' }));
const approx = (actual, expected, epsilon = 1e-7) => assert.ok(Math.abs(actual - expected) < epsilon,
  'expected ' + expected + ', actual ' + actual);

for (const scenario of benchmarks) {
  test(scenario.name, () => {
    const result = calculate(fixed, holidays, scenario.input);
    for (const [key, expected] of Object.entries(scenario.expected)) {
      approx(key === 'dirty' ? result.exit.dirty : result[key], expected);
    }
    console.log(JSON.stringify({ scenario: scenario.name,
      expected: scenario.expected, actual: { dirty: result.exit.dirty, couponBefore: result.couponBefore,
        couponAfter: result.couponAfter, net: result.net, netReceived: result.netReceived, annualReturn: result.annualReturn } }));
  });
}

test('step-up uses each contracted rate across leap years and ignores the published average', () => {
  const rows = schedule(stepped, holidays);
  assert.deepEqual(rows.reduce((counts, row) => ({ ...counts, [row.rate]: (counts[row.rate] || 0) + 1 }), {}),
    { 1.7: 12, 2.4: 16, 3.4: 12 });
  const expected = 100 + (1.7 * 1096 + 2.4 * 1461 + 3.4 * 1095) / 365;
  approx(price(stepped, rows, day(stepped.issue), 0, 'before').dirty, expected);
  console.log(JSON.stringify({ scenario: 'step-up price at zero Yield', expected, actual: price(stepped, rows, day(stepped.issue), 0, 'before').dirty }));
});

test('step-down, irregular first and last coupons, and ACT/360 engine support', () => {
  // Contract-independent rate/period fixture. This record is never published.
  const example = { ...fixed, basis: 'ACT/360', coupons: [
    { start: '2026-12-21', end: '2027-01-21', rate: 4.0 },
    { start: '2027-01-21', end: '2027-02-11', rate: 2.0 }
  ], maturity: '2027-02-11' };
  const rows = schedule(example, holidays);
  approx(price(example, rows, day(example.issue), 0, 'before').dirty, 100 + (4 * 31 + 2 * 21) / 360);
  const actPeriod = schedule({ ...example, basis: 'ACT/PERIOD' }, holidays);
  approx(actPeriod[0].amount, 1);
  const thirty = schedule({ ...example, basis: '30E/360' }, holidays);
  approx(thirty[0].amount, 4 / 12);
});

test('configured cutoff is inclusive and changes accrued interest without counting coupons twice', () => {
  const example = { ...fixed, coupons: fixed.coupons.map(row => row.end === '2027-09-21' ?
    { ...row, cutoff: '2027-09-15' } : row) };
  const before = calculate(example, holidays, { ...defaults, sell: '2027-09-14', yield: 0 });
  const after = calculate(example, holidays, { ...defaults, sell: '2027-09-15', yield: 0 });
  const grossCoupon = 2.8 * 92 / 365 * 1000;
  approx((before.exit.dirty - after.exit.dirty) * 1000, grossCoupon);
  assert.ok(before.exit.accrued > 0);
  assert.ok(after.exit.accrued < 0);
  assert.equal(before.couponAfter, 0);
  approx(after.couponAfter, 599.9, .02);
});

test('sale on coupon date counts coupon exactly once', () => {
  const result = calculate(fixed, holidays, defaults);
  const events = result.flows.filter(row => row.date === day(defaults.sell));
  assert.deepEqual(events.map(row => row.type), ['coupon', 'sell']);
  approx(events[0].gross, 705.75);
  assert.equal(result.couponAfter, 0);
  approx(result.exit.accrued, 0);
});

test('quoted sale yields reprice the same position and preserve each XI scenario', () => {
  for (const sellRight of ['before', 'after']) {
    const input = { ...defaults, sellRight, fees:35 };
    const result = calculate(fixed, holidays, input);
    const atLow = result.netAtYield(2.55);
    const atHigh = result.netAtYield(2.65);
    approx(atLow, calculate(fixed, holidays, { ...input, yield:2.55 }).net);
    approx(atHigh, calculate(fixed, holidays, { ...input, yield:2.65 }).net);
    assert.ok(atLow > atHigh);
  }
});

test('known holiday and weekend roll cash but preserve regular coupon day count', () => {
  const rows = schedule(fixed, holidays);
  assert.equal(rows[0].pay, day('2027-03-22'));
  approx(rows[0].amount, 2.8 * 90 / 365);
  const november = catalog.series.find(row => row.symbol === 'RBP36NA');
  const may = schedule(november, holidays).find(row => row.end === day('2027-05-20'));
  assert.equal(may.pay, day('2027-05-21'));
  assert.throws(() => calculate(november, holidays, { ...defaults, buy: november.issue, sell: '2027-05-20' }), /วันหยุด/);
});

test('maturity redeems principal, moves weekend dates and counts extra days only on last coupon', () => {
  const bond = catalog.series.find(row => row.symbol === 'RBP29DB');
  const result = calculate(bond, holidays, { ...defaults, buy: bond.issue, sell: bond.maturity, redeem: true });
  assert.equal(result.sale, day('2029-12-25'));
  assert.equal(result.net, 100000);
  assert.equal(result.dv01, null);
  assert.equal(result.flows.filter(row => row.type === 'coupon').length, 12);
  const wallet = catalog.series.find(row => row.symbol === 'RBP29DA');
  const final = schedule(wallet, holidays).at(-1);
  assert.equal(final.pay, day('2029-12-21'));
  const delayed = { ...wallet, coupons: wallet.coupons.map(row => row.end === wallet.maturity ?
    { ...row, pay: '2029-12-24' } : row) };
  const moved = schedule(delayed, holidays).at(-1);
  approx(moved.amount - final.amount, 1.8 * 3 / 365);
  assert.equal(calculate(delayed, holidays, { ...defaults, buy: wallet.issue, sell: wallet.maturity, redeem: true }).sale,
    day('2029-12-24'));
});

test('lock-up, blackout and unavailable principal cutoff', () => {
  assert.throws(() => calculate(fixed, holidays, { ...defaults, sell: '2027-06-18' }), /ยังขายต่อไม่ได้/);
  const closed = { ...fixed, blackouts: [{ from: '2027-08-01', to: '2027-08-19' }] };
  assert.throws(() => calculate(closed, holidays, { ...defaults, sell: '2027-08-18' }), /ปิดรับซื้อขาย/);
  assert.throws(() => calculate(fixed, holidays, { ...defaults, sell: '2036-12-04' }), /ปิดทะเบียนเงินต้น/);
  assert.doesNotThrow(() => calculate(fixed, holidays, { ...defaults, sell: '2036-12-04', principalConfirmed: true }));
  assert.throws(() => calculate({ ...fixed, principalCutoff: '2036-12-02' }, holidays,
    { ...defaults, sell: '2036-12-04', principalConfirmed: true }), /ปิดรับซื้อขาย/);
});

test('incomplete series blocked and invalid catalog rejected', () => {
  assert.throws(() => calculate({ ...fixed, status: 'unverified' }, holidays, defaults), /ยังไม่พอ/);
  assert.throws(() => validateCatalog({ ...raw, series: [{ ...raw.series[0], rates: null }] }), /ไม่ผ่าน/);
  assert.throws(() => validateCatalog({ ...raw, series: [...raw.series, raw.series[0]] }), /ไม่ผ่าน/);
  assert.throws(() => validateCatalog({ ...raw, series: [{ ...raw.series[0], cutoffSources: [], cutoffs: { '2026-10-31': '2026-10-25' } }] }), /ไม่ผ่าน/);
});

test('target and break-even solve independently checked net cash targets including pending coupon', () => {
  const dates = { ...defaults, sell: '2027-12-17', sellRight: 'after' };
  const result = calculate(fixed, holidays, dates);
  const zero = calculate(fixed, holidays, { ...dates, yield: result.breakeven });
  approx(zero.profit, 0);
  const target = calculate(fixed, holidays, { ...dates, yield: result.targetYield(.0435) });
  approx(target.annualReturn, .0435);
  assert.ok(result.dv01 > 0 && result.exit.duration > 0);
});

test('secondary entry from Yield and total price give the same face, AI and return', () => {
  const fields = { ...defaults, mode: 'secondary', buy: '2027-07-02', sell: '2027-10-01', buyRight: 'before' };
  const result = calculate(fixed, holidays, { ...fields, entryMode: 'yield', entryQuote: 2.6 });
  const fromPrice = calculate(fixed, holidays, { ...fields, entryMode: 'price', entryQuote: result.entry.dirty });
  approx(result.netReceived, fromPrice.netReceived);
  approx(result.entry.accrued, fromPrice.entry.accrued);
});

test('actual debit day is used in XIRR and coupon accrues from the effective start', () => {
  const plain = calculate(fixed, holidays, defaults);
  const actual = calculate(fixed, holidays, { ...defaults, cashBuy: '2026-12-19' });
  assert.equal(actual.flows[0].date, day('2026-12-19'));
  approx(actual.netReceived, plain.netReceived);
  assert.ok(actual.annualReturn < plain.annualReturn);
});

test('withholding uses one gain basis per simulation and offsets acquisition accrual in split mode', () => {
  const fields = { ...defaults, sell: '2027-08-18', yield: 2.3 };
  const standard = calculate(fixed, holidays, fields);
  const split = calculate(fixed, holidays, { ...fields, tax: { ...DEFAULT_TAX, method: 'split', accrued: 15 } });
  approx(standard.gross, split.gross);
  approx(standard.gainTax, split.gainTax + split.accruedTax);
});

test('real BOT calendar provides historic ISIN and sets the January 2027 SBST357A cutoff', () => {
  assert.equal(stepped.isin, 'TH062303F707');
  const rows = schedule(stepped, holidays);
  const january = rows.find(row => row.end === day('2027-01-30'));
  assert.equal(january.cutoff, day('2026-12-31'));
  assert.equal(january.pay, day('2027-02-01'));
  const fields = { buy: stepped.issue, investment: 100000, yield: 2.5 };
  const before = calculate(stepped, holidays, { ...fields, sell: '2026-12-30' });
  const after = calculate(stepped, holidays, { ...fields, sell: '2027-01-04' });
  assert.equal(before.couponAfter, 0);
  approx(after.couponAfter, 364.22, .02);
  assert.ok(after.exit.accrued < 0);
});

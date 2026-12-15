import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateScenarios, cutoffState, day, iso, following, schedule, price } from '../site/engine.mjs';
import { validateCatalog } from '../site/catalog.mjs';
const raw = JSON.parse(readFileSync(new URL('../data/bonds.json', import.meta.url)));
const cat = validateCatalog(raw);
const stepped = cat.series.find(row => row.symbol === 'SBST357A');
const fixed = cat.series.find(row => row.symbol === 'RBP36DA');

for (const bond of cat.series.filter(row => row.status === 'verified')) {
  test(bond.symbol + ' · coupon boundary, both trades and unknown XI', () => {
    const rows = schedule(bond, cat.holidays);
    const start = following(day(bond.firstSale), cat.holidays);
    const later = following(start + 6, cat.holidays);
    const input = { investment: 100000, buy:iso(start), sell:iso(later), yield:2.8,
      mode:'secondary', entryQuote:100, entryMode:'price', buyRight:'', sellRight:'' };
    const scenarios = calculateScenarios(bond, cat.holidays, input);
    assert.ok(scenarios.length >= 1 && scenarios.length <= 4);
    assert.ok(scenarios.every(item => Number.isFinite(item.result.netReceived)));
    const known = rows.filter(row => row.cutoff != null);
    for (const row of known) {
      if (row.cutoff > row.start) assert.equal(cutoffState(rows, row.cutoff - 1).timing, 'before');
      if (row.cutoff < row.end) assert.equal(cutoffState(rows, row.cutoff).timing, 'on');
      if (row.cutoff + 1 < row.end) assert.equal(cutoffState(rows, row.cutoff + 1).timing, 'after');
      if (!row.final) assert.notEqual(cutoffState(rows, row.end).coupon, row);
      if (row.cutoff < row.end) {
        const above = price(bond, rows, row.cutoff, 2.8, 'before');
        assert.equal(above.entitlement, false);
      }
    }
  });
}
test('Step-up real XI on 31 Dec 2026 ignores contradictory manual fallback', () => {
  const rows = schedule(stepped, cat.holidays);
  const cutoff = day('2026-12-31');
  assert.equal(cutoffState(rows, cutoff).coupon.pay, day('2027-02-01'));
  assert.equal(cutoffState(rows, cutoff).entitlement, false);
  const [scenario] = calculateScenarios(stepped, cat.holidays, { mode:'secondary', buy:'2026-12-30',
    sell:'2027-01-04', investment:100000, yield:2.8, entryMode:'price', entryQuote:100, buyRight:'after', sellRight:'before' });
  assert.equal(scenario.result.entry.entitlement, true);
  assert.ok(scenario.result.couponAfter > 0);
});
test('same unknown coupon admits three scenarios and rejects reversed chronology', () => {
  const original = { mode:'secondary', buy:'2027-06-22', sell:'2027-06-23',
    investment:100000, yield:2.8, entryMode:'price', entryQuote:100, buyRight:'', sellRight:'' };
  assert.equal(calculateScenarios(fixed, cat.holidays, original).length, 3);
  assert.throws(() => calculateScenarios(fixed, cat.holidays, {...original, buyRight:'after', sellRight:'before'}), /งวดเดียวกัน/);
  assert.equal(calculateScenarios(fixed, cat.holidays, {...original, buyRight:'before'}).length, 2);
  assert.equal(calculateScenarios(fixed, cat.holidays, {...original, sellRight:'before'}).length, 1);
  assert.equal(calculateScenarios(fixed, cat.holidays, {...original, sell:'2027-09-22'}).length, 4);
});
test('descending coupon schedule uses the same cutoff engine', () => {
  const synthetic = { ...stepped, coupons: stepped.coupons.map((c, index) => ({ ...c, rate:index ? 1 : 3 })) };
  const rows = schedule(synthetic, cat.holidays);
  assert.equal(cutoffState(rows, day('2026-12-31')).timing, 'on');
  assert.equal(cutoffState(rows, day('2027-06-21')).timing, 'unknown');
});

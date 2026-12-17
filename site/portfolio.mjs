// Local-only portfolio. No network requests, account, or shared database.
import { calculateScenarios, day, iso, DEFAULT_TAX } from './engine.mjs';

export const PORTFOLIO_KEY = 'thai-gov-bond-calculator:portfolio:v1';
const LIMIT = 100;
const MAX_TEXT = 200000;
const ensure = (ok, message) => { if (!ok) throw new Error(message); };
const validDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(day(d)) && iso(day(d)) === d;
const validTax = v => Number.isFinite(v) && v >= 0 && v <= 100;

export function normalizeHolding(h) {
  ensure(h && typeof h === 'object' && /^[a-f0-9-]{36}$/.test(h.id), 'รหัสรายการไม่ถูกต้อง');
  ensure(typeof h.symbol === 'string' && /^[A-Z0-9]{1,24}$/.test(h.symbol), 'รหัสพันธบัตรไม่ถูกต้อง');
  ensure(Number.isFinite(h.investment) && h.investment >= 1 && h.investment <= 1e12, 'กรอกเงินลงทุนตั้งแต่ 1 บาท');
  ensure(validDate(h.buy) && (!h.cashBuy || (validDate(h.cashBuy) && h.cashBuy <= h.buy)), 'วันที่ซื้อหรือวันจ่ายเงินจริงไม่ถูกต้อง');
  ensure(['primary', 'secondary'].includes(h.mode), 'ประเภทการซื้อไม่ถูกต้อง');
  ensure(['', 'before', 'after'].includes(h.buyRight), 'สิทธิรับดอกเบี้ยไม่ถูกต้อง');
  ensure(typeof h.principalConfirmed === 'boolean', 'ข้อมูลวันปิดทะเบียนไม่ถูกต้อง');
  const tax = h.tax ?? DEFAULT_TAX;
  ensure(['dirty','split'].includes(tax.method) && [tax.coupon,tax.gain,tax.accrued].every(validTax), 'อัตราภาษีไม่ถูกต้อง');
  const secondary = h.mode === 'secondary';
  if (secondary) {
    ensure(['price','yield'].includes(h.entryMode) && Number.isFinite(h.entryQuote) &&
      (h.entryMode === 'price' ? h.entryQuote > 0 && h.entryQuote <= 1000 : h.entryQuote >= -20 && h.entryQuote <= 100),
      'กรอกราคาหรือ Yield ตอนซื้อให้ถูกต้อง');
  }
  return { id:h.id, symbol:h.symbol, investment:h.investment, buy:h.buy, cashBuy:h.cashBuy || '',
    mode:h.mode, entryMode:secondary ? h.entryMode : 'yield', entryQuote:secondary ? h.entryQuote : null,
    buyRight:secondary ? h.buyRight : '', principalConfirmed:secondary && h.principalConfirmed,
    tax:{ coupon:tax.coupon, gain:tax.gain, accrued:tax.accrued, method:tax.method } };
}
export function decodePortfolio(raw) {
  if (raw === null) return [];
  ensure(typeof raw === 'string' && raw.length <= MAX_TEXT, 'ข้อมูลสำรองมีขนาดใหญ่เกินไป');
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new Error('อ่านข้อมูลสำรองไม่ได้'); }
  ensure(parsed?.schema === 1 && Array.isArray(parsed.holdings) && parsed.holdings.length <= LIMIT,'รูปแบบข้อมูลสำรองไม่ถูกต้อง หรือเกิน 100 รายการ');
  const rows = parsed.holdings.map(normalizeHolding);
  ensure(new Set(rows.map(row => row.id)).size === rows.length, 'พบรหัสรายการซ้ำ');
  return rows;
}
export function encodePortfolio(holdings) {
  const raw = JSON.stringify({ schema:1, holdings:holdings.map(normalizeHolding) });
  decodePortfolio(raw);
  return raw;
}

export function projectHolding(h, catalog, today) {
  const row = normalizeHolding(h);
  // Future purchases are not actual holdings. Never classify them as already owned.
  ensure(row.buy <= today, 'วันที่ซื้อต้องไม่เกินวันนี้');
  const bond = catalog?.series.find(b => b.symbol === row.symbol && b.status === 'verified');
  ensure(bond, 'ยังไม่มีข้อมูลรุ่นที่ยืนยันสำหรับรายการนี้');
  const scenarios = calculateScenarios(bond, catalog.holidays, { ...row, sell:bond.maturity, redeem:true,
    sellRight:'', fees:0, yield:bond.coupons[0].rate });
  const asOf = day(today);
  const ranges = values => [Math.min(...values), Math.max(...values)];
  const coupons = scenarios.map(s => s.result.flows.filter(f=>f.type==='coupon'));
  const dates = [...new Set(coupons.flatMap(flows => flows.map(f=>f.date)))].sort((a,b)=>a-b);
  const calendar = dates.filter(date=>date>=asOf).map(date=>({
    date, amount:ranges(coupons.map(flows=>flows.filter(f=>f.date===date).reduce((sum,f)=>sum+f.amount,0)))
  })).filter(row=>row.amount[1]>0);
  const sum = (flows, include) => flows.filter(f=>include(f.date)).reduce((total,f)=>total+f.amount,0);
  return { bond, maturityDate:scenarios[0].result.sale, matured:scenarios[0].result.sale < asOf,
    face:ranges(scenarios.map(s=>s.result.face)),
    past:ranges(coupons.map(flows=>sum(flows,d=>d<asOf))),
    future:ranges(coupons.map(flows=>sum(flows,d=>d>=asOf))),
    netProfit:ranges(scenarios.map(s=>s.result.profit)),
    netXirr:scenarios.every(s=>Number.isFinite(s.result.annualReturn))?ranges(scenarios.map(s=>s.result.annualReturn)):null,
    redemption:ranges(scenarios.map(s=>s.result.net)), calendar };
}

export function summarizePortfolio(holdings, catalog, today) {
  const total = [0,0], future = [0,0], past = [0,0], calendar = new Map();
  let cost=0, incomplete=0;
  const rows = holdings.map(h => {
    cost+=h.investment;
    try {
      const result=projectHolding(h,catalog,today);
      for (const i of [0,1]) { total[i]+=result.netProfit[i]; future[i]+=result.future[i]; past[i]+=result.past[i]; }
      for (const item of result.calendar) {
        const current=calendar.get(item.date) ?? [0,0];
        calendar.set(item.date,current.map((v,i)=>v+item.amount[i]));
      }
      return { holding:h, result };
    } catch(error) { incomplete++; return { holding:h, error:error.message }; }
  });
  return { cost, rows, incomplete, total, past, future,
    calendar:[...calendar].sort((a,b)=>a[0]-b[0]).map(([date,amount])=>({date,amount})) };
}

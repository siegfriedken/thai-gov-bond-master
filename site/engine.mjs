const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;

export function day(value) {
  if (typeof value !== 'string' || !ISO.test(value)) return NaN;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? +date / DAY : NaN;
}

export const iso = value => new Date(value * DAY).toISOString().slice(0, 10);
const amountFloor = value => Math.floor((value + 1e-8) * 100) / 100;

export function businessDate(date, holidays) {
  const weekday = new Date(date * DAY).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !holidays.has(iso(date));
}

export function following(date, holidays) {
  while (!businessDate(date, holidays)) date++;
  return date;
}

export function addMonths(date, months, anchor = new Date(date * DAY).getUTCDate()) {
  const source = new Date(date * DAY);
  const year = source.getUTCFullYear();
  const month = source.getUTCMonth() + months;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(anchor, last)) / DAY;
}

const checked = (ok, message) => { if (!ok) throw new Error(message); };

function daysFraction(from, to, coupon, basis, frequency) {
  if (to <= from) return 0;
  if (basis === 'ACT/365F') return (to - from) / 365;
  if (basis === 'ACT/360') return (to - from) / 360;
  if (basis === 'ACT/PERIOD') return (to - from) / (coupon.end - coupon.start) / frequency;
  if (basis === '30E/360') {
    const a = new Date(from * DAY), b = new Date(to * DAY);
    const numerator = (b.getUTCFullYear() - a.getUTCFullYear()) * 360 +
      (b.getUTCMonth() - a.getUTCMonth()) * 30 +
      Math.min(30, b.getUTCDate()) - Math.min(30, a.getUTCDate());
    return numerator / 360;
  }
  throw new Error('ยังไม่รองรับวิธีนับวันของรุ่นนี้');
}

export function schedule(bond, holidays) {
  const redemption = day(bond.maturity);
  const payment = date => bond.roll === 'FOLLOWING' ? following(date, holidays) : date;
  return bond.coupons.map((row, index) => {
    const start = day(row.start), end = day(row.end);
    const pay = row.pay ? day(row.pay) : payment(end);
    const coupon = { start, end, pay, rate: row.rate, cutoff: row.cutoff ? day(row.cutoff) : null };
    const final = index === bond.coupons.length - 1;
    const accrualEnd = final && bond.extendFinal ? pay : end;
    const amount = row.rate * daysFraction(start, accrualEnd, coupon, bond.basis, bond.frequency);
    return { ...coupon, amount, final: end === redemption, accrualEnd };
  });
}

export function nextCoupon(rows, settlement) {
  return rows.find(row => row.end > settlement);
}

function buyerGets(coupon, settlement, manual) {
  if (settlement >= coupon.end) return false;
  if (coupon.cutoff !== null) return settlement < coupon.cutoff;
  return manual === 'before' ? true : manual === 'after' ? false : null;
}

export function price(bond, rows, settlement, yieldPct, right) {
  checked(Number.isFinite(yieldPct) && yieldPct >= -20 && yieldPct <= 100,
    'กรอกผลตอบแทนตลาดระหว่าง −20% ถึง 100%');
  const next = nextCoupon(rows, settlement);
  checked(next, 'วันที่นี้ถึงกำหนดคืนเงินต้นแล้ว');
  const entitlement = buyerGets(next, settlement, right);
  checked(entitlement !== null, 'กรุณาเลือกผู้มีสิทธิรับดอกเบี้ยงวดถัดไป');
  const index = rows.indexOf(next);
  const rate = yieldPct / 100;
  const base = 1 + rate / bond.frequency;
  let dirty = 0;
  let weighted = 0;
  rows.slice(index).forEach((row, offset) => {
    const coupon = offset > 0 || entitlement ? row.amount : 0;
    const flow = coupon + (row.final ? 100 : 0);
    // ThaiBMA regular-term convention. Account for a deferred payment separately.
    const adjustment = row.pay - row.end;
    const period = offset + (next.end - settlement + adjustment) * bond.frequency / 365;
    const present = flow / base ** period;
    dirty += present;
    weighted += present * period / bond.frequency;
  });
  const accrued = next.rate * daysFraction(next.start, settlement, next, bond.basis, bond.frequency)
    - (entitlement ? 0 : next.amount);
  return { dirty, accrued, clean: dirty - accrued, duration: weighted / (dirty * base),
    entitlement, next };
}

export function tradeDates(bond, days, input) {
  const maturity = day(bond.maturity), issue = day(bond.issue);
  const settlement = day(input.buy), requestedExit = day(input.sell);
  const redemption = input.redeem || requestedExit === maturity;
  checked(Number.isFinite(settlement) && (redemption || Number.isFinite(requestedExit)), 'กรุณาระบุวันที่ซื้อและวันที่ขาย');
  const confirmedPayment = bond.coupons.at(-1)?.pay;
  const maturityPayment = confirmedPayment ? day(confirmedPayment) :
    bond.roll === 'FOLLOWING' ? following(maturity, days) : maturity;
  const sale = redemption ? maturityPayment : requestedExit;
  checked(settlement >= issue && settlement < maturity, 'วันที่ซื้อต้องอยู่ในช่วงอายุพันธบัตร');
  checked(sale > settlement && (redemption || sale < maturity), 'วันที่ขายต้องหลังวันที่ซื้อและก่อนวันครบกำหนด');
  const secondary = input.mode === 'secondary';
  const primaryDate = bond.primaryMode === 'WINDOW' ? settlement <= day(bond.primaryEnd) : settlement === issue;
  checked(secondary || primaryDate, 'วันซื้ออยู่นอกช่วงซื้อรอบแรก กรุณาเลือกซื้อจากผู้ถือรายอื่น');
  const cashBuy = input.cashBuy ? day(input.cashBuy) : settlement;
  checked(Number.isFinite(cashBuy) && cashBuy <= settlement, 'วันจ่ายเงินจริงต้องเป็นวันที่ซื้อหรือก่อนหน้านั้น');
  const open = day(bond.firstSale);
  checked((!secondary || settlement >= open) && (redemption || sale >= open),
    'วันซื้อขายอยู่ในช่วงที่ยังขายต่อไม่ได้ ดูวันเริ่มขายในข้อมูลรุ่น');
  const blocked = (date) => bond.blackouts.some(({from, to}) => date >= day(from) && date <= day(to));
  const principalCutoff = bond.principalCutoff ? day(bond.principalCutoff) : null;
  const cannotTrade = date => blocked(date) || (principalCutoff !== null && date >= principalCutoff);
  checked((!secondary || !cannotTrade(settlement)) && (redemption || !cannotTrade(sale)),
    'วันที่เลือกอยู่ในช่วงปิดรับซื้อขายของพันธบัตรรุ่นนี้');
  const finalMonth = date => date < maturity && date >= maturity - 30;
  checked(principalCutoff !== null || input.principalConfirmed ||
    ((!secondary || !finalMonth(settlement)) && (redemption || !finalMonth(sale))),
    'ยังไม่พบวันปิดทะเบียนเงินต้นสำหรับช่วงนี้ กรุณาตรวจและยืนยันกับผู้ให้บริการ');
  checked(businessDate(settlement, days), 'วันที่ซื้อที่กรอกต้องเป็นวันทำการที่เริ่มนับดอกเบี้ย');
  checked(redemption || businessDate(sale, days), 'วันที่ขายตรงวันหยุด กรุณาเลือกวันทำการ');
  return { settlement, cashBuy, sale, redemption, secondary, principalCutoff };
}

export function requiredRights(bond, rows, dates, input) {
  const buy = dates.secondary ? nextCoupon(rows, dates.settlement) : null;
  const sell = dates.redemption ? null : nextCoupon(rows, dates.sale);
  const needBuy = buy !== null && buy.cutoff === null;
  const needSell = sell !== null && sell.cutoff === null;
  const sameCoupon = needBuy && needSell && buy === sell;
  const impliedSell = sameCoupon && input.buyRight === 'after' ? 'after' : input.sellRight;
  if (sameCoupon && input.buyRight === 'after' && input.sellRight === 'before') {
    return { buy, sell, needBuy, needSell, impliedSell, contradicts: true };
  }
  return { buy, sell, needBuy, needSell, impliedSell, contradicts: false };
}

export function cutoffState(rows, date) {
  const coupon = nextCoupon(rows, date);
  if (!coupon || date < rows[0].start) return null;
  const entitlement = buyerGets(coupon, date);
  const timing = entitlement === null ? 'unknown' :
    entitlement ? 'before' : date === coupon.cutoff ? 'on' : 'after';
  return { coupon, timing, entitlement };
}

export function calculateScenarios(bond, holidays, input) {
  const dates = tradeDates(bond, holidays, input);
  const rights = requiredRights(bond, schedule(bond, holidays), dates, input);
  const comparingBuy = rights.needBuy && !input.buyRight;
  const comparingSell = rights.needSell && !input.sellRight;
  const buyOptions = comparingBuy ? ['before', 'after'] : [input.buyRight];
  const sellOptions = comparingSell ? ['before', 'after'] : [input.sellRight];
  const outcomes = [];
  for (const buyRight of buyOptions) {
    for (const sellRight of sellOptions) {
      if (rights.buy === rights.sell && rights.needBuy && rights.needSell &&
          buyRight === 'after' && sellRight === 'before') continue;
      const labels = [];
      if (comparingBuy) labels.push(buyRight === 'before' ? 'ซื้อ · เราได้ดอกเบี้ย' : 'ซื้อ · ผู้ขายเดิมได้ดอกเบี้ย');
      if (comparingSell) labels.push(sellRight === 'before' ? 'ขาย · ผู้ซื้อได้ดอกเบี้ย' : 'ขาย · เราได้ดอกเบี้ย');
      outcomes.push({ label: labels.join(' / '), result: calculate(bond, holidays, { ...input, buyRight, sellRight }) });
    }
  }
  checked(outcomes.length > 0, 'งวดเดียวกัน ถ้าซื้อตั้งแต่วันตัดสิทธิ วันขายจะอยู่ก่อนวันตัดสิทธิไม่ได้');
  return outcomes;
}

function rootForDecreasing(fn, target, a, b) {
  const lower = fn(a), upper = fn(b);
  if (!Number.isFinite(target) || lower < target || upper > target) return null;
  for (let i = 0; i < 72; i++) {
    const midpoint = (a + b) / 2;
    if (fn(midpoint) > target) a = midpoint;
    else b = midpoint;
  }
  return (a + b) / 2;
}

export function xirr(flows) {
  // After the initial outlay all cash flows must be nonnegative for a unique reported return.
  if (flows.length < 2 || flows[0].amount >= 0 || flows.slice(1).some(row => row.amount < 0)) return null;
  const start = flows[0].date;
  const outlay = -flows[0].amount;
  const pv = logRate => flows.slice(1).reduce((sum, row) =>
    sum + row.amount * Math.exp(-logRate * (row.date - start) / 365), 0);
  const solution = rootForDecreasing(pv, outlay, -36, 36);
  return solution === null ? null : Math.expm1(solution);
}

export const DEFAULT_TAX = Object.freeze({ coupon: 15, gain: 15, accrued: 0, method: 'dirty' });

export function calculate(bond, holidays, input) {
  checked(bond.status === 'verified', 'ข้อมูลรุ่นนี้ยังไม่พอสำหรับคำนวณ');
  const investment = input.investment;
  checked(Number.isFinite(investment) && investment >= 1 && investment <= 1e12, 'กรอกเงินลงทุนตั้งแต่ 1 บาท');
  const fees = input.fees ?? 0;
  checked(Number.isFinite(fees) && fees >= 0 && fees < investment, 'กรอกค่าธรรมเนียมให้ถูกต้อง');
  const tax = input.tax ?? DEFAULT_TAX;
  checked(['dirty', 'split'].includes(tax.method) &&
    [tax.coupon, tax.gain, tax.accrued].every(value => Number.isFinite(value) && value >= 0 && value <= 100),
  'อัตราภาษีต้องอยู่ระหว่าง 0% ถึง 100%');
  const dates = tradeDates(bond, holidays, input);
  const { settlement, cashBuy, sale, redemption, secondary } = dates;
  const rows = schedule(bond, holidays);
  const rights = requiredRights(bond, rows, dates, input);
  const sellRight = rights.impliedSell;
  checked(!rights.contradicts, 'สิทธิรับดอกเบี้ยในงวดเดียวกันขัดกัน กรุณาตรวจวันที่และสิทธิที่เลือก');
  const par = { clean: 100, dirty: 100, accrued: 0 };
  let entry = par;
  if (secondary) {
    if (input.entryMode === 'price') {
      checked(input.entryQuote > 0 && input.entryQuote <= 1000, 'กรอกราคาซื้อรวมดอกเบี้ยต่อเงินต้น 100 บาท');
      const buyRight = buyerGets(rights.buy, settlement, input.buyRight);
      checked(buyRight !== null, 'กรุณายืนยันสิทธิรับดอกเบี้ยตอนซื้อ');
      const ai = rights.buy.rate * daysFraction(rights.buy.start, settlement, rights.buy, bond.basis, bond.frequency)
        - (buyRight ? 0 : rights.buy.amount);
      entry = { clean: input.entryQuote - ai, dirty: input.entryQuote, accrued: ai, entitlement: buyRight };
    } else {
      entry = price(bond, rows, settlement, input.entryQuote, input.buyRight);
    }
  }

  const face = investment * 100 / entry.dirty;
  const first = rows[0];
  const flows = [{ date: cashBuy, amount: -investment, gross: -investment, type: 'buy' }];
  for (const row of rows) {
    if (row.end <= settlement) continue;
    if (secondary && row === rights.buy && !entry.entitlement) continue;
    if (!redemption && row.end > sale) {
      if (row !== rights.sell || buyerGets(row, sale, sellRight) !== false) continue;
    }
    const fraction = !secondary && row === first && settlement > row.start ?
      row.rate * daysFraction(settlement, row.accrualEnd, row, bond.basis, bond.frequency) : row.amount;
    const coupon = amountFloor(face * fraction / 100);
    const withholding = amountFloor(coupon * tax.coupon / 100);
    flows.push({ date: row.pay, gross: coupon, tax: withholding, amount: coupon - withholding, type: 'coupon' });
  }

  const saleValue = y => {
    const exit = redemption ? par : price(bond, rows, sale, y, sellRight);
    const cleanGain = (exit.clean - entry.clean) * face / 100;
    const gross = exit.dirty * face / 100;
    const gain = gross - investment;
    const gainTax = Math.max(0, tax.method === 'dirty' ? gain : cleanGain) * tax.gain / 100;
    const accruedTax = tax.method === 'split' && !redemption ?
      Math.max(0, (exit.accrued - entry.accrued) * face / 100) * tax.accrued / 100 : 0;
    return { exit, gain, cleanGain, gross, gainTax, accruedTax, net: gross - gainTax - accruedTax - fees };
  };
  const valuation = saleValue(input.yield);
  const couponBefore = flows.filter(row => row.type === 'coupon' && row.date <= sale)
    .reduce((sum, row) => sum + row.amount, 0);
  const couponAfter = flows.filter(row => row.type === 'coupon' && row.date > sale)
    .reduce((sum, row) => sum + row.amount, 0);
  const netReceived = valuation.net + couponBefore + couponAfter;
  flows.push({ date: sale, amount: valuation.net, gross: valuation.gross,
    tax: valuation.gainTax + valuation.accruedTax, type: redemption ? 'redeem' : 'sell' });
  flows.sort((a, b) => a.date - b.date);
  const dv01 = redemption ? null :
    (input.yield > 99.99 || input.yield < -19.99 ?
      valuation.exit.duration * valuation.gross / 10000 :
      (price(bond, rows, sale, input.yield - 0.01, sellRight).dirty -
        price(bond, rows, sale, input.yield + 0.01, sellRight).dirty) * face / 200);
  return { ...valuation, face, investment, entry, flows, couponBefore, couponAfter,
    netReceived, profit: netReceived - investment, holdingReturn: netReceived / investment - 1,
    annualReturn: xirr(flows), dv01, redemption, sale, rights, fees,
    netAtYield: yieldPercent => saleValue(yieldPercent).net,
    breakeven: redemption ? null : rootForDecreasing(y => saleValue(y).net, investment - couponBefore - couponAfter, -20, 100),
    targetYield: annualRate => {
      if (redemption || !Number.isFinite(annualRate) || annualRate <= -1) return null;
      const presentCoupons = flows.filter(row => row.type === 'coupon').reduce((sum, row) =>
        sum + row.amount / (1 + annualRate) ** ((row.date - cashBuy) / 365), 0);
      const required = (investment - presentCoupons) * (1 + annualRate) ** ((sale - cashBuy) / 365);
      return rootForDecreasing(y => saleValue(y).net, required, -20, 100);
    } };
}

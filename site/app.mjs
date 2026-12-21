import { addMonths, calculateScenarios, cutoffState, day, following, iso, schedule } from './engine.mjs';
import { hasFreshScheduledCheck, validateCatalog } from './catalog.mjs';
import { bangkokToday, validateMarket, marketReference, historicalMoves, exitYield, valueExit, auctionYield, interpolateYield, marketInputDate, decisionYields } from './market.mjs';

const el = id => document.getElementById(id);
const formatter = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const calendarText = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateText = value => calendarText.format(new Date((typeof value === 'number' ? value : day(value)) * 86400000));
const money = value => formatter.format(value) + ' บ.';
const percent = value => value === null ? '—' : formatter.format(value) + '%';
const number = id => {
  const input = el(id).value.trim().replace(/,/g, '').replace(/[๐-๙]/g, digit => '๐๑๒๓๔๕๖๗๘๙'.indexOf(digit));
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(input) ? Number(input) : NaN;
};
// Format the amount as text instead of coercing to Number, preserving cents,
// partially typed decimals and the caret while thousands separators move.
const investmentInput = el('investment');
function formatInvestment() {
  const value = investmentInput.value;
  const start = investmentInput.selectionStart ?? value.length;
  const end = investmentInput.selectionEnd ?? start;
  const direction = investmentInput.selectionDirection;
  const raw = value.replace(/,/g, '').replace(/[๐-๙]/g, digit => '๐๑๒๓๔๕๖๗๘๙'.indexOf(digit));
  // Do not silently turn malformed values (such as 10abc) into valid money.
  if (!/^\d*(?:\.\d*)?$/.test(raw)) return;
  const [whole, fraction] = raw.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
    (fraction === undefined ? '' : '.' + fraction);
  if (grouped === value) return;
  const position = offset => {
    const count = value.slice(0, offset).replace(/,/g, '').length;
    let index = 0, seen = 0;
    while (index < grouped.length && seen < count) {
      if (grouped[index++] !== ',') seen++;
    }
    return index;
  };
  investmentInput.value = grouped;
  investmentInput.setSelectionRange(position(start), position(end), direction ?? 'none');
}
investmentInput.addEventListener('input', event => {
  if (!event.isComposing) formatInvestment();
});
investmentInput.addEventListener('compositionend', formatInvestment);
// Backspace/delete at a separator should remove a digit in one gesture.
investmentInput.addEventListener('beforeinput', event => {
  if (!event.cancelable || event.isComposing) return;
  const {value, selectionStart:start, selectionEnd:end} = investmentInput;
  if (start === null || start !== end) return;
  const backward = event.inputType === 'deleteContentBackward' && value[start-1] === ',' && /\d/.test(value[start-2] ?? '');
  const forward = event.inputType === 'deleteContentForward' && value[start] === ',' && /\d/.test(value[start+1] ?? '');
  if (!backward && !forward) return;
  event.preventDefault();
  investmentInput.setRangeText('', backward ? start-2 : start, backward ? start : start+2, 'start');
  formatInvestment();
  investmentInput.dispatchEvent(new Event('input', {bubbles:true}));
});
// Selecting the original amount on first focus makes replacing it one step.
// Subsequent clicks in the focused field still allow normal caret placement.
let firstMoneyClick = false;
investmentInput.addEventListener('mousedown', () => {
  firstMoneyClick = document.activeElement !== investmentInput;
});
investmentInput.addEventListener('focus', () => investmentInput.select());
investmentInput.addEventListener('mouseup', event => {
  if (!firstMoneyClick) return;
  firstMoneyClick = false;
  event.preventDefault();
  investmentInput.select();
});
investmentInput.addEventListener('blur', () => {
  firstMoneyClick = false;
  formatInvestment();
});
const WITHHOLDING = 'https://www.rd.go.th/43377.html';
const REGISTRAR = 'https://www.bot.or.th/th/our-services/bond-and-debt-securities-services/bond-interest-and-principal-payment-services.html';
const THAIBMA = 'https://www.thaibma.or.th/Doc/convention/StandardFormular/2-1convention_formula.pdf';
const DATA_URL = 'https://thai-gov-bond-master-siegfriedken-4066.vercel.app/bonds.json';
const UPDATE_ROOT = 'https://raw.githubusercontent.com/siegfriedken/thai-gov-bond-master/main/public';
const CATALOG_KEY = 'thai-gov-bond-master:last-good:v1';
const checkText = new Intl.DateTimeFormat('th-TH', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok'
});
const channels = {
  wallet: 'วอลเล็ต สบม. ในแอปเป๋าตัง',
  broker: 'ธนาคารหรือโบรกเกอร์ที่จำหน่ายรุ่นนี้',
  bank: 'ธนาคารตัวแทนจำหน่าย'
};

let catalog, bond, allResults = [], resultIndex = 0, calculated = false, beforeRedeem = '';
let referenceKey = '';
let referenceNet = null;
let marketData = null, marketSource = 'loading', marketKey = '', simulatedYield = null, benchmarkYield = null, yieldOrigin = '';
const setText = (id, value) => { el(id).textContent = value; };
const show = (id, visible) => { el(id).hidden = !visible; };
const checkedRadio = (name) => document.querySelector('input[name="' + name + '"]:checked')?.value || '';
const link = (url, label) => {
  const item = document.createElement('li');
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.textContent = label;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  item.append(anchor);
  return item;
};

function couponRuns(series) {
  const rates = [];
  for (const row of series.coupons) {
    if (rates.at(-1)?.rate === row.rate) rates.at(-1).end = row.end;
    else rates.push({ rate: row.rate, start: row.start, end: row.end });
  }
  return rates;
}

function assignBond(series, keepInputs = false) {
  bond = series;
  setText('series-value', series.symbol + ' · ' + series.name);
  show('bond-card', true);
  setText('series-status', series.status === 'verified' ?
    'ยืนยันข้อมูลรุ่นแล้ว · ตรวจ ' + dateText(series.lastVerified) : 'ข้อมูลรุ่นยังไม่ครบ');
  if (series.status !== 'verified') {
    setText('coupon-summary', 'รอตรวจข้อมูลจากเอกสารทางการ');
    setText('bond-dates', series.reason);
    setText('bond-channel', '');
    setText('evidence', 'ข้อมูลรุ่นยังไม่ครบ · ตรวจล่าสุด ' + dateText(series.lastVerified));
    el('sources').replaceChildren(...series.sources.map((url, i) => link(url, 'เอกสารอ้างอิง ' + (i + 1))));
    el('calculate').disabled = true;
    for (const id of ['buy-choice', 'sell-choice', 'buy-xi', 'sell-xi']) show(id, false);
    clearOutput();
    return;
  }
  const runs = couponRuns(series);
  setText('coupon-summary', runs.length === 1 ? 'ดอกเบี้ย ' + percent(runs[0].rate) + ' ต่อปี' :
    'ดอกเบี้ยตามช่วง ' + runs.map(row => percent(row.rate)).join(' → ') + ' ต่อปี');
  setText('bond-dates', 'เริ่มขายได้ ' + dateText(series.firstSale) + ' · ครบกำหนด ' + dateText(series.maturity));
  setText('bond-channel', channels[series.channel]);
  const verifiedCount = series.coupons.filter(row => row.cutoff != null).length;
  setText('evidence', 'ตรวจสอบข้อกำหนดรุ่น ' + dateText(series.lastVerified) + ' · ISIN ' +
    (series.isin ?? 'รอยืนยัน') + ' · วันที่ตัดสิทธิยืนยันแล้ว ' + verifiedCount + ' จาก ' +
    series.coupons.length + ' งวด · ' + series.basis + ' · จ่าย ' + series.frequency + ' งวดต่อปี · ' +
    (series.roll === 'FOLLOWING' ? 'เลื่อนวันจ่ายเป็นวันทำการถัดไป' : 'จ่ายตามวันกำหนด') +
    (runs.length > 1 ? ' · ' + runs.map(row => dateText(row.start) + ' ถึง ' + dateText(day(row.end) - 1) +
      ' ' + percent(row.rate)).join(' / ') : ''));
  el('sources').replaceChildren(...series.sources.map((url, i) => link(url, 'เอกสารของ ' + series.symbol + ' (' + (i + 1) + ')')),
    ...(series.cutoffSources ?? []).map(url => link(url, 'เอกสารยืนยันวันตัดสิทธิ')),
    link(REGISTRAR, 'ธปท. · วันจ่ายเงินและการตัดสิทธิ'),
    ...catalog.calendar.sources.slice(0, 3).map((url, i) => link(url, 'ปฏิทินสถาบันการเงิน (' + (i + 1) + ')')),
    link(THAIBMA, 'ThaiBMA · แบบจำลองจาก Yield'), link(WITHHOLDING, 'กรมสรรพากร · ภาษีพันธบัตร'));
  if (!keepInputs) {
    const sampleBuy = el('secondary').checked ? following(day(series.firstSale), catalog.holidays) : day(series.issue);
    const sampleSale = el('redeem').checked ? day(series.maturity) :
      following(Math.max(day(series.firstSale), el('secondary').checked ? addMonths(sampleBuy, 6) : sampleBuy + 1), catalog.holidays);
    el('buy').value = iso(sampleBuy);
    el('sell').value = iso(Math.min(day(series.maturity), sampleSale));
    beforeRedeem = '';
    el('yield').value = runs[0].rate.toFixed(2);
    yieldOrigin='';
    el('buy-cash').value = '';
  }
  el('calculate').disabled = false;
  updateForm();
}

function listSeries(query = '') {
  const search = query.trim().toLocaleLowerCase('th');
  const rows = catalog.series.filter(row => [row.symbol, row.name, row.isin, channels[row.channel]]
    .some(value => typeof value === 'string' && value.toLocaleLowerCase('th').includes(search)));
  const items = rows.map(row => {
    const li = document.createElement('li'), button = document.createElement('button');
    button.type = 'button';
    button.textContent = row.symbol + ' · ' + row.name + ' · ' +
      (row.status === 'verified' ? channels[row.channel] : 'รอตรวจข้อมูล');
    button.addEventListener('click', () => {
      closeSeries();
      invalidateRights();
      assignBond(row);
      el('series-button').focus();
    });
    li.append(button);
    return li;
  });
  if (items.length === 0) {
    const empty = document.createElement('li');
    empty.textContent = 'ไม่พบรุ่นที่ค้นหา';
    items.push(empty);
  }
  el('series-list').replaceChildren(...items);
}

function closeSeries() {
  show('series-menu', false);
  el('series-button').setAttribute('aria-expanded', 'false');
}

function val() {
  return {
    investment: number('investment'), buy: el('buy').value, sell: el('sell').value,
    cashBuy: el('buy-cash').value, yield: number('yield'), fees: number('fees'),
    mode: el('secondary').checked ? 'secondary' : 'primary', redeem: el('redeem').checked,
    entryMode: el('entry-mode').value, entryQuote: number('entry-quote'),
    buyRight: checkedRadio('buyRight'), sellRight: checkedRadio('sellRight'),
    principalConfirmed: el('principal-checked').checked,
    tax: { coupon: number('coupon-tax'), gain: number('gain-tax'),
      accrued: number('accrued-tax'), method: el('tax-method').value }
  };
}

function invalidateRights() {
  document.querySelectorAll('input[name=buyRight], input[name=sellRight]').forEach(input => { input.checked = input.value === ''; });
  el('principal-checked').checked = false;
}

const timingText = { before: 'ก่อนวันตัดสิทธิ', on: 'ตรงวันตัดสิทธิ', after: 'หลังวันตัดสิทธิ' };

function showCutoff(side, situation) {
  const known = situation && situation.timing !== 'unknown';
  show(side + '-xi', known);
  show(side + '-choice', situation && !known);
  if (!situation) return '';
  const payment = 'ดอกเบี้ยงวด ' + dateText(situation.coupon.pay);
  const action = side === 'buy' ? 'ซื้อ' : 'ขาย';
  if (!known) {
    setText(side + '-period', payment + ' · ยังไม่ทราบวันตัดสิทธิที่ยืนยันได้');
    return action + ' · งวดนี้ยังไม่มีวัน XI ที่ยืนยัน';
  }
  const recipient = situation.entitlement
    ? (side === 'buy' ? 'เราได้ดอกเบี้ยงวดนี้' : 'ผู้ซื้อได้ดอกเบี้ยงวดนี้')
    : (side === 'buy' ? 'ผู้ขายเดิมได้ดอกเบี้ยงวดนี้' : 'เราได้ดอกเบี้ยงวดนี้');
  setText(side + '-xi', action + timingText[situation.timing] + ' · วันตัดสิทธิ ' +
    dateText(situation.coupon.cutoff) + ' · ' + recipient + ' (' + payment + ')');
  return action + ' ' + (situation.entitlement ? 'Cum' : 'Ex') + ' · XI ' + dateText(situation.coupon.cutoff);
}

function principalConfirmation(input) {
  if (bond?.status !== 'verified' || bond.principalCutoff !== null) return false;
  const maturity = day(bond.maturity);
  return [[input.buy, input.mode === 'secondary'], [input.sell, !input.redeem]].some(([value, active]) =>
    active && day(value) < maturity && day(value) >= maturity - 30);
}

function updateForm() {
  if (bond?.status !== 'verified') return;
  const input = val();
  const redemption = input.redeem || input.sell === bond.maturity;
  el('ref-tab').disabled = redemption;
  if (redemption && !el('ref-panel').hidden) selectTab('calc-tab',false);
  updateMode();
  el('sell').disabled = input.redeem;
  show('entry-fields', input.mode === 'secondary');
  setText('buy-help', input.mode === 'secondary' ? 'วันที่จ่ายเงินและเริ่มเป็นเจ้าของ' : 'วันที่เริ่มนับดอกเบี้ยตามรายการ');
  const quoteIsPrice = input.entryMode === 'price';
  setText('entry-label', quoteIsPrice ? 'ราคาที่จ่ายต่อเงินต้น 100 บาท' : 'ผลตอบแทนตอนซื้อ (%)');
  setText('entry-help', quoteIsPrice ? 'ใส่ราคาที่รวมดอกเบี้ยแล้ว เช่น 101.25' : 'ใช้ Yield ตอนซื้อจากผู้ให้บริการ');
  show('accrued-wrap', input.tax.method === 'split');
  show('principal-option', principalConfirmation(input));
  const coupons = schedule(bond, catalog.holidays);
  const buyStatus = showCutoff('buy', input.mode === 'secondary' && cutoffState(coupons, day(input.buy)));
  const sellStatus = showCutoff('sell', !redemption && cutoffState(coupons, day(input.sell)));
  setText('advanced-xi', [buyStatus, sellStatus].filter(Boolean).join(' / '));
  if (calculated || !el('ref-panel').hidden) draw(false);
}

function clearOutput() {
  show('results', false);
  show('advanced-result', false);
  show('empty-result', true);
  allResults = [];
  updateReference();
}

function tableRow(values) {
  const row = document.createElement('tr');
  for (const value of values) {
    const cell = document.createElement('td');
    cell.textContent = value;
    row.append(cell);
  }
  return row;
}

function item(label, value) {
  const row = document.createElement('div');
  const term = document.createElement('dt');
  const detail = document.createElement('dd');
  term.textContent = label; detail.textContent = value; row.append(term, detail);
  return row;
}

const quoteFields = ['ref-quote-one', 'ref-quote-two'];
const yieldFields = ['ref-yield-one', 'ref-yield-two'];

function formattedRange(values, format) {
  const low = format(Math.min(...values)), high = format(Math.max(...values));
  return low === high ? low : low + ' – ' + high;
}

function compareYields() {
  const estimates = el('ref-yield-estimates');
  estimates.replaceChildren();
  show('ref-yield-estimates', false);
  const rates = yieldFields.map(id => el(id).value.trim() === '' ? null : number(id));
  const rows = allResults.map(({result}) => result);
  if (rates.some(rate => rate !== null && (!Number.isFinite(rate) || rate < -20 || rate > 100))) {
    return 'ใส่ Yield ระหว่าง −20% ถึง 100% เช่น 2.55';
  }
  if (!rows.length || rows[0].redemption || rates.every(rate => rate === null)) return '';
  const face = rows[0].face;
  if (!rows.every(result => Math.abs(result.face - face) < 0.005)) {
    return 'เลือกสิทธิรับดอกเบี้ยตอนซื้อในแท็บคำนวณ เพื่อเทียบเงินต้นจำนวนเดียวกัน';
  }
  const payouts = rates.map(rate => rate === null ? null : rows.map(result => Math.round(result.netAtYield(rate) * 100)));
  payouts.forEach((values, index) => {
    if(values) {
      estimates.append(item('เงินขายสุทธิประมาณการ · เจ้า ' + (index + 1), formattedRange(values, cents => money(cents / 100))));
      if(benchmarkYield!==null) estimates.append(item('ส่วนต่าง Yield รวมจากอ้างอิง · เจ้า '+(index+1),bpText((rates[index]-benchmarkYield)*100)));
    }
  });
  show('ref-yield-estimates', true);
  if (payouts.some(values => values === null)) return '';
  const gaps = payouts[0].map((value, index) => value - payouts[1][index]);
  if (gaps.every(gap => gap === 0)) return 'ทั้งสองข้อเสนอได้เงินสุทธิประมาณการเท่ากัน';
  const better = Math.sign(gaps.find(gap => gap !== 0));
  return 'เจ้า ' + (better > 0 ? '1' : '2') + ' ได้เงินสุทธิประมาณการมากกว่า ' +
    formattedRange(gaps.map(Math.abs), cents => money(cents / 100));
}

function compareNetQuotes() {
  const cents = quoteFields.map(id => {
    if (el(id).value.trim() === '') return null;
    const amount = number(id) * 100;
    return amount > 0 && Number.isSafeInteger(Math.round(amount)) && Math.abs(amount - Math.round(amount)) < 0.0001
      ? Math.round(amount) : NaN;
  });
  let message = '';
  if (cents.some(Number.isNaN)) {
    message = 'ใส่ยอดเกิน 0 บาทและใช้ทศนิยมไม่เกิน 2 ตำแหน่ง';
  } else if (cents.every(value => value !== null)) {
    const gap = cents[0] - cents[1];
    message = gap === 0 ? 'ทั้งสองข้อเสนอได้เงินสุทธิเท่ากัน' :
      'ข้อเสนอ ' + (gap > 0 ? '1' : '2') + ' ได้เงินสุทธิมากกว่า ' + money(Math.abs(gap) / 100);
  } else if (referenceNet !== null && cents.some(value => value !== null)) {
    const gap = (cents[0] ?? cents[1]) - referenceNet;
    message = gap === 0 ? 'ยอดเสนอเท่ากับเงินขายสุทธิที่ประเมิน' :
      'ยอดเสนอ' + (gap > 0 ? 'สูง' : 'ต่ำ') + 'กว่าที่ประเมิน ' + money(Math.abs(gap) / 100);
  }
  return message;
}

function compareQuotes() {
  const byYield = el('ref-mode').value === 'yield';
  const usable = !!allResults.length && !allResults[0].result.redemption;
  setText('ref-help', byYield ?
    'กรอก Yield ฝั่งรับซื้อสำหรับรุ่น เงินต้น และวันรับเงินเดียวกัน ไม่บวก Mark-up ซ้ำในราคาที่ได้รับ ส่วนต่างจากอ้างอิงคือส่วนต่างรวม ไม่ใช่กำไรของ Dealer ที่ยืนยันแล้ว' :
    'ขอยอดเงินขายสุทธิหลังหักภาษีและค่าธรรมเนียม สำหรับรุ่น เงินต้น และวันรับเงินเดียวกัน ดอกเบี้ยที่จ่ายแยกภายหลังให้เทียบต่างหาก');
  show('ref-mode-wrap', usable);
  show('ref-help', usable);
  show('ref-yields', usable && byYield);
  show('ref-quotes', usable && !byYield);
  if (!usable || !byYield) show('ref-yield-estimates', false);
  const message = !usable ? '' : byYield ? compareYields() : compareNetQuotes();
  setText('ref-comparison', message);
  show('ref-comparison', !!message);
}

const bpText = v => (v>0?'+':'')+new Intl.NumberFormat('th-TH',{maximumFractionDigits:4}).format(v)+' bp';
const precisePercent = v => Number.isFinite(v) ? new Intl.NumberFormat('th-TH',{minimumFractionDigits:2,maximumFractionDigits:4}).format(v)+'%' : '—';
const returnRange = values => values?.length&&values.every(Number.isFinite)
  ? formattedRange(values,v=>percent(v*100)) : '—';
const cashRange = values => formattedRange(values, n => new Intl.NumberFormat('th-TH',{maximumFractionDigits:0}).format(n)+' บ.');
function modelCard(label, model, shift, stress=false) {
  const card=document.createElement('article');
  card.className='market-card'+(stress?' stress':'');
  const title=document.createElement('h4');
  title.textContent=label;
  const facts=document.createElement('dl');
  const total=document.createElement('p'); total.className='scenario-total'; total.textContent=cashRange(model.total);
  const profit=document.createElement('p'); profit.className='caption'; profit.textContent='กำไร/ขาดทุน '+cashRange(model.profit);
  const detail=document.createElement('details'); const summary=document.createElement('summary'); summary.textContent='ดูรายละเอียด';
  facts.append(item('Yield ตอนขาย',precisePercent(model.yieldPct)),item('Yield ตลาดเปลี่ยน',bpText(shift)),item('เงินขายสุทธิ',cashRange(model.net)));
  const returns=document.createElement('dl');returns.className='return-pair';
  returns.append(item('ช่วงถือ',returnRange(model.holding)),item('ต่อปี',returnRange(model.annual)));
  detail.append(summary,facts); card.append(title,total,returns,profit,detail);
  return card;
}

function renderDecision(input=val()) {
  setText('decision-breakeven','—');
  show('decision-results',false);
  show('decision-rights',false);
  show('decision-error',false);
  show('decision-sensitivity',false);
  show('decision-target-scenario',false);
  el('decision-rows').replaceChildren();
  if(bond?.status!=='verified'||input.redeem||input.sell===bond.maturity)return;
  try {
    const d=decisionYields(bond,catalog.holidays,input,number('decision-target'));
    const ceiling=r=>r===null?'ไม่พบในช่วงคำนวณ':precisePercent(Math.floor(r[0]*10000)/10000);
    setText('decision-breakeven',ceiling(d.breakeven));
    setText('decision-target-yield',ceiling(d.target));
    setText('decision-rights','ยังไม่ทราบสิทธิรับดอกเบี้ยบางงวด จึงใช้ Yield สูงสุดที่ครอบคลุมทุกกรณีตามสมมติฐาน');
    show('decision-rights',d.caseCount>1);
    if(d.targetScenario){
      const x=d.targetScenario;
      setText('decision-return-context','Yield ขายจำลอง '+precisePercent(x.yieldPct)+' · ลงทุน '+(day(input.sell)-day(input.cashBuy||input.buy))+' วัน · หลังภาษีและค่าธรรมเนียม');
      setText('decision-holding',returnRange(x.holding));
      setText('decision-annual',returnRange(x.annual));
      setText('decision-return-cash','เงินขายสุทธิ '+cashRange(x.net)+' · กำไร/ขาดทุนรวม '+cashRange(x.profit));
      show('decision-target-scenario',true);
    }
    if(d.anchor!==null){
      for(const x of d.sensitivity){
        const tr=document.createElement('tr');tr.className='decision-rate-row';
        for(const value of [precisePercent(x.yieldPct),returnRange(x.holding),returnRange(x.annual)]){
          const td=document.createElement('td');td.textContent=value;tr.append(td);
        }
        if(x.shiftBp===0)tr.classList.add('decision-anchor');
        const details=document.createElement('tr');details.className='decision-cash-row';
        if(x.shiftBp===0)details.classList.add('decision-anchor');
        const td=document.createElement('td');td.colSpan=3;
        td.textContent='เงินขายสุทธิ '+cashRange(x.net)+' · กำไร/ขาดทุนรวม '+cashRange(x.profit);
        details.append(td);
        el('decision-rows').append(tr,details);
      }
      show('decision-sensitivity',d.sensitivity.length>0);
    }
    show('decision-results',true);
  } catch(error) {
    setText('decision-error',error.message);show('decision-error',true);
  }
}

function renderMarket() {
  if(el('ref-panel').hidden) return;
  const input=val(), today=bangkokToday(), saleDay=day(input.sell);
  const known=bond?.status==='verified';
  for(const id of ['market-valuation','market-scenarios','market-markup-detail','market-error','market-warning','market-use','markup-impact','market-rights']) show(id,false);
  el('market-tech').replaceChildren();
  setText('market-mark-title','Yield ที่ใช้ Mark (จำลอง)');
  setText('market-mark-value','—');
  setText('market-mark-source','ยังไม่มี Yield ที่ใช้ตีราคา');
  setText('market-mark-check','');
  show('market-mark-values',false);
  show('market-mark-historical',false);
  show('market-mark-manual',false);
  el('market-mark-card').dataset.state='empty';
  simulatedYield=null; referenceNet=null; benchmarkYield=null;
  el('market-facts').replaceChildren();
  setText('market-checked','');
  show('market-model',known && !input.redeem && input.sell!==bond.maturity);
  if(!known || input.redeem || input.sell===bond?.maturity) {
    setText('market-status',known?'ถือจนครบกำหนด ไม่ต้องประเมินราคารับซื้อ':'เลือกรุ่นและระบุข้อมูลการลงทุนก่อน');return;
  }
  renderDecision(input);
  const key=JSON.stringify([bond.symbol,input.sell]);
  const changed=marketKey!==key;
  const residual=(day(bond.maturity)-saleDay)/365.25;
  if(!Number.isFinite(residual)||residual<=0){setText('market-status','กรุณาระบุวันขายก่อนครบกำหนดในแท็บคำนวณ');return;}
  if(changed){
    for(const id of ['market-manual','market-low-yield','market-high-yield','market-date']) el(id).value='';
    const low=residual>1?Math.max(1,Math.floor(residual)):residual>.5?.5:residual>.25?.25:residual>1/12?.0833:Math.max(.001,residual/2);
    const high=residual>1?Math.floor(residual)+1:residual>.5?1:residual>.25?.5:residual>1/12?.25:.25;
    el('market-low-years').value=String(low);
    el('market-high-years').value=String(high);
    marketKey=key;
  }
  setText('market-tenor','อายุคงเหลือ ณ วันขาย: '+formatter.format(residual)+' ปี');
  el('market-date').max=today;
  const ref=marketReference(marketData,residual,today);
  const method=el('market-method').value;
  const manualMode=method==='manual'||method==='curve';
  show('market-manual-wrap',method==='manual');
  show('market-curve-wrap',method==='curve');
  show('market-date-wrap',manualMode);
  let sourceYield=null, sourceDate=null, sourceLabel='', sourceError='';
  const warn=[];
  el('market-facts').append(item('อายุคงเหลือของรุ่น ณ วันขาย',formatter.format(residual)+' ปี'));
  if(ref) {
    el('market-facts').append(item('พันธบัตรที่ประมูลอ้างอิง',ref.symbol+' · '+formatter.format(ref.remaining)+' ปี'),
      item('Yield เฉลี่ยที่ประมูลได้ (ไม่ใช่ Yield ตลาด)',precisePercent(ref.yieldPct)),
      item('วันที่ประมูล',dateText(ref.auction)+' · '+ref.ageDays+' วันก่อน'));
  }
  const sourceUnavailable=marketData?.status==='unavailable'||['snapshot','saved','unavailable'].includes(marketSource)||
    (marketData && Date.now()-Date.parse(marketData.lastSuccessfulCheck)>3*86400000);
  if(marketData) {
    const checked='ตรวจไฟล์ประมูลล่าสุด '+checkText.format(Date.parse(marketData.lastSuccessfulCheck))+' น. (ไม่ใช่วันที่ราคา)';
    setText('market-checked',checked);
    setText('market-mark-check',checked);
  }
  if(manualMode){
    try {
      sourceDate=marketInputDate(el('market-date').value,today);
      if(method==='manual'){
        if(el('market-manual').value.trim()) sourceYield=number('market-manual');
        sourceLabel='Yield ที่คุณกรอก';
      }else{
        const fields=['market-low-years','market-low-yield','market-high-years','market-high-yield'];
        if (fields.every(id=>el(id).value.trim())) sourceYield=interpolateYield(residual,...fields.map(number));
        sourceLabel='Yield ประมาณระหว่างสองจุดที่คุณกรอก';
      }
      if(sourceYield!==null && (!Number.isFinite(sourceYield)||sourceYield< -10||sourceYield>30))
        throw Error('กรอก Yield อ้างอิงระหว่าง −10% ถึง 30%');
      if(sourceDate?.ageDays>7) warn.push('Yield ที่กรอกมีอายุ '+sourceDate.ageDays+' วัน');
      if(!sourceDate) warn.push('ไม่ได้ระบุวันที่ของ Yield จึงยืนยันความใหม่ไม่ได้');
      setText('market-status',sourceYield===null?'กรอก Yield ตลาดเพื่อประเมินเงินขาย':sourceLabel+' '+precisePercent(sourceYield)+(sourceDate?' · '+dateText(sourceDate.date):' · ไม่ระบุวันที่')+' (สมมติฐาน ไม่ใช่ราคารับซื้อจริง)');
    } catch(error){sourceError=error.message;sourceYield=null;setText('market-status','ตรวจข้อมูล Yield ที่กรอก');}
  } else {
    sourceYield=auctionYield(ref,method==='historical');
    if(method==='auto' && sourceUnavailable) sourceYield=null;
    sourceLabel='ผลประมูลย้อนหลัง ธปท.';
    if(ref) {
      sourceDate={date:ref.auction,ageDays:ref.ageDays};
      setText('market-status','ผลประมูล '+ref.symbol+' · '+dateText(ref.auction)+' · '+ref.ageDays+' วันก่อน · ไม่ใช่ Yield ตลาดวันนี้');
      if(ref.ageDays>7 && method==='auto')warn.push('ข้อมูลประมูลเกิน 7 วัน จึงไม่ใช้ประเมินอัตโนมัติ เลือกกรอก Yield ตลาด หรือใช้ผลประมูลเก่าย้อนหลังด้วยตนเอง');
      else if(ref.ageDays>7)warn.push('คุณเลือกใช้ผลประมูลเก่าเพื่อจำลอง ไม่ใช่ราคาเสนอปัจจุบัน');
    } else setText('market-status',marketSource==='loading'?'กำลังโหลดผลประมูล…':'ยังไม่พบผลประมูลเทียบเคียงภายใน 45 วัน · กรุณากรอก Yield ตลาด');
    if(sourceUnavailable)warn.push('ข้อมูลผลประมูลสำรองหรือการตรวจล่าสุดไม่สำเร็จ'+(method==='auto'?' · งดประเมินอัตโนมัติ':' · ใช้จำลองเท่านั้น'));
  }
  if(day(today)<day(bond.firstSale)) warn.push('ยังขายไม่ได้ · วันแรกตามเงื่อนไข '+dateText(bond.firstSale)+' (ต้องเป็นวันทำการ)');
  if(saleDay<day(today)) warn.push('วันที่ขายเป็นวันในอดีต · Benchmark ปัจจุบันใช้จำลองย้อนหลังเท่านั้น');
  setText('market-warning',warn.join('\n'));
  show('market-warning',warn.length>0);
  if(sourceError){setText('market-mark-source','ข้อมูล Yield ไม่ถูกต้อง');setText('market-error',sourceError);show('market-error',true);return;}
  const dealerBp=number('dealer-markup'), liquidityBp=number('market-liquidity');
  const validMarkup=Number.isFinite(dealerBp)&&dealerBp>=0&&dealerBp<=500;
  el('dealer-markup').setAttribute('aria-invalid', String(!validMarkup));
  setText('markup-value',validMarkup?'= '+precisePercent(dealerBp/100):'0–500 bp');
  for(const button of document.querySelectorAll('[data-markup]')) button.setAttribute('aria-pressed',String(validMarkup&&Number(button.dataset.markup)===dealerBp));
  if(!validMarkup){setText('market-error','กรอกส่วนต่าง 0–500 bp เช่น 50 หรือ 37.5');show('market-error',true);return;}
  // The historical illustration is never assigned to the active valuation until opted in.
  const hasSource=sourceYield!==undefined&&sourceYield!==null;
  const oldExample=!hasSource&&method==='auto'&&auctionYield(ref,true)!==null;
  const basis=hasSource?sourceYield:oldExample?ref.yieldPct:null;
  if(!hasSource&&!manualMode)show('market-mark-manual',true);
  if(oldExample)show('market-mark-historical',true);
  if(basis===null) {
    setText('market-mark-source',manualMode?'กรอก Yield ที่ต้องการใช้ก่อน':'ยังไม่มีผลประมูลเทียบเคียงที่ใช้ได้ · กรอก Yield ตลาดเอง');
    return;
  }
  let mark;
  try { mark=exitYield({referenceYield:basis,liquidityBp,dealerBp}); }
  catch(error){setText('market-mark-source','ตรวจสอบส่วนต่างราคา');setText('market-error',error.message);show('market-error',true);return;}
  el('market-mark-card').dataset.state=oldExample?'historical-preview':manualMode?'manual':'auction';
  setText('market-mark-title',oldExample?'ตัวอย่าง Yield จากผลประมูลเก่า (ยังไม่ใช้คำนวณ)':'Yield ที่ใช้ Mark (จำลอง)');
  setText('market-mark-value',precisePercent(mark));
  setText('market-mark-reference',precisePercent(basis));
  setText('market-mark-dealer',bpText(dealerBp));
  setText('market-mark-liquidity',bpText(liquidityBp));
  show('market-mark-liquidity-row',liquidityBp!==0);
  show('market-mark-values',true);
  const dated=sourceDate?' · '+dateText(sourceDate.date)+' · '+sourceDate.ageDays+' วันก่อน':' · ไม่ระบุวันที่';
  setText('market-mark-source',(manualMode?sourceLabel:'ผลประมูล ธปท. '+ref.symbol)+dated+' · ไม่ใช่ราคาที่ผู้รับซื้อยืนยัน');
  if(oldExample||!hasSource)return;
  try {
    const make=(marketShiftBp=0,markup=dealerBp)=>valueExit(bond,catalog.holidays,input,
      exitYield({referenceYield:sourceYield,marketShiftBp,liquidityBp,dealerBp:markup}));
    const base=make();
    simulatedYield=base.yieldPct; benchmarkYield=sourceYield;
    referenceNet=Math.round(base.net[0]*100)===Math.round(base.net[1]*100)?Math.round(base.net[0]*100):null;
    setText('market-total',cashRange(base.total));
    const noDealer=make(0,0);
    // Compare paired entitlement outcomes, not independent min/max values.
    const costs=base.rows.map((row,i)=>noDealer.rows[i].net-row.net);
    const before=base.rows.map(row=>row.couponBefore), after=base.rows.map(row=>row.couponAfter);
    el('market-base').replaceChildren(item('กำไร/ขาดทุนหลังภาษี',cashRange(base.profit)),
      item('เงินขายสุทธิ (เฉพาะวันขาย)',cashRange(base.net)));
    setText('market-holding',returnRange(base.holding));
    setText('market-annual',returnRange(base.annual));
    el('market-breakdown').replaceChildren(item('เงินลงทุน',cashRange(base.rows.map(row=>row.investment))),
      item('ดอกเบี้ยรับถึงวันขาย',cashRange(before)),item('ดอกเบี้ยที่จะรับหลังขาย',cashRange(after)));
    el('market-tech').replaceChildren(item('ที่มาของ Yield ที่ใช้',sourceLabel),item('วันที่ของ Yield ที่ใช้',sourceDate?dateText(sourceDate.date):'ไม่ได้ระบุ'),item('Yield อ้างอิง',precisePercent(sourceYield)),
      item('ส่วนต่างสภาพคล่องสมมติ',bpText(liquidityBp)),item('Dealer mark-up สมมติ',bpText(dealerBp)),
      item('Yield รับซื้อจำลอง',precisePercent(base.yieldPct)),
      item('เงินขายสุทธิที่ลดลงจาก Dealer mark-up',cashRange(costs)),
      item('Yield ขายคุ้มทุน',base.breakeven.length?formattedRange(base.breakeven,precisePercent):'ไม่พบในช่วงคำนวณ'));
    setText('markup-impact','ส่วนต่างที่เลือกทำให้เงินขายลดลงประมาณ '+cashRange(costs)+' เทียบกับไม่เผื่อส่วนต่างผู้รับซื้อ');
    show('markup-impact',true);
    setText('market-rights','แสดงเป็นช่วง เพราะยังไม่ทราบว่าใครมีสิทธิรับดอกเบี้ยบางงวด');
    show('market-rights',base.rows.length>1);
    show('market-valuation',true);show('market-use',true);
    const historical=!manualMode&&ref ? historicalMoves(marketData,residual,today,input.sell):null;
    let lower=-25, upper=25;
    if(historical) {
      lower=Math.min(historical.lowBp,0); upper=Math.max(historical.highBp,0);
      setText('market-history','การเปลี่ยน Yield ผลประมูลในอดีต '+historical.months+' เดือน · '+historical.count+' คู่ข้อมูลรายเดือน · P10/P90 '+bpText(historical.lowBp)+' / '+bpText(historical.highBp)+' (ไม่ใช่ความน่าจะเป็นหรือราคาที่รับประกัน)');
    } else setText('market-history','ข้อมูลย้อนหลังไม่พอสำหรับช่วงถือที่เลือก · จำลองตลาด ±25 bp เท่านั้น และทดสอบ +100 bp');
    if(saleDay<=day(today)) {
      lower=-25;upper=25;
      setText('market-history','จำลองความไวของราคา ±25 bp และ +100 bp ไม่ใช่การพยากรณ์');
    }
    const down=make(lower),up=make(upper),stressBp=Math.max(100,upper),stress=make(stressBp);
    el('market-cards').replaceChildren(modelCard('ดอกเบี้ยตลาดลดลง',down,lower),
      modelCard('ดอกเบี้ยตลาดสูงขึ้น',up,upper),modelCard('ดอกเบี้ยตลาดสูงขึ้นมาก',stress,stressBp,true));
    show('market-scenarios',true);
    el('market-markup-grid').replaceChildren(...[...new Set([0,25,50,75,100,dealerBp])].sort((a,b)=>a-b).map(bp=>{
      const scenario=make(0,bp),d=document.createElement('dl');
      d.append(item('Mark-up '+bpText(bp)+' · Yield '+precisePercent(scenario.yieldPct),cashRange(scenario.net)));
      return d;
    }));
    show('market-markup-detail',true);
  } catch(error) {
    setText('market-error',error.message);show('market-error',true);
  }
}

async function refreshMarketView(fresh=false) {
  el('market-reload').disabled=true;
  const [live,snapshot]=await Promise.allSettled([
    fetchJson(UPDATE_ROOT+'/market.json',fresh).then(validateMarket),
    fetchJson('/market.json',fresh).then(validateMarket)
  ]);
  const choices=[live,snapshot].map((entry,i)=>entry.status==='fulfilled'?{data:entry.value,source:i===0?'worker':'snapshot'}:null).filter(Boolean);
  if(marketData) choices.push({data:marketData,source:'saved'});
  choices.sort((a,b)=>Date.parse(b.data.lastSuccessfulCheck)-Date.parse(a.data.lastSuccessfulCheck)||
    Date.parse(b.data.checkedAt)-Date.parse(a.data.checkedAt));
  if(choices[0]) {marketData=choices[0].data;marketSource=choices[0].source;}
  else marketSource='unavailable';
  el('market-reload').disabled=false;renderMarket();compareQuotes();
}

function updateReference() {
  if (el('ref-panel').hidden) return;
  const estimate = el('ref-estimate');
  const saleDate = el('sell').value;
  const wallet = bond?.channel === 'wallet';
  const known = bond?.status === 'verified';
  const rows = allResults.map(({ result }) => result);
  const sale = rows[0];
  const usable = !!sale && !sale.redemption;
  const sameFace = usable && rows.every(result => Math.abs(result.face - sale.face) < 0.005);
  referenceNet = null;
  const key = usable ? JSON.stringify([bond.symbol, saleDate, sameFace ? sale.face.toFixed(2) : null]) : '';
  if (key !== referenceKey) {
    const fields = [...quoteFields, ...yieldFields];
    show('ref-changed', !!key && fields.some(id => el(id).value));
    fields.forEach(id => { el(id).value = ''; });
    referenceKey = key;
  }
  setText('ref-context', known ? bond.symbol + ' · ' + (saleDate ? 'วันรับเงิน ' + dateText(saleDate) : 'ยังไม่ได้เลือกวันขาย') : 'เลือกรุ่นพันธบัตรด้านบน');
  setText('ref-channel', !known ? '' : wallet ? 'เช็กราคารับซื้อของรุ่นนี้ในวอลเล็ต สบม. ในแอปเป๋าตัง' :
    bond?.channel==='broker'?'ตรวจราคา Bid และวงเงินซื้อของรุ่นนี้ใน Streaming หรือสอบถามโบรกเกอร์':'ขอราคารับซื้อรุ่นนี้จากธนาคารที่ดูแลพันธบัตรของคุณ');
  show('ref-board', known && bond.channel==='bank');
  if (!usable || !sameFace) {
    estimate.textContent = sale?.redemption ? 'รายการนี้เป็นการถือจนครบกำหนด' : usable ?
      'เลือกสิทธิรับดอกเบี้ยตอนซื้อในแท็บคำนวณ หากต้องการเทียบกับประมาณการสำหรับเงินต้นจำนวนเดียวกัน' :
      'กรอกข้อมูลขายในแท็บคำนวณเพื่อดูราคาประเมินสำหรับรายการนี้';
  } else {
    const facts = document.createElement('dl');
    facts.append(item('เงินต้นที่ใช้เทียบ', money(sale.face)),
      item('วันที่รับเงิน', dateText(saleDate)));
    estimate.replaceChildren(facts);
  }
  renderMarket();
  compareQuotes();
}

function updateMode(){
  const estimating=!el('ref-panel').hidden;
  const redemption=el('redeem').checked || (bond?.maturity && el('sell').value===bond.maturity);
  show('yield-wrap',!estimating&&!redemption);
  setText('mode-help',redemption?'ถือจนครบกำหนด ไม่ต้องใส่ราคาขาย':estimating?'ดู Yield ที่ต้องขายให้ได้เพื่อคุ้มทุนหรือถึงเป้าหมาย':yieldOrigin==='simulated'?'ใช้ Yield จำลองจากการประเมิน ไม่ใช่ราคาเสนอจริง':'กรอก Yield ที่ธนาคารแจ้ง หรือค่าที่ต้องการจำลอง');
  setText('calculate',estimating?'ดู Yield เป้าหมาย':'คำนวณเงินรับสุทธิ');
}

function selectTab(active, redraw=true) {
  for (const [tab, panel] of [['calc-tab', 'calc-panel'], ['ref-tab', 'ref-panel']]) {
    el(tab).setAttribute('aria-selected', String(active === tab));
    el(tab).tabIndex = active === tab ? 0 : -1;
    show(panel, active === tab);
  }
  updateMode();
  show('advanced-result',active==='calc-tab'&&allResults.length>0);
  if(redraw && bond?.status==='verified') draw(false);
  if(active==='ref-tab' && marketSource==='loading') refreshMarketView();
  if(!redraw||bond?.status!=='verified') updateReference();
}

function updateTarget() {
  if (!allResults.length) return;
  const selected = allResults[resultIndex].result;
  const target = number('target');
  const result = selected.targetYield(target / 100);
  setText('target-result', selected.redemption ? 'กรณีถือครบกำหนด เงินต้นคืนตามมูลค่าที่ตราไว้' :
    result === null ? 'ไม่มี Yield ขายที่สอดคล้องในช่วง −20% ถึง 100%' :
    'ต้องขายที่ Yield ' + percent(result) + ' หรือต่ำกว่า เพื่อได้ผลตอบแทนสุทธิ ' + percent(target) + ' ต่อปี');
}

function display(index) {
  resultIndex = index;
  const { result, label } = allResults[index];
  setText('total', money(result.netReceived));
  setText('profit', money(result.profit));
  setText('annual', percent(result.annualReturn === null ? null : result.annualReturn * 100));
  const lastFlow = result.flows.at(-1);
  setText('result-caption', (label ? label + ' · ' : '') + 'ลงทุน '+(result.sale-result.flows[0].date)+' วัน · วันรับเงินสุดท้าย ' + dateText(lastFlow.date));
  setText('invested', money(result.investment));
  setText('exit-label', result.redemption ? 'เงินต้นไถ่ถอนสุทธิ' : 'เงินขายสุทธิ');
  setText('net-sale', money(result.net));
  setText('coupon-before', money(result.couponBefore));
  setText('coupon-after', money(result.couponAfter));
  setText('holding', percent(result.holdingReturn * 100));
  if (result.redemption) {
    el('coupon-before').previousElementSibling.textContent = 'ดอกเบี้ยรับถึงวันครบกำหนด';
    el('coupon-after').previousElementSibling.textContent = 'ดอกเบี้ยรับหลังครบกำหนด';
  } else {
    el('coupon-before').previousElementSibling.textContent = 'ดอกเบี้ยรับถึงวันขาย';
    el('coupon-after').previousElementSibling.textContent = 'ดอกเบี้ยรับหลังขาย';
  }
  const notes = [];
  if (allResults.length > 1) notes.push('เลือกดูแต่ละกรณีตามผู้มีสิทธิรับดอกเบี้ยที่ผู้ให้บริการยืนยัน');
  if (lastFlow.date > day(catalog.calendar.through)) {
    notes.push('วันหยุดธนาคารตรวจแล้วถึง ' + dateText(catalog.calendar.through) +
      ' หลังจากนั้นเลื่อนเฉพาะเสาร์–อาทิตย์ตามข้อมูลที่มี');
  }
  if (day(el('sell').value) > day(catalog.calendar.through) && !result.redemption) {
    notes.push('ตรวจวันโอนจริงกับผู้ให้บริการก่อนขาย');
  }
  setText('warnings', notes.join('\n'));
  show('warnings', notes.length > 0);
  for (const [i, button] of Array.from(el('scenarios').children).entries()) {
    button.setAttribute('aria-pressed', String(i === resultIndex));
  }
  const priceItems = [
    ['เงินต้นที่ใช้คำนวณ', money(result.face)],
    ['ราคาซื้อรวมดอกเบี้ย ต่อ 100', formatter.format(result.entry.dirty)],
    ['ราคาขายไม่รวมดอกเบี้ย ต่อ 100', result.redemption ? '—' : formatter.format(result.exit.clean)],
    ['ราคาขายรวมดอกเบี้ย ต่อ 100', result.redemption ? '—' : formatter.format(result.exit.dirty)],
    ['ดอกเบี้ยค้างรับตอนขาย', money(result.exit.accrued * result.face / 100)],
    ['กำไร/ขาดทุนจากราคารวมดอกเบี้ย ก่อนภาษี', money(result.gain)],
    ['ภาษีจากการขายหรือไถ่ถอนโดยประมาณ', money(result.gainTax + result.accruedTax)],
    ['ค่าธรรมเนียมวันขาย', money(result.fees)],
    ['DV01 (บาท ต่อ 0.01%)', result.dv01 === null ? '—' : formatter.format(result.dv01)],
    ['Modified Duration (ปี)', result.redemption ? '—' : formatter.format(result.exit.duration)],
    ['Yield ขายที่ทำให้คุ้มทุน', percent(result.breakeven)]
  ];
  el('price-items').replaceChildren(...priceItems.map(([name, value]) => item(name, value)));
  const types = { buy: 'ซื้อ', sell: 'ขาย', redeem: 'ไถ่ถอน', coupon: 'ดอกเบี้ย' };
  el('flow-items').replaceChildren(...result.flows.map(row => tableRow([dateText(row.date), types[row.type], formatter.format(row.amount)])));
  updateTarget();
  updateReference();
  setText('copy-status', '');
  show('copy-text', false);
}

function draw(focus) {
  if (bond?.status !== 'verified') return;
  setText('form-error', '');
  show('form-error', false);
  try {
    const input = val();
    if(!el('ref-panel').hidden && !input.redeem) input.yield=bond.coupons[0].rate;
    allResults = calculateScenarios(bond, catalog.holidays, input);
    const buttons = allResults.length > 1 ? allResults.map(({ label }, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => display(index);
      return button;
    }) : [];
    el('scenarios').replaceChildren(...buttons);
    show('scenarios', buttons.length > 0);
    display(0);
    show('results', true);
    show('advanced-result', el('ref-panel').hidden);
    show('empty-result', false);
    if (focus) el(el('ref-panel').hidden?'result-heading':'market-heading').focus();
  } catch (error) {
    clearOutput();
    setText('form-error', error.message);
    show('form-error', true);
  }
}

async function fetchJson(url, fresh) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 5000);
  try {
    const response = await fetch(url, { credentials: 'omit', cache: fresh ? 'no-store' : 'default', signal: control.signal });
    if (!response.ok) throw new Error('โหลดฐานข้อมูลไม่สำเร็จ');
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

const fetchCatalog = async (url, fresh) => {
  const raw = await fetchJson(url, fresh);
  return { raw, data: validateCatalog(raw) };
};

function storedCatalog() {
  try {
    const raw = JSON.parse(localStorage.getItem(CATALOG_KEY));
    return { raw, data: validateCatalog(raw) };
  } catch { return null; }
}

async function refreshCatalog(fresh = false) {
  const button = el('catalog-refresh');
  button.disabled = true;
  button.textContent = 'กำลังตรวจข้อมูล…';
  const [worker, legacy, snapshot, health] = await Promise.allSettled([
    fetchCatalog(UPDATE_ROOT + '/bonds.json', fresh),
    fetchCatalog(DATA_URL, fresh),
    fetchCatalog('/bonds.json', fresh),
    fetchJson(UPDATE_ROOT + '/status.json', fresh)
  ]);
  const available = [worker, legacy, snapshot].map((entry, index) =>
    entry.status === 'fulfilled' ? { ...entry.value, source: ['worker', 'live', 'snapshot'][index] } : null);
  const stored = storedCatalog();
  if (stored) available.push({ ...stored, source: 'saved' });
  const current = available.filter(Boolean).sort((a, b) => b.data.revision - a.data.revision)[0];
  button.disabled = false;
  button.textContent = 'โหลดข้อมูลล่าสุด';
  if (!current && !catalog) {
    setText('catalog-error', 'เปิดข้อมูลรุ่นไม่สำเร็จ ลองกดโหลดข้อมูลล่าสุดอีกครั้ง');
    show('catalog-error', true);
    return;
  }
  show('catalog-error', false);
  if (current && (!catalog || current.data.revision >= catalog.revision)) {
    catalog = current.data;
    try { localStorage.setItem(CATALOG_KEY, JSON.stringify(current.raw)); } catch { /* storage is optional */ }
    catalog.series.sort((a, b) => String(b.issue || '').localeCompare(String(a.issue || '')));
    el('series-button').disabled = false;
    const same = catalog.series.find(row => row.symbol === bond?.symbol);
    assignBond(same ?? catalog.series.find(row => row.symbol === 'RBP36DA' && row.status === 'verified') ??
      catalog.series.find(row => row.status === 'verified') ?? catalog.series[0], !!same);
    if (!el('series-menu').hidden) listSeries(el('series-search').value);
  }
  const healthData = health.status === 'fulfilled' && health.value?.schema === 1 ? health.value : null;
  const stamp = Date.parse(healthData?.lastSuccessfulCheck);
  const workerFresh = current?.source === 'worker' && hasFreshScheduledCheck(healthData, catalog.revision);
  const last = Number.isFinite(stamp) ? checkText.format(stamp) + ' น.' : dateText(catalog.updated);
  setText('catalog-status', catalog.series.filter(row => row.status === 'verified').length +
    ' รุ่น · ตรวจล่าสุด ' + last);
  const offline = !current || current.source === 'saved' || current.source === 'snapshot';
  show('catalog-warning', offline || !workerFresh);
  setText('catalog-warning', offline ? 'กำลังใช้ข้อมูลสำรองล่าสุดที่ตรวจแล้ว ข้อมูลอาจไม่เป็นปัจจุบัน' :
    'ยังยืนยันการตรวจอัตโนมัติล่าสุดไม่ได้ กำลังใช้ข้อมูลรุ่นที่ตรวจแล้ว');
  document.documentElement.dataset.catalogSource = current?.source ?? 'saved';
}

el('catalog-refresh').onclick = () => { refreshCatalog(true); refreshMarketView(true); };
el('market-reload').onclick=()=>refreshMarketView(true);
el('decision-target').oninput=()=>renderDecision();
el('market-method').onchange=()=>{renderMarket();compareQuotes();};
el('market-mark-historical').onclick=()=>{el('market-method').value='historical';renderMarket();compareQuotes();};
el('market-mark-manual').onclick=()=>{el('market-method').value='manual';renderMarket();compareQuotes();el('market-manual').focus();};
for(const id of ['dealer-markup','market-liquidity','market-manual','market-low-years','market-low-yield','market-high-years','market-high-yield','market-date']) el(id).oninput=()=>{renderMarket();compareQuotes();};
for(const button of document.querySelectorAll('[data-markup]')) button.onclick=()=>{el('dealer-markup').value=button.dataset.markup;renderMarket();compareQuotes();};
el('market-use').onclick=()=>{if(simulatedYield===null)return;el('yield').value=String(simulatedYield);yieldOrigin='simulated';calculated=true;selectTab('calc-tab');el('advanced').open=true;el('result-heading').focus();};

for (const id of ['calc-tab', 'ref-tab']) {
  el(id).onclick = () => selectTab(id);
  el(id).onkeydown = event => {
    const alternate = id === 'calc-tab' ? 'ref-tab' : 'calc-tab';
    const target = { ArrowLeft: alternate, ArrowRight: alternate, Home: 'calc-tab', End: 'ref-tab' }[event.key];
    if (!target) return;
    event.preventDefault();
    selectTab(target);
    el(target).focus();
  };
}
el('ref-mode').onchange = compareQuotes;
for (const id of [...quoteFields, ...yieldFields]) el(id).oninput = () => {
  show('ref-changed', false);
  compareQuotes();
};

el('series-button').onclick = () => {
  if (!el('series-menu').hidden) { closeSeries(); return; }
  show('series-menu', true);
  el('series-button').setAttribute('aria-expanded', 'true');
  el('series-search').value = '';
  listSeries();
  el('series-search').focus();
};
el('series-search').oninput = event => listSeries(event.target.value);
el('series-menu').addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  closeSeries();
  el('series-button').focus();
});
document.addEventListener('click', event => {
  if (!event.target.closest('.series-picker')) closeSeries();
});
el('calculator').addEventListener('submit', event => {
  event.preventDefault(); calculated = true; draw(true);
});
for (const id of ['buy', 'sell', 'secondary', 'redeem']) el(id).addEventListener('change', () => {
  invalidateRights();
  if (bond?.status !== 'verified') return;
  if (id === 'redeem') {
    if (el('redeem').checked) {
      beforeRedeem = el('sell').value;
      el('sell').value = bond.maturity;
    } else {
      el('sell').value = beforeRedeem || iso(following(day(bond.firstSale), catalog.holidays));
    }
  }
  if (id === 'secondary') {
    if (el('secondary').checked && day(el('buy').value) < day(bond.firstSale)) {
      const start = following(day(bond.firstSale), catalog.holidays);
      el('buy').value = iso(start);
      if (!el('redeem').checked && day(el('sell').value) <= start) {
        el('sell').value = iso(following(start + 30, catalog.holidays));
      }
    } else if (!el('secondary').checked) {
      el('buy').value = bond.issue;
    }
  }
});
for (const id of ['calculator', 'advanced']) el(id).addEventListener('change', updateForm);
el('target').addEventListener('input', updateTarget);
el('yield').addEventListener('input',()=>{yieldOrigin='';updateMode();});
el('copy').onclick = async () => {
  const result = allResults[resultIndex];
  if (!result) return;
  const { label, result: report } = result;
  const text = [
    bond.symbol + ' · ' + bond.name + (label ? ' · ' + label : ''),
    'เงินลงทุน ' + money(report.investment),
    (report.redemption ? 'เงินต้นไถ่ถอนสุทธิ ' : 'เงินขายสุทธิ ') + money(report.net),
    'ดอกเบี้ยรับถึงวันขาย ' + money(report.couponBefore),
    'ดอกเบี้ยรับหลังขาย ' + money(report.couponAfter),
    'เงินรับรวมสุทธิ ' + money(report.netReceived),
    'กำไรสุทธิ ' + money(report.profit),
    'ผลตอบแทนสุทธิช่วงถือ ' + percent(report.holdingReturn * 100),
    'ผลตอบแทนต่อปีหลังภาษี ' + percent(report.annualReturn === null ? null : report.annualReturn * 100),
    'ประมาณการจาก Thai Government Bond Calculator'
  ].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    setText('copy-status', 'คัดลอกแล้ว');
  } catch {
    const box = el('copy-text');
    box.value = text;
    show('copy-text', true);
    box.focus();
    box.select();
    setText('copy-status', 'แตะค้างเพื่อคัดลอกข้อความ');
  }
};

refreshCatalog();
refreshMarketView();

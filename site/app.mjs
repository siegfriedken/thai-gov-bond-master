import { addMonths, calculateScenarios, cutoffState, day, following, iso, schedule } from './engine.mjs';
import { PORTFOLIO_KEY, decodePortfolio, encodePortfolio, normalizeHolding, projectHolding, summarizePortfolio } from './portfolio.mjs';
import { hasFreshScheduledCheck, validateCatalog } from './catalog.mjs';
import { bangkokToday, validateMarket, marketReference, historicalMoves, exitYield, valueExit } from './market.mjs';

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
    el('portfolio-save').disabled = true;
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
  el('portfolio-save').disabled = false;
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
  detail.append(summary,facts); card.append(title,total,profit,detail);
  return card;
}

function renderMarket() {
  if(el('ref-panel').hidden) return;
  const input=val(), today=bangkokToday(), saleDay=day(input.sell);
  const known=bond?.status==='verified';
  for(const id of ['market-valuation','market-scenarios','market-markup-detail','market-error','market-warning','market-use','markup-impact','market-rights']) show(id,false);
  el('market-tech').replaceChildren();
  simulatedYield=null; referenceNet=null; benchmarkYield=null;
  el('market-facts').replaceChildren();
  setText('market-checked','');
  show('market-model',known && !input.redeem && input.sell!==bond.maturity);
  if(!known || input.redeem || input.sell===bond?.maturity) {
    setText('market-status',known?'ถือจนครบกำหนด ไม่ต้องประเมินราคารับซื้อ':'เลือกรุ่นและระบุข้อมูลการลงทุนก่อน');return;
  }
  const key=JSON.stringify([bond.symbol,input.sell]);
  if(marketKey && marketKey!==key) el('market-manual').value='';
  marketKey=key;
  const residual=(day(bond.maturity)-saleDay)/365.25;
  if(!Number.isFinite(residual)||residual<=0){setText('market-status','กรุณาระบุวันขายก่อนครบกำหนดในแท็บคำนวณ');return;}
  const ref=marketReference(marketData,residual,today);
  const manualText=el('market-manual').value.trim();
  const manual=manualText?number('market-manual'):null;
  const sourceYield=manual??ref?.yieldPct;
  const warn=[];
  if(marketSource==='loading') setText('market-status','กำลังโหลดข้อมูลผลประมูล…');
  else if(ref) {
    setText('market-status','อ้างอิงผลประมูลพันธบัตรอายุใกล้เคียงจาก ธปท. · ไม่ใช่ราคาขายจริง');
    el('market-facts').append(item('อายุคงเหลือของรุ่น ณ วันขาย',formatter.format(residual)+' ปี'),
      item('พันธบัตรอ้างอิง',ref.symbol+' · '+formatter.format(ref.remaining)+' ปี'),
      item('Yield เฉลี่ยที่ประมูลได้',precisePercent(ref.yieldPct)),
      item('วันที่ประมูล',dateText(ref.auction)+' · '+ref.ageDays+' วันก่อน'));
    if(ref.ageDays>7) warn.push('ข้อมูลอ้างอิง '+ref.ageDays+' วันก่อน ไม่ใช่ราคาเสนอปัจจุบัน');
  } else {
    setText('market-status','ยังไม่พบผลประมูลที่อายุใกล้เคียงและไม่เกิน 45 วัน');
    warn.push('ยังประเมินอัตโนมัติไม่ได้ เปิดข้อมูลอ้างอิงและกรอก Yield เองได้');
  }
  if(marketData?.status==='unavailable'||['snapshot','saved'].includes(marketSource)||
    (marketData && Date.now()-Date.parse(marketData.lastSuccessfulCheck)>3*86400000)) warn.push('ใช้ข้อมูลตรวจสอบครั้งล่าสุด อาจไม่เป็นปัจจุบัน');
  if(marketData) setText('market-checked','ตรวจข้อมูล ธปท. ล่าสุด '+checkText.format(Date.parse(marketData.lastSuccessfulCheck))+' น.');
  if(day(today)<day(bond.firstSale)) warn.push('ยังขายไม่ได้ · วันแรกตามเงื่อนไข '+dateText(bond.firstSale)+' (ต้องเป็นวันทำการ)');
  if(saleDay<day(today)) warn.push('วันที่ขายเป็นวันในอดีต · Benchmark ปัจจุบันใช้จำลองย้อนหลังเท่านั้น');
  if(manualText) warn.push('ขณะนี้ใช้ Yield อ้างอิงที่คุณกรอกเอง');
  if(manualText) setText('market-status','คำนวณจาก Yield ที่คุณกรอกเอง · ไม่ใช่ราคาขายจริง');
  setText('market-warning',warn.join('\n'));
  show('market-warning',warn.length>0);
  const dealerBp=number('dealer-markup'), liquidityBp=number('market-liquidity');
  const validMarkup=Number.isFinite(dealerBp)&&dealerBp>=0&&dealerBp<=500;
  el('dealer-markup').setAttribute('aria-invalid', String(!validMarkup));
  setText('markup-value',validMarkup?'= '+precisePercent(dealerBp/100):'0–500 bp');
  for(const button of document.querySelectorAll('[data-markup]')) button.setAttribute('aria-pressed',String(validMarkup&&Number(button.dataset.markup)===dealerBp));
  if(!validMarkup){setText('market-error','กรอกส่วนต่าง 0–500 bp เช่น 50 หรือ 37.5');show('market-error',true);return;}
  if(sourceYield===undefined||sourceYield===null) return;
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
    const annual=base.rows.map(row=>row.annualReturn === null ? null : row.annualReturn*100);
    el('market-breakdown').replaceChildren(item('เงินลงทุน',cashRange(base.rows.map(row=>row.investment))),
      item('ดอกเบี้ยรับถึงวันขาย',cashRange(before)),item('ดอกเบี้ยที่จะรับหลังขาย',cashRange(after)),
      item('ผลตอบแทนช่วงถือ',formattedRange(base.rows.map(row=>row.holdingReturn*100),percent)),
      item('ผลตอบแทนต่อปีหลังภาษี',annual.every(v=>v!==null&&Number.isFinite(v))?formattedRange(annual,percent):'—'));
    el('market-tech').replaceChildren(item('Yield อ้างอิง',precisePercent(sourceYield)),
      item('ส่วนต่างสภาพคล่องสมมติ',bpText(liquidityBp)),item('Dealer mark-up สมมติ',bpText(dealerBp)),
      item('Yield รับซื้อจำลอง',precisePercent(base.yieldPct)),
      item('เงินขายสุทธิที่ลดลงจาก Dealer mark-up',cashRange(costs)),
      item('Yield ขายคุ้มทุน',formattedRange(base.breakeven,precisePercent)));
    setText('markup-impact','ส่วนต่างที่เลือกทำให้เงินขายลดลงประมาณ '+cashRange(costs)+' เทียบกับไม่เผื่อส่วนต่างผู้รับซื้อ');
    show('markup-impact',true);
    setText('market-rights','แสดงเป็นช่วง เพราะยังไม่ทราบว่าใครมีสิทธิรับดอกเบี้ยบางงวด');
    show('market-rights',base.rows.length>1);
    show('market-valuation',true);show('market-use',true);
    const historical=!manualText&&ref ? historicalMoves(marketData,residual,today,input.sell):null;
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
  setText('mode-help',redemption?'ถือจนครบกำหนด ไม่ต้องใส่ราคาขาย':estimating?'ประเมินเงินขายอัตโนมัติ ไม่ต้องรู้ Yield':yieldOrigin==='simulated'?'ใช้ Yield จำลองจากการประเมิน ไม่ใช่ราคาเสนอจริง':'กรอก Yield ที่ธนาคารแจ้ง หรือค่าที่ต้องการจำลอง');
  setText('calculate',estimating?'ดูเงินที่จะได้รับ':'คำนวณเงินรับสุทธิ');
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
  setText('result-caption', (label ? label + ' · ' : '') + 'วันรับเงินสุดท้าย ' + dateText(lastFlow.date));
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
  renderPortfolio();
}

el('catalog-refresh').onclick = () => { refreshCatalog(true); refreshMarketView(true); };
el('market-reload').onclick=()=>refreshMarketView(true);
for(const id of ['dealer-markup','market-liquidity','market-manual']) el(id).oninput=()=>{renderMarket();compareQuotes();};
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
  event.preventDefault(); if(portfolioEntry) { saveHolding(); return; } calculated = true; draw(true);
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


// V4.3 personal portfolio — all holdings remain in this browser.
let portfolioEntry = false, editingHolding = null, previousCalc = null, showAllCoupons = false;
const portfolioRange = values => values[0] === values[1] ? money(values[0]) : money(values[0]) + ' – ' + money(values[1]);
const portfolioRead = () => decodePortfolio(localStorage.getItem(PORTFOLIO_KEY));
function portfolioStore(rows) {
  const raw = encodePortfolio(rows);
  localStorage.setItem(PORTFOLIO_KEY, raw);
  if (localStorage.getItem(PORTFOLIO_KEY) !== raw) throw new Error('เบราว์เซอร์ไม่สามารถเก็บข้อมูลพอร์ตได้');
}
function portfolioMessage(id, message) {
  setText(id,message);
  show(id,!!message);
}
function portfolioButton(label, action, danger=false) {
  const button=document.createElement('button');
  button.type='button'; button.className='secondary' + (danger?' remove-holding':'');
  button.textContent=label; button.onclick=action; return button;
}
function portfolioCard({holding:h,result:r,error}) {
  const card=document.createElement('article'); card.className='panel holding-card';
  const title=document.createElement('h3'); title.textContent=h.symbol;
  const name=document.createElement('p'); name.className='holding-name'; name.textContent=r?.bond.name ?? 'ข้อมูลรุ่นยังคำนวณไม่ได้';
  const cost=document.createElement('strong'); cost.className='holding-cost'; cost.textContent=money(h.investment);
  const date=document.createElement('small'); date.textContent='ซื้อ ' + dateText(h.buy) + (r?' · '+(r.matured?'ครบกำหนดแล้ว':'ครบกำหนด '+dateText(r.maturityDate)):'');
  card.append(title,name,cost,date);
  if (r) {
    const dl=document.createElement('dl');
    dl.append(item('เงินต้นที่ถือ (โดยประมาณ)',portfolioRange(r.face)),
      item('ดอกเบี้ยงวดถัดไป',r.calendar.length ? dateText(r.calendar[0].date)+' · '+portfolioRange(r.calendar[0].amount):'ไม่มีงวดถัดไป'),
      item('ดอกเบี้ยที่เหลือ (สุทธิ)',portfolioRange(r.future)),
      item('กำไรสุทธิหากถือจนครบกำหนด',portfolioRange(r.netProfit)),
      item('ผลตอบแทนต่อปีหลังภาษี หากถือจนครบกำหนด',r.netXirr?.every(Number.isFinite)?formattedRange(r.netXirr.map(v=>v*100),percent):'—'));
    card.append(dl);
  } else {
    const p=document.createElement('p'); p.className='error'; p.textContent=error; card.append(p);
  }
  const actions=document.createElement('div'); actions.className='holding-actions';
  const estimate=portfolioButton('ประเมินราคาขาย',()=>useHolding(h,false));
  estimate.disabled=!r || r.matured;
  const edit=portfolioButton('แก้ไข',()=>useHolding(h,true)); edit.disabled=!catalog?.series.some(b=>b.symbol===h.symbol&&b.status==='verified');
  const remove=portfolioButton('ลบ',()=>{
    if(!window.confirm('ลบรายการ '+h.symbol+' จากพอร์ตนี้?')) return;
    try {
      const rows=portfolioRead();
      if(!rows.some(row=>row.id===h.id&&JSON.stringify(row)===JSON.stringify(h))) throw new Error('รายการเปลี่ยนจากอีกหน้าต่าง กรุณาลองใหม่');
      portfolioStore(rows.filter(row=>row.id!==h.id));
      renderPortfolio(); portfolioMessage('portfolio-notice','ลบรายการแล้ว');
    } catch(e) { portfolioMessage('portfolio-error',e.message); }
  },true);
  actions.append(estimate,edit,remove); card.append(actions); return card;
}
function renderPortfolio() {
  if (el('portfolio-view').hidden) return;
  try {
    const rows = portfolioRead();
    const summary = summarizePortfolio(rows,catalog,bangkokToday());
    portfolioMessage('portfolio-error',summary.incomplete ? 'คำนวณไม่ได้ '+summary.incomplete+' รายการ ยอดประมาณการรวมถูกซ่อนไว้เพื่อไม่ให้เข้าใจผิด' : '');
    el('portfolio-add').disabled=!catalog;
    el('portfolio-export').disabled=false;
    show('portfolio-summary',rows.length>0); show('portfolio-empty',rows.length===0);
    setText('portfolio-count',rows.length+' รายการ (รวมรายการที่ครบกำหนดแล้วถ้ายังไม่ลบ)');
    setText('portfolio-cost',money(summary.cost));
    for(const [id,value] of [['portfolio-past',summary.past],['portfolio-future',summary.future],['portfolio-profit',summary.total]]) {
      setText(id,summary.incomplete?'—':portfolioRange(value));
    }
    el('portfolio-list').replaceChildren(...summary.rows.map(portfolioCard));
    show('portfolio-calendar',summary.calendar.length>0&&!summary.incomplete);
    el('portfolio-calendar-rows').replaceChildren(...summary.calendar.slice(0,showAllCoupons?undefined:8).map(row=>tableRow([dateText(row.date),portfolioRange(row.amount)])));
    show('portfolio-more',summary.calendar.length>8);
    setText('portfolio-more',showAllCoupons?'แสดงเฉพาะ 8 งวดถัดไป':'ดูทุกงวด');
  } catch(e) {
    portfolioMessage('portfolio-error','อ่านพอร์ตในเบราว์เซอร์นี้ไม่ได้ · '+e.message+' · ยังไม่ได้เขียนทับข้อมูลเดิม');
    el('portfolio-add').disabled=true; el('portfolio-export').disabled=true;
    show('portfolio-summary',false); show('portfolio-empty',false); show('portfolio-calendar',false); el('portfolio-list').replaceChildren();
  }
}
function selectMainView(view) {
  show('calculator-view',view==='calc'); show('portfolio-view',view==='portfolio');
  el('view-calculator').setAttribute('aria-pressed',String(view==='calc'));
  el('view-portfolio').setAttribute('aria-pressed',String(view==='portfolio'));
  if(view==='portfolio') { renderPortfolio(); el('portfolio-heading').focus(); }
}
function resetEntry() {
  portfolioEntry=false; editingHolding=null;
  delete el('calculator-view').dataset.portfolioEntry;
  setText('form-heading','ข้อมูลพันธบัตรของคุณ'); setText('portfolio-save','+ บันทึกเข้าพอร์ต');
  show('portfolio-entry-note',false); show('portfolio-cancel',false);
  portfolioMessage('portfolio-save-message','');
  if(previousCalc) {
    const { series,input,ref }=previousCalc;
    previousCalc=null;
    if(series?.status==='verified') {
      setPurchaseForm(series,input,input.redeem,input.sell,input.yield);
      el('fees').value=input.fees; selectTab(ref,false); updateForm();
    } else if(series) assignBond(series);
  }
}
function setPurchaseForm(series,input,redeem=false,sell='',saleYield=null) {
  calculated=false;
  el('secondary').checked=input.mode==='secondary'; el('redeem').checked=redeem;
  el('investment').value=String(input.investment);
  invalidateRights(); assignBond(series);
  el('buy').value=input.buy; el('buy-cash').value=input.cashBuy||'';
  el('sell').value=redeem?series.maturity:sell||iso(Math.min(day(series.maturity),
    following(Math.max(day(bangkokToday()),day(series.firstSale),day(input.buy)+1),catalog.holidays)));
  if(saleYield!==null&&Number.isFinite(saleYield)) el('yield').value=saleYield;
  el('entry-mode').value=input.entryMode||'yield'; el('entry-quote').value=input.entryQuote??'';
  for (const radio of document.querySelectorAll('input[name=buyRight]')) radio.checked=radio.value===(input.buyRight||'');
  for (const radio of document.querySelectorAll('input[name=sellRight]')) radio.checked=radio.value===(input.sellRight||'');
  el('principal-checked').checked=!!input.principalConfirmed;
  for (const [id,value] of [['coupon-tax',input.tax.coupon],['gain-tax',input.tax.gain],['accrued-tax',input.tax.accrued],['tax-method',input.tax.method]]) el(id).value=value;
  el('fees').value=0; clearOutput(); updateForm();
}
function beginEntry(h=null) {
  if (!catalog) return;
  previousCalc={series:bond,input:val(),ref:el('ref-panel').hidden?'calc-tab':'ref-tab'};
  portfolioEntry=true; editingHolding=h;
  el('calculator-view').dataset.portfolioEntry='';
  setText('form-heading',h?'แก้ไขพันธบัตรที่ถืออยู่':'เพิ่มพันธบัตรที่ถืออยู่');
  setText('portfolio-save',h?'บันทึกการแก้ไข':'บันทึกเข้าพอร์ต');
  show('portfolio-entry-note',true); show('portfolio-cancel',true);
  portfolioMessage('portfolio-save-message','');
  if(h) {
    const series=catalog.series.find(b=>b.symbol===h.symbol&&b.status==='verified');
    setPurchaseForm(series,h,true);
  } else {
    const series=catalog.series.find(b=>b.status==='verified'&&b.issue<=bangkokToday()&&b.maturity>=bangkokToday()) || catalog.series.find(b=>b.status==='verified');
    setPurchaseForm(series,{investment:100000,buy:series.issue,mode:'primary',tax:{coupon:15,gain:15,accrued:0,method:'dirty'}},true);
  }
  selectMainView('calc'); selectTab('calc-tab',false); el('series-button').focus();
}
function useHolding(h,edit) {
  if(edit) return beginEntry(h);
  const series=catalog?.series.find(b=>b.symbol===h.symbol&&b.status==='verified');
  if(!series) return;
  setPurchaseForm(series,{...h,principalConfirmed:false}); selectMainView('calc'); selectTab('ref-tab',true);
  el('form-heading').scrollIntoView({block:'start'});
}
function saveHolding() {
  try {
    if(!bond||bond.status!=='verified') throw new Error('เลือกรุ่นที่ยืนยันข้อมูลแล้ว');
    const input=val();
    const h=normalizeHolding({...input,symbol:bond.symbol,id:editingHolding?.id??(crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(18)),v=>v.toString(16).padStart(2,'0')).join(''))});
    projectHolding(h,catalog,bangkokToday());
    const rows=portfolioRead();
    if(editingHolding&&!rows.some(row=>JSON.stringify(row)===JSON.stringify(editingHolding))) throw new Error('รายการเดิมถูกเปลี่ยนหรือลบจากอีกหน้าต่าง กรุณาเปิดใหม่');
    portfolioStore(editingHolding?rows.map(row=>row.id===h.id?h:row):[...rows,h]);
    if(portfolioEntry) resetEntry();
    selectMainView('portfolio'); portfolioMessage('portfolio-notice','บันทึกในเบราว์เซอร์นี้แล้ว');
  } catch(error) { portfolioMessage('portfolio-save-message','ยังไม่ได้บันทึก · '+error.message); }
}
el('view-calculator').onclick=()=>{ if(portfolioEntry) resetEntry(); selectMainView('calc'); };
el('view-portfolio').onclick=()=>{ if(portfolioEntry) resetEntry(); portfolioMessage('portfolio-notice',''); selectMainView('portfolio'); };
el('portfolio-add').onclick=()=>beginEntry();
el('portfolio-cancel').onclick=()=>{resetEntry(); selectMainView('portfolio');};
el('portfolio-save').onclick=saveHolding;
el('portfolio-more').onclick=()=>{showAllCoupons=!showAllCoupons; renderPortfolio();};
el('portfolio-export').onclick=()=>{
  try { el('portfolio-backup-text').value=encodePortfolio(portfolioRead()); el('portfolio-backup-text').focus(); el('portfolio-backup-text').select(); portfolioMessage('portfolio-notice','คัดลอกข้อความเพื่อเก็บข้อมูลสำรอง'); }
  catch(e) { portfolioMessage('portfolio-error',e.message); }
};
el('portfolio-import').onclick=()=>{
  try {
    const text=el('portfolio-backup-text').value.trim();
    const rows=decodePortfolio(text);
    if(!window.confirm('แทนที่พอร์ตในเบราว์เซอร์นี้ด้วยข้อมูลสำรอง '+rows.length+' รายการ?'))return;
    portfolioStore(rows); el('portfolio-backup-text').value=''; renderPortfolio(); portfolioMessage('portfolio-notice','นำเข้าข้อมูลสำเร็จ');
  } catch(e) { portfolioMessage('portfolio-error','ยังไม่ได้นำเข้า · '+e.message); }
};
window.addEventListener('storage',event=>{if(event.key===PORTFOLIO_KEY||event.key===null)renderPortfolio();});

refreshCatalog();
refreshMarketView();

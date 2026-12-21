// BOT primary auction proxy. Never label it a retail bid or a forward curve.
import { day, iso, calculateScenarios, xirr } from './engine.mjs';
export const BOT_AUCTION = 'https://www.bot.or.th/en/our-services/bond-and-debt-securities-services/DebtSecurities-Auction-Schedule-and-Result.html';
const SOURCE_PREFIX = 'https://www.bot.or.th/content/dam/bot/debt-securities/bond-managment-team/e-bidding/AuctionResult';
export const bangkokToday = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Bangkok'}).format(now);
const exactDate = s => typeof s === 'string' && Number.isFinite(day(s)) && iso(day(s)) === s;
const validRate = n => Number.isFinite(n) && n >= -10 && n <= 30;
const tenor = row => (day(row.maturity) - day(row.settlement)) / 365.25;
const month = d => Number(d.slice(0,4))*12 + Number(d.slice(5,7))-1;
const tolerance = t => Math.max(.5, Math.min(2, t * .15));

export function validateMarket(raw) {
  if (raw?.schema !== 1 || raw.kind !== 'bot-primary-auction' ||
      !['ok','unavailable'].includes(raw.status) || !Number.isFinite(Date.parse(raw.checkedAt)) ||
      !Number.isFinite(Date.parse(raw.lastSuccessfulCheck)) || Date.parse(raw.lastSuccessfulCheck)>Date.parse(raw.checkedAt) ||
      !Array.isArray(raw.sources) || !raw.sources.length || raw.sources.length>3 ||
      !Array.isArray(raw.observations) || !raw.observations.length || raw.observations.length>500 ||
      !raw.sources.every(s => Number.isInteger(s.year) && s.year>=2000 && s.year<=2100 &&
        s.url === SOURCE_PREFIX+s.year+'.xlsx' && /^[a-f0-9]{64}$/.test(s.sha256))) throw Error('ข้อมูลตลาดไม่ผ่านการตรวจ');
  const years = new Set(raw.sources.map(s=>s.year)), keys = new Set();
  if (years.size !== raw.sources.length) throw Error('แหล่งข้อมูลตลาดซ้ำ');
  for (const row of raw.observations) {
    if (!row || !/^LB[A-Z0-9]{3,10}$/.test(row.symbol) ||
        ![row.auction,row.settlement,row.maturity].every(exactDate) ||
        !(row.auction<=row.settlement && row.settlement<row.maturity) ||
        row.auction>bangkokToday(new Date(raw.lastSuccessfulCheck)) || !years.has(Number(row.auction.slice(0,4))) ||
        !validRate(row.yieldPct)) throw Error('ข้อมูลประมูลไม่ผ่านการตรวจ');
    const key = row.auction+'|'+row.symbol;
    if (keys.has(key)) throw Error('ข้อมูลประมูลซ้ำ');
    keys.add(key);
  }
  return raw;
}

// Select a nearby fixed-rate government auction, not a live secondary-market curve.
// Only choose points within 45 days and a bounded tenor gap. No extrapolation.
export function marketReference(data, residualYears, asOf = bangkokToday()) {
  if (!data || !Number.isFinite(residualYears) || residualYears<=0 || !exactDate(asOf)) return null;
  const eligible = data.observations.filter(row => row.auction<=asOf &&
    day(asOf)-day(row.auction)<=45 &&
    Math.abs(tenor(row)-residualYears)<=tolerance(residualYears));
  const latest = new Map();
  for (const row of eligible) if (!latest.has(row.symbol) || latest.get(row.symbol).auction<row.auction) latest.set(row.symbol,row);
  const nearest = [...latest.values()].sort((a,b)=>Math.abs(tenor(a)-residualYears)-Math.abs(tenor(b)-residualYears) ||
    b.auction.localeCompare(a.auction))[0];
  return nearest ? {...nearest, remaining:tenor(nearest), ageDays:day(asOf)-day(nearest.auction)} : null;
}

// A successful source check is not a new price. Old auction data must be explicitly selected.
export const MAX_AUTO_AUCTION_AGE = 7;
export function auctionYield(reference, allowHistorical = false) {
  return reference && Number.isFinite(reference.ageDays) && reference.ageDays >= 0 &&
    reference.ageDays <= (allowHistorical ? 45 : MAX_AUTO_AUCTION_AGE) &&
    validRate(reference.yieldPct) ? reference.yieldPct : null;
}

// Inputs are user-supplied, same-date indicative market yields, not an official feed.
export function interpolateYield(target, lowYears, lowYield, highYears, highYield) {
  if (![target,lowYears,highYears].every(Number.isFinite) ||
      lowYears <= 0 || highYears > 100 || lowYears >= highYears ||
      target < lowYears || target > highYears || !validRate(lowYield) || !validRate(highYield))
    throw Error('กรอก Yield สองช่วงอายุที่คร่อมอายุคงเหลือ ณ วันขาย (ไม่ประมาณนอกช่วง)');
  return lowYield + (highYield-lowYield)*(target-lowYears)/(highYears-lowYears);
}

export function marketInputDate(value, today) {
  if (!value) return null;
  if (!exactDate(value) || !exactDate(today) || value > today)
    throw Error('วันที่ของ Yield ต้องเป็นวันที่จริงและไม่เกินวันนี้');
  return {date:value, ageDays:day(today)-day(value)};
}

const quantile = (sorted, q) => {
  const index = q*(sorted.length-1), low=Math.floor(index), weight=index-low;
  return sorted[low]*(1-weight)+sorted[Math.min(low+1,sorted.length-1)]*weight;
};

// A rough monthly comparable-tenor historical sensitivity, not a probability forecast.
// Use only complete months and exact month offsets; no invented gaps or volatility.
export function historicalMoves(data,residualYears,asOf,saleDate) {
  const horizonDays=day(saleDate)-day(asOf);
  const months=Math.round(horizonDays/30.4375);
  if (!data || months<1 || months>12 || residualYears<=0) return null;
  const perMonth=new Map();
  for(const row of data.observations) {
    const key=month(row.auction), gap=Math.abs(tenor(row)-residualYears);
    if (row.auction>=asOf || key>=month(asOf) || gap>tolerance(residualYears)) continue;
    const old=perMonth.get(key);
    if (!old || gap<Math.abs(tenor(old)-residualYears) || (gap===Math.abs(tenor(old)-residualYears)&&row.auction>old.auction)) perMonth.set(key,row);
  }
  const shifts=[];
  for(const [key,row] of perMonth) {
    const later=perMonth.get(key+months);
    if(later) shifts.push((later.yieldPct-row.yieldPct)*100);
  }
  if(shifts.length<6) return null;
  shifts.sort((a,b)=>a-b);
  return {months,count:shifts.length,lowBp:quantile(shifts,.1),medianBp:quantile(shifts,.5),highBp:quantile(shifts,.9)};
}

export function exitYield({referenceYield, marketShiftBp=0, liquidityBp=0, dealerBp=0, allInBid=null}) {
  if(!validRate(referenceYield) || !Number.isFinite(marketShiftBp) || Math.abs(marketShiftBp)>1000 ||
      ![liquidityBp,dealerBp].every(n=>Number.isFinite(n)&&n>=0&&n<=500)) throw Error('ตรวจสอบผลตอบแทนและส่วนต่างราคา');
  // A quoted bid includes all spread/markup. Do not add the two inputs again.
  if(allInBid!==null && (!validRate(allInBid) || liquidityBp!==0 || dealerBp!==0)) throw Error('ราคารับซื้อรวมส่วนต่างแล้ว ไม่สามารถบวกส่วนต่างซ้ำ');
  const y=(allInBid??(referenceYield+(liquidityBp+dealerBp)/100))+marketShiftBp/100;
  if(y< -20||y>100) throw Error('Yield นอกช่วงคำนวณ');
  return y;
}

const finiteRange=values=>values.length&&values.every(Number.isFinite)?[Math.min(...values),Math.max(...values)]:null;

export function valueExit(bond,holidays,input,yieldPct) {
  const rows=calculateScenarios(bond,holidays,{...input,yield:yieldPct}).map(x=>x.result);
  const range = getter=>finiteRange(rows.map(getter));
  return {yieldPct,net:range(x=>x.net),total:range(x=>x.netReceived),profit:range(x=>x.profit),
    holding:range(x=>x.holdingReturn),annual:range(x=>x.annualReturn),
    breakeven:range(x=>x.breakeven)??[],dv01:range(x=>x.dv01),rows};
}

/** Required all-in exit yields, independent of any auction or market feed.
 * A zero yield is used solely to initialise the engine's cash-flow functions.
 * Never treat it as a market reference or include dealer spreads twice.
 */
export function decisionYields(bond,holidays,input,targetAnnualPct=3) {
  if(!Number.isFinite(targetAnnualPct)||targetAnnualPct<=-100||targetAnnualPct>100)
    throw Error('กรอกผลตอบแทนต่อปีมากกว่า −100% และไม่เกิน 100%');
  const cases=calculateScenarios(bond,holidays,{...input,yield:0});
  if(cases.some(x=>x.result.redemption)) throw Error('ถือจนครบกำหนด ไม่ต้องกำหนด Yield ขาย');
  const range=finiteRange;
  const breakeven=range(cases.map(x=>x.result.breakeven));
  const target=range(cases.map(x=>x.result.targetYield(targetAnnualPct/100)));
  // The lowest root is the conservative ceiling across the possible XI outcomes.
  // Round down to the precision shown to the user, never above the ceiling.
  const anchor=breakeven?Math.floor(breakeven[0]*10000)/10000:null;
  // Reprice only the sale cash flow. Coupon amounts, dates, taxes and XI
  // entitlements stay exactly as in the verified calculation engine.
  const simulate=yieldPct=>{
    if(yieldPct< -20||yieldPct>100)return null;
    const outcomes=cases.map(({result:r})=>{
      const net=r.netAtYield(yieldPct);
      const total=net+r.couponBefore+r.couponAfter;
      const flows=r.flows.map(f=>f.type==='sell'?{...f,amount:net}:f);
      return {net,total,profit:total-r.investment,holding:total/r.investment-1,annual:xirr(flows)};
    });
    const values=key=>range(outcomes.map(r=>r[key]));
    return {yieldPct,net:values('net'),total:values('total'),profit:values('profit'),
      holding:values('holding'),annual:values('annual')};
  };
  const sensitivity=anchor===null?[]:[-50,-25,0,25,50].map(shiftBp=>{
    const scenario=simulate(anchor+shiftBp/100);
    return scenario?{...scenario,shiftBp}:null;
  }).filter(Boolean);
  const targetScenario=target?simulate(Math.floor(target[0]*10000)/10000):null;
  return {breakeven,target,anchor,sensitivity,targetScenario,caseCount:cases.length,targetAnnualPct};
}

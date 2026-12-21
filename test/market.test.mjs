import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateMarket,marketReference,historicalMoves,exitYield,valueExit} from '../site/market.mjs';
import {validateCatalog} from '../site/catalog.mjs';
const source=year=>({year,url:'https://www.bot.or.th/content/dam/bot/debt-securities/bond-managment-team/e-bidding/AuctionResult'+year+'.xlsx',sha256:'a'.repeat(64)});
const record=(date,yieldPct, symbol='LB365A',maturity='2036-05-17')=>({auction:date,settlement:date,maturity,symbol,yieldPct});
const data={schema:1,kind:'bot-primary-auction',status:'ok',checkedAt:'2026-12-17T02:00:00Z',lastSuccessfulCheck:'2026-12-17T02:00:00Z',
 sources:[source(2026)],observations:[record('2026-11-25',1.8783),record('2026-12-02',1.5232,'LB313A','2031-03-17')]};
test('only valid official auction observations accepted; rejects duplicates and future or incorrect sources',()=>{
 assert.equal(validateMarket(data),data);
 for(const replacement of [
  {observations:[...data.observations,data.observations[0]]},
  {observations:[record('2027-01-01',1.8)]},
  {observations:[record('2026-12-02',NaN)]},
  {sources:[{...source(2026),url:'https://example.org/x.xlsx'}]},
  {observations:[record('2026-02-31',1.8)]}]) assert.throws(()=>validateMarket({...data,...replacement}));
});
test('nearest comparable observation is date-aware, avoids stale points and does not extrapolate',()=>{
 assert.equal(marketReference(data,9.5,'2026-12-17').symbol,'LB365A');
 assert.equal(marketReference(data,4.3,'2026-12-17').symbol,'LB313A');
 assert.equal(marketReference(data,25,'2026-12-17'),null);
 assert.equal(marketReference(data,9.5,'2027-02-01'),null);
 assert.equal(marketReference(data,9.5,'2026-11-01'),null);
});
test('historical moves use exact full-month pairs and suppress under-sampled scenarios',()=>{
 const rows=[];
 for(let i=1;i<=11;i++) rows.push(record('2026-'+String(i).padStart(2,'0')+'-15',1+i*.01));
 const h=historicalMoves({...data,observations:rows},9.5,'2026-12-17','2027-04-17');
 assert.equal(h.count,7); assert.equal(h.months,4); assert.ok(Math.abs(h.lowBp-4)<1e-10);
 assert.equal(historicalMoves(data,9.5,'2026-12-17','2027-04-17'),null);
 assert.equal(historicalMoves({...data,observations:rows},9.5,'2026-12-17','2026-12-20'),null);
});
test('dealer markup in bp, liquidity separate, observed all-in bid cannot double count',()=>{
 assert.equal(exitYield({referenceYield:1.8,liquidityBp:10,dealerBp:25,marketShiftBp:15}),2.3);
 assert.equal(exitYield({referenceYield:1.8,allInBid:2.3}),2.3);
 assert.throws(()=>exitYield({referenceYield:1.8,allInBid:2.3,dealerBp:25}));
 assert.throws(()=>exitYield({referenceYield:1.8,dealerBp:-25}));
 assert.throws(()=>exitYield({referenceYield:NaN}));
});
test('every verified series has decreasing sale proceeds as dealer markup increases, preserving XI outcomes',()=>{
 const c=validateCatalog(JSON.parse(fs.readFileSync(new URL('../data/bonds.json',import.meta.url))));
 for(const b of c.series.filter(x=>x.status==='verified')){
  // A future valid business date is picked via the same existing engine conventions.
  const d=new Date(b.firstSale+'T00:00:00Z');
  let sale=b.firstSale;
  while([0,6].includes(d.getUTCDay())||c.holidays.has(sale)){d.setUTCDate(d.getUTCDate()+1);sale=d.toISOString().slice(0,10);}
  const input={buy:b.issue,sell:sale,investment:1e6,mode:'primary'};
  // Some verified issues can have weekend purchase dates, so use the real business date when primary window permits.
  if([0,6].includes(new Date(b.issue+'T00:00:00Z').getUTCDay())||c.holidays.has(b.issue)) continue;
  const x=valueExit(b,c.holidays,input,2),y=valueExit(b,c.holidays,input,2.5);
  assert.equal(x.rows.length,y.rows.length);
  for(let i=0;i<x.rows.length;i++) {
   assert.ok(x.rows[i].net>y.rows[i].net,b.symbol);
   assert.equal(x.rows[i].couponBefore,y.rows[i].couponBefore,b.symbol);
   assert.equal(x.rows[i].couponAfter,y.rows[i].couponAfter,b.symbol);
  }
 }
});

test('market source failure preserves last-known-good and daily skip avoids repeat downloads',async()=>{
 const {mkdtemp,writeFile,readFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {refreshMarket}=await import('../tools/update-market.mjs');
 const dir=await mkdtemp(join(tmpdir(),'market-test-')),cachePath=join(dir,'market.json');
 try{
  await writeFile(cachePath,JSON.stringify(data));
  let calls=0;const reader=async()=>{calls++;throw Error('simulated source unavailable');};
  const skipped=await refreshMarket({cachePath,reader,now:new Date('2026-12-17T04:00Z')});
  assert.equal(skipped.status,'skipped');assert.equal(calls,0);
  const failure=await refreshMarket({cachePath,reader,now:new Date('2026-12-18T02:00Z')});
  assert.equal(failure.status,'unavailable');
  const saved=validateMarket(JSON.parse(await readFile(cachePath,'utf8')));
  assert.deepEqual(saved.observations,data.observations);
  assert.equal(saved.lastSuccessfulCheck,data.lastSuccessfulCheck);assert.equal(saved.status,'unavailable');
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('exact custom fractional dealer mark-up and allowed bounds',()=>{
  const ref=1.8783;
  assert.ok(Math.abs(exitYield({referenceYield:ref,dealerBp:37.5})-2.2533)<1e-12);
  assert.ok(Math.abs(exitYield({referenceYield:ref,dealerBp:50})-2.3783)<1e-12);
  assert.ok(Math.abs(exitYield({referenceYield:ref,dealerBp:0})-ref)<1e-12);
  assert.ok(Math.abs(exitYield({referenceYield:ref,dealerBp:500})-6.8783)<1e-12);
  for(const dealerBp of [-1,500.01,NaN,Infinity]) assert.throws(()=>exitYield({referenceYield:ref,dealerBp}));
});

test('auction reference age is independent of a fresh source check',async()=>{
 const {auctionYield}=await import('../site/market.mjs');
 const old=marketReference(data,9.5,'2026-12-21');
 assert.equal(old.ageDays,26);
 assert.equal(auctionYield(old),null);
 assert.equal(auctionYield(old,true),1.8783);
 for(const ageDays of [-1,8,45,46,NaN]) assert.equal(auctionYield({...old,ageDays}),null);
 assert.equal(auctionYield({...old,ageDays:7}),1.8783);
 assert.equal(auctionYield({...old,ageDays:45},true),1.8783);
 assert.equal(auctionYield({...old,ageDays:46},true),null);
 assert.equal(auctionYield(null,true),null);
});
test('user-provided yield curve interpolates within bracket; never extrapolates',async()=>{
 const {interpolateYield}=await import('../site/market.mjs');
 // Synthetic QA inputs (not a published market curve).
 assert.ok(Math.abs(interpolateYield(9.5,9,1.8,10,2)-1.9)<1e-12);
 assert.ok(Math.abs(exitYield({referenceYield:interpolateYield(9.5,9,1.8,10,2),dealerBp:50})-2.4)<1e-12);
 assert.equal(interpolateYield(9,9,1.8,10,2),1.8);
 assert.equal(interpolateYield(10,9,1.8,10,2),2);
 assert.ok(Math.abs(interpolateYield(9.25,9,2,10,1)-1.75)<1e-12);
 for(const args of [[8,9,1.8,10,2],[11,9,1.8,10,2],[9,9,1.8,9,2],[9.5,10,1.8,9,2],[9.5,9,NaN,10,2],[9.5,9,1.8,10,31]])assert.throws(()=>interpolateYield(...args));
});
test('user-supplied reference dates are optional, actual, not in the future',async()=>{
 const {marketInputDate}=await import('../site/market.mjs');
 assert.equal(marketInputDate('', '2026-12-21'),null);
 assert.deepEqual(marketInputDate('2026-12-18','2026-12-21'),{date:'2026-12-18',ageDays:3});
 for(const date of ['2026-12-22','2026-02-31','not a date'])assert.throws(()=>marketInputDate(date,'2026-12-21'));
});

test('decision yields use real schedules, independently meet profit and discounted target for every verified series',async()=>{
 const {decisionYields}=await import('../site/market.mjs');
 const {calculateScenarios,day}=await import('../site/engine.mjs');
 const c=validateCatalog(JSON.parse(fs.readFileSync(new URL('../data/bonds.json',import.meta.url))));
 let count=0;
 for(const b of c.series.filter(x=>x.status==='verified')){
  const d=new Date(b.firstSale+'T00:00:00Z');
  let sale=b.firstSale;
  while([0,6].includes(d.getUTCDay())||c.holidays.has(sale)){d.setUTCDate(d.getUTCDate()+1);sale=d.toISOString().slice(0,10);}
  if([0,6].includes(new Date(b.issue+'T00:00:00Z').getUTCDay())||c.holidays.has(b.issue))continue;
  const input={buy:b.issue,sell:sale,investment:1e6,mode:'primary'};
  const x=decisionYields(b,c.holidays,input,3);
  assert.ok(x.breakeven&&x.target,b.symbol);
  assert.ok(x.target[0]<x.breakeven[0],b.symbol);
  assert.ok(Math.abs(decisionYields(b,c.holidays,input,0).target[0]-x.breakeven[0])<1e-8);
  const a=calculateScenarios(b,c.holidays,{...input,yield:x.breakeven[0]}).map(r=>r.result.profit);
  assert.ok(Math.abs(Math.min(...a))<.001,b.symbol+' breakeven');
  const npvs=calculateScenarios(b,c.holidays,{...input,yield:x.target[0]}).map(({result:r})=>
    r.flows.reduce((sum,f)=>sum+f.amount/(1.03**((f.date-day(b.issue))/365)),0));
  assert.ok(Math.abs(Math.min(...npvs))<.001,b.symbol+' target');
  assert.ok(x.sensitivity.every((r,i,arr)=>i===0||r.net[0]<arr[i-1].net[0]),b.symbol+' sensitivity');
  assert.ok(x.sensitivity.find(x=>x.shiftBp===0).profit[0]>=-.001);
  // Check each displayed percentage against independently evaluated cash flows.
  for(const scenario of [...x.sensitivity,x.targetScenario]){
   const expected=calculateScenarios(b,c.holidays,{...input,yield:scenario.yieldPct}).map(x=>x.result);
   const range=values=>[Math.min(...values),Math.max(...values)];
   const holding=range(expected.map(r=>(r.net+r.couponBefore+r.couponAfter-r.investment)/r.investment));
   assert.ok(scenario.holding.every((n,i)=>Math.abs(n-holding[i])<1e-10),b.symbol+' holding');
   assert.ok(scenario.annual.every((n,i)=>Math.abs(n-range(expected.map(r=>r.annualReturn))[i])<1e-10),b.symbol+' annual');
   for(const rate of scenario.annual){
    assert.ok(expected.some(r=>Math.abs(r.flows.reduce((sum,f)=>sum+f.amount/(1+rate)**((f.date-r.flows[0].date)/365),0))<.001),b.symbol+' NPV');
   }
  }
  assert.ok(x.targetScenario.annual[0]>=.03-1e-9,b.symbol+' target actual return');
  count++;
 }
 assert.equal(count,c.series.filter(x=>x.status==='verified').length,'all verified series exercised');
});
test('decision works without market or user yield and validates invalid targets, dates and redemption',async()=>{
 const {decisionYields}=await import('../site/market.mjs');
 const c=validateCatalog(JSON.parse(fs.readFileSync(new URL('../data/bonds.json',import.meta.url))));
 const b=c.series.find(x=>x.symbol==='RBP36OA');
 const input={buy:b.issue,sell:'2027-04-26',investment:1e6,mode:'primary',yield:NaN};
 const d=decisionYields(b,c.holidays,input,3);
 assert.deepEqual(d,decisionYields(b,c.holidays,{...input,yield:50},3));
 for(const t of [NaN,Infinity,-100,100.01])assert.throws(()=>decisionYields(b,c.holidays,input,t));
 for(const sell of [b.issue,b.maturity,'2027-01-01'])assert.throws(()=>decisionYields(b,c.holidays,{...input,sell},3));
});

test('unknown XI and secondary purchases use the minimum root across valid cash-flow scenarios',async()=>{
 const {decisionYields}=await import('../site/market.mjs');
 const {calculateScenarios}=await import('../site/engine.mjs');
 const c=validateCatalog(JSON.parse(fs.readFileSync(new URL('../data/bonds.json',import.meta.url))));
 const b=c.series.find(x=>x.symbol==='RBP36OA');
 const input={buy:'2027-04-27',sell:'2027-06-28',mode:'secondary',entryMode:'yield',entryQuote:2.4,investment:1e6};
 const d=decisionYields(b,c.holidays,input,3);
 assert.equal(d.caseCount,3);
 assert.ok(d.breakeven[0]<=d.breakeven[1]);
 const cases=calculateScenarios(b,c.holidays,{...input,yield:d.breakeven[0]});
 assert.ok(cases.every(x=>x.result.profit>=-.001));
 assert.ok(Math.abs(Math.min(...cases.map(x=>x.result.profit)))<.001);
 assert.ok(cases.some(x=>x.result.profit>0));
 for(const scenario of [...d.sensitivity,d.targetScenario]){
  const actual=calculateScenarios(b,c.holidays,{...input,yield:scenario.yieldPct}).map(x=>x.result);
  assert.deepEqual(scenario.holding,[Math.min(...actual.map(r=>r.holdingReturn)),Math.max(...actual.map(r=>r.holdingReturn))]);
  assert.deepEqual(scenario.annual,[Math.min(...actual.map(r=>r.annualReturn)),Math.max(...actual.map(r=>r.annualReturn))]);
 }
});
test('market comparison exposes both real holding and annualized returns, including loss',async()=>{
 const c=validateCatalog(JSON.parse(fs.readFileSync(new URL('../data/bonds.json',import.meta.url))));
 const b=c.series.find(x=>x.symbol==='RBP36OA');
 const input={buy:b.issue,sell:'2027-04-26',investment:1e6,mode:'primary'};
 const a=valueExit(b,c.holidays,input,20);
 assert.ok(a.holding[0]<0 && a.annual[0]<0);
 assert.deepEqual(a.holding,[Math.min(...a.rows.map(r=>r.holdingReturn)),Math.max(...a.rows.map(r=>r.holdingReturn))]);
 assert.deepEqual(a.annual,[Math.min(...a.rows.map(r=>r.annualReturn)),Math.max(...a.rows.map(r=>r.annualReturn))]);
});

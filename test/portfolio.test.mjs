import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateCatalog } from '../site/catalog.mjs';
import { calculateScenarios, day, following, iso, DEFAULT_TAX } from '../site/engine.mjs';
import { normalizeHolding, decodePortfolio, encodePortfolio, projectHolding, summarizePortfolio } from '../site/portfolio.mjs';
const catalog=validateCatalog(JSON.parse(readFileSync(new URL('../public/bonds.json',import.meta.url))));
const today='2026-12-17';
const existing=catalog.series.filter(b=>b.status==='verified'&&b.issue<=today);
const step=existing.find(b=>new Set(b.coupons.map(c=>c.rate)).size>1);
const fixed=existing.find(b=>new Set(b.coupons.map(c=>c.rate)).size===1);
const make=(bond,overrides={})=>({id:'12345678-1234-1234-1234-123456789012',symbol:bond.symbol,investment:100000,buy:bond.issue,cashBuy:'',mode:'primary',buyRight:'',principalConfirmed:false,tax:DEFAULT_TAX,...overrides});
test('local schema roundtrip strips extra fields and primary entry quote is null',()=>{
  const h=make(fixed,{secret:'discard',entryQuote:NaN});
  assert.deepEqual(decodePortfolio(encodePortfolio([h])),[normalizeHolding(h)]);
  assert.equal(normalizeHolding(h).entryQuote,null);
  assert.ok(!encodePortfolio([h]).includes('secret'));
});
test('invalid backup, duplicate IDs and future purchase rejected',()=>{
  for(const text of ['{', '{"schema":2,"holdings":[]}', '{"schema":1,"holdings":[{}]}']) assert.throws(()=>decodePortfolio(text));
  assert.throws(()=>encodePortfolio([make(fixed),make(fixed)]));
  assert.throws(()=>projectHolding(make(fixed,{buy:'2099-01-01'}),catalog,today),/วันนี้/);
  assert.throws(()=>normalizeHolding(make(fixed,{buy:'2026-02-31'})));
  assert.throws(()=>normalizeHolding(make(fixed,{investment:-3})));
});
for(const b of existing) test('holding benchmark · '+b.symbol,()=>{
  const h=make(b);
  const p=projectHolding(h,catalog,today);
  const {result}=calculateScenarios(b,catalog.holidays,{...h,sell:b.maturity,redeem:true,fees:0,yield:b.coupons[0].rate})[0];
  assert.equal(p.netProfit[0],result.profit);
  assert.equal(p.face[0],h.investment);
  assert.equal(Math.round((p.past[0]+p.future[0])*100),Math.round(result.couponBefore*100));
  assert.equal(Math.round(p.calendar.reduce((s,row)=>s+row.amount[0],0)*100),Math.round(p.future[0]*100));
});
test('secondary purchase with unknown XI produces bounded projection or confirmed single result',()=>{
  const candidate=existing.find(b=>b.firstSale<today&&b.coupons.some(c=>c.cutoff===null&&c.end>b.firstSale));
  assert.ok(candidate);
  const buy=iso(following(day(candidate.firstSale),catalog.holidays));
  const h=make(candidate,{buy,mode:'secondary',entryMode:'price',entryQuote:101.5});
  const p=projectHolding(h,catalog,today);
  assert.ok(p.future[1]>=p.future[0]);
  assert.equal(p.face[0],100000*100/101.5);
  assert.equal(p.face[1],p.face[0]);
});
test('two lots total correctly, same series allowed, partial catalog never presented as complete',()=>{
  const h1=make(fixed), h2=make(step,{id:'22345678-1234-1234-1234-123456789012',investment:200000});
  const s=summarizePortfolio([h1,h2],catalog,today);
  assert.equal(s.cost,300000);
  assert.equal(s.incomplete,0);
  assert.equal(Math.round(s.calendar.reduce((sum,r)=>sum+r.amount[0],0)*100),Math.round(s.future[0]*100));
  const invalid={...h2,symbol:'UNKNOWN'};
  assert.equal(summarizePortfolio([h1,invalid],catalog,today).incomplete,1);
});
test('unknown XI at purchase remains a real range, known XI overrides manual choice',()=>{
  const b=catalog.series.find(row=>row.symbol==='SBST357A');
  const buy=iso(following(day(b.firstSale),catalog.holidays));
  const next=b.coupons.find(c=>c.end>buy);
  const synthetic={...b,coupons:b.coupons.map(c=>c===next?{...c,cutoff:null}:c)};
  const fixture={...catalog,series:catalog.series.map(row=>row===b?synthetic:row)};
  const h=make(b,{buy,mode:'secondary',entryMode:'price',entryQuote:101.5});
  const p=projectHolding(h,fixture,today);
  const before=projectHolding({...h,buyRight:'before'},fixture,today);
  const after=projectHolding({...h,buyRight:'after'},fixture,today);
  assert.ok(before.netProfit[0]>after.netProfit[0]);
  assert.deepEqual(p.netProfit,[after.netProfit[0],before.netProfit[0]]);
  const knownBefore=projectHolding({...h,buyRight:'before'},catalog,today);
  const knownAfter=projectHolding({...h,buyRight:'after'},catalog,today);
  if(next.cutoff) assert.deepEqual(knownBefore.netProfit,knownAfter.netProfit);
});
for(const b of catalog.series.filter(b=>b.status==='verified'&&b.issue>today)) test('future-issued series cannot be saved before issue; projection valid on issue date · '+b.symbol,()=>{
  const h=make(b);
  assert.throws(()=>projectHolding(h,catalog,today),/วันนี้/);
  const r=projectHolding(h,catalog,b.issue);
  assert.equal(r.face[0],h.investment);
  assert.ok(r.future[0]>0);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recordRecoverySoak,recordSoak} from '../tools/soak-v43.mjs';
import {discovery,sourceReader} from '../tools/discover.mjs';
import {checkProduction,SITE_URL} from '../tools/production-health.mjs';
const master=JSON.parse(readFileSync(new URL('../data/bonds.json',import.meta.url)));
const page=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
const url='https://www.bot.or.th/calendar';
const html=body=>new Response(body,{headers:{'Content-Type':'text/html'}});
test('transient source failures retry exactly once; permanent errors stay failures',async()=>{
  for(const first of [503,502,504,'TimeoutError','AbortError','TypeError']){
    let calls=0;
    const read=sourceReader(async()=>{
      if(++calls===1){
        if(typeof first==='string')throw Object.assign(new Error('transient'),{name:first});
        return new Response(null,{status:first});
      }
      return html('ok');
    },false);
    assert.equal((await read(url)).body.toString(),'ok');
    assert.equal(calls,2);
  }
  for(const status of [404,403,429,503]){
    let calls=0;
    const read=sourceReader(async()=>{calls++;return new Response(null,{status})},false);
    await assert.rejects(()=>read(url),new RegExp('HTTP '+status));
    assert.equal(calls,status===503?2:1);
  }
});
test('official 2570 workbook 404 remains partial even with valid 2569 evidence',async()=>{
  const result=await discovery(master,async address=>{
    const p=address.pathname;
    if(p==='/th/press-conference')return html('<a href="/th/press-conference/9020">ออมพลัส</a>');
    if(p.endsWith('payment-services.html'))return html([2570,2569].map(y=>'<a href="/content/dam/bot/calendar/'+y+'-IntandRedeemSchedule_Th.xlsx">XI</a>').join(''));
    if(p.includes('2570-Intand'))return new Response(null,{status:404});
    if(p.endsWith('.xlsx'))return new Response(new Uint8Array([80,75,3,4]));
    return html('official source');
  },{robots:false});
  assert.equal(result.status,'partial');
  assert.equal(result.calendarFiles.length,1);
  assert.match(result.calendarFiles[0].url,/2569/);
  assert.equal(result.errors.length,1);
  assert.match(result.errors[0].url,/2570/);
  assert.equal(result.errors[0].error,'HTTP 404');
});
test('production transport retries are bounded and never accept redirects or invalid evidence',async()=>{
  for(const failure of [502,503,504,'TimeoutError',404,403,302,200]){
    let count=0;
    const result=await checkProduction(master,async address=>{
      if(address!==SITE_URL)return new Response(JSON.stringify(master),{headers:{'Content-Type':'application/json'}});
      if(++count===1){
        if(typeof failure==='string')throw Object.assign(new Error('transient'),{name:failure});
        return new Response(failure===200?'login':null,{status:failure,headers:{'Content-Type':'text/html'}});
      }
      return html(page);
    });
    const recover=[502,503,504,'TimeoutError'].includes(failure);
    assert.equal(result.ok,recover);
    assert.equal(count,recover?2:1);
  }
});

test('retest preserves old observation, starts only after completed original and successful automatic deep run, keeps 99% gate',()=>{
  const base=Date.parse('2026-12-24T08:00:00Z');
  const obs=(i,extra={})=>({now:new Date(base+i*300000+1000).toISOString(),runId:String(1000+i),automatic:true,healthy:true,deep:i%12===0,production:{ok:true},sourceErrors:0,restricted:10,publishedRevision:2,...extra});
  const old=recordSoak(recordSoak(null,obs(-864)),obs(0));
  const original=JSON.stringify(old);
  assert.equal(recordRecoverySoak(null,{...old,completedAt:null},obs(0)),null);
  for(const extra of [{automatic:false},{healthy:false},{deep:false}])assert.equal(recordRecoverySoak(null,old,obs(0,extra)),null);
  let retest=recordRecoverySoak(null,old,obs(0));
  assert.equal(retest.phase,'V4.3.1-retest');
  assert.equal(Date.parse(retest.endsAt)-Date.parse(retest.startedAt),72*3600000);
  for(let i=1;i<864;i++)if(i>9)retest=recordRecoverySoak(retest,old,obs(i));
  retest=recordRecoverySoak(retest,old,obs(864));
  assert.equal(retest.summary.expected,864);
  assert.equal(retest.summary.healthy,855);
  assert.equal(retest.summary.coveragePass,false);
  assert.equal(JSON.stringify(old),original);
});

// Browser acceptance suite; run with Playwright and Chromium installed, after starting
// python -m http.server 8765 --bind 127.0.0.1 --directory site.
const { chromium }=require('playwright-core');
const fs=require('fs');
const assert=require('node:assert/strict');
const BASE='http://127.0.0.1:8765';
const key='thai-gov-bond-calculator:portfolio:v1';
const catalog=fs.readFileSync('public/bonds.json','utf8');
const status=fs.readFileSync('public/status.json','utf8');
const market=fs.readFileSync('public/market.json','utf8');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 let checks=0;
 const check=(condition,name)=>{assert.ok(condition,name);checks++;console.log('PASS '+name);};
 async function setup(context) {
  await context.route('https://**/*',async route=>{
   const url=route.request().url();
   const body=url.endsWith('/bonds.json')?catalog:url.endsWith('/status.json')?status:url.endsWith('/market.json')?market:null;
   if(body) await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body});else await route.abort();
  });
  const p=await context.newPage();
  p.on('pageerror',e=>{console.error('PAGE ERROR',e);process.exitCode=1;});
  await p.goto(BASE); await p.locator('#portfolio-save:enabled').waitFor();
  return p;
 }
 const a=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const p=await setup(a); const requests=[];
 p.on('request',r=>requests.push({url:r.url(),body:r.postData(),method:r.method()}));
 await p.click('#view-portfolio'); await p.click('#portfolio-add');
 check(await p.locator('#sale-field').isHidden(),'add mode hides sale inputs');
 await p.click('#series-button'); await p.fill('#series-search','SBST357A'); await p.locator('#series-list button').first().click();
 await p.fill('#investment','123456'); await p.click('#portfolio-save');
 await p.locator('.holding-card').waitFor();
 check((await p.textContent('#portfolio-cost')).includes('123,456'),'add step-up lot');
 await p.reload(); await p.locator('#portfolio-save:enabled').waitFor(); await p.click('#view-portfolio');
 check((await p.textContent('#portfolio-cost')).includes('123,456'),'reload preserves same-browser portfolio');
 await p.getByRole('button',{name:'แก้ไข',exact:true}).click(); await p.fill('#investment','234567'); await p.click('#portfolio-save');
 check((await p.textContent('#portfolio-cost')).includes('234,567'),'edit preserves one holding');
 await p.getByRole('button',{name:'ประเมินราคาขาย',exact:true}).click();
 check((await p.inputValue('#investment'))==='234567' && await p.locator('#ref-panel').isVisible(),'saved holding reopens sale estimator');
 await p.click('#view-portfolio'); await p.click('#portfolio-add');
 await p.click('#series-button'); await p.fill('#series-search','RBP297A'); await p.locator('#series-list button').first().click();
 await p.fill('#investment','100000'); await p.click('#portfolio-save');
 check((await p.textContent('#portfolio-cost')).includes('334,567')&&(await p.locator('.holding-card').count())===2,'multiple lots');
 check(await p.locator('#portfolio-calendar-rows tr').count()>0,'coupon calendar rendered');
 await p.locator('.portfolio-backup summary').click(); await p.click('#portfolio-export'); const backup=await p.inputValue('#portfolio-backup-text');
 check(JSON.parse(backup).holdings.length===2,'backup export');
 const other=await browser.newContext({viewport:{width:320,height:640},isMobile:true,hasTouch:true});
 const q=await setup(other); await q.click('#view-portfolio');
 check(await q.locator('#portfolio-empty').isVisible(),'independent browser has empty portfolio');
 await q.locator('.portfolio-backup summary').click(); await q.fill('#portfolio-backup-text','invalid');
 await q.click('#portfolio-import'); check((await q.textContent('#portfolio-error')).includes('ยังไม่ได้นำเข้า'),'invalid import rejected');
 await q.fill('#portfolio-backup-text',backup); q.once('dialog',d=>d.accept()); await q.click('#portfolio-import'); 
 check((await q.textContent('#portfolio-cost')).includes('334,567'),'explicit cross-browser backup import');
 q.once('dialog',d=>d.accept()); await q.getByRole('button',{name:'ลบ',exact:true}).first().click();
 check((await q.locator('.holding-card').count())===1&&(await p.locator('.holding-card').count())===2,'delete isolated from original browser');
 for(const [page,w] of [[p,390],[q,320]]) {
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow '+w+'px');
 }
 check(!requests.some(r=>r.method!=='GET'||/123456|234567|334567/.test(r.url+(r.body||''))),'no holding data sent over network');
 const blocked=await browser.newContext();
 await blocked.addInitScript(()=>{Storage.prototype.setItem=function(){throw new Error('storage blocked');};});
 const r=await setup(blocked);
 await r.click('#view-portfolio'); await r.click('#portfolio-add'); await r.click('#portfolio-save');
 check((await r.textContent('#portfolio-save-message')).includes('ยังไม่ได้บันทึก'),'blocked storage never claims saved');
 const desktop=await browser.newContext({viewport:{width:1280,height:900}});
 const d=await setup(desktop);
 await d.click('#view-portfolio'); check(await d.locator('#portfolio-empty').isVisible(),'desktop guest');
 await browser.close();
 console.log('BROWSER PASS '+checks+' checks');
})().catch(e=>{console.error(e);process.exit(1)});

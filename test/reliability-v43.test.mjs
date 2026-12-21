import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkProduction,SITE_URL,CATALOG_URL} from '../tools/production-health.mjs';
import {recordSoak} from '../tools/soak-v43.mjs';
import {reconcile,blankState} from '../tools/update-master.mjs';

const master=JSON.parse(readFileSync(new URL('../data/bonds.json',import.meta.url)));
const page=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
const reply=(body,type,status=200)=>new Response(body,{status,headers:{'Content-Type':type}});
const server=({html=page,data=master,siteStatus=200,dataStatus=200,dataType='application/json'}={})=>async url=>
  url===SITE_URL?reply(html,'text/html',siteStatus):url===CATALOG_URL?reply(JSON.stringify(data),dataType,dataStatus):Promise.reject(Error('unexpected url'));

test('actual V4.2.4 HTML and catalog pass the independent production probe; old text check fails',async()=>{
  assert.ok(!page.includes('เครื่องมือพันธบัตรรัฐบาลไทย'));
  const p=await checkProduction(master,server());
  assert.deepEqual(p,{ok:true,site:{ok:true},catalog:{ok:true,revision:master.revision,series:22}});
});
test('production probe rejects sign-in, bad status, revision/content mismatches and corrupt data',async()=>{
  for(const fixture of [
    {html:'<title>Sign in</title>'},{siteStatus:403},{dataStatus:404},{dataType:'text/html'},
    {data:{...master,revision:master.revision+1}},
    {data:{...master,updated:'2026-12-20'}},{data:{schema:1}},
  ])assert.equal((await checkProduction(master,server(fixture))).ok,false);
  assert.equal((await checkProduction(master,async()=>{throw Error('network unavailable')})).ok,false);
});
test('verified publication hold blocks even matching registrar evidence but continues discovery',()=>{
  const report={status:'complete',documents:[],candidates:[{symbol:'SBST358X',sources:['https://www.pdmo.go.th/th/press-conference/9999']}],announcements:[],sources:{},errors:[]};
  const now=new Date('2027-01-04T08:00:00Z');
  const event=(event,date)=>({symbol:'SBST357A',isin:'TH062303F707',url:'https://www.bot.or.th/calendar.xlsx',hash:'a'.repeat(64),row:90,event,date});
  const options={now,productionOK:true,events:[event('XI','2027-03-31'),event('PI','2027-04-30')]};
  assert.ok(reconcile(master,blankState(),report,options).changes.length);
  const held=reconcile(master,blankState(),report,{...options,holdPublication:true});
  assert.deepEqual(held.next,master);assert.equal(held.changes.length,0);
  assert.ok(held.state.pending['series:SBST358X']);
});
const initial=Date.parse('2026-12-21T07:30:00Z');
const obs=(i,extra={})=>({now:new Date(initial+i*300000+1000).toISOString(),runId:String(1000+i),automatic:true,healthy:true,deep:i%12===0,
  production:{ok:true},sourceErrors:0,restricted:10,publishedRevision:2,...extra});
test('only a successful timed run starts the soak; manual and re-run cannot count',()=>{
  let s=recordSoak(null,obs(0,{automatic:false}));assert.equal(s.startedAt,null);
  s=recordSoak(s,obs(0,{healthy:false}));assert.equal(s.startedAt,null);
  s=recordSoak(s,obs(0));assert.ok(s.startedAt);
  assert.equal(Date.parse(s.endsAt)-Date.parse(s.startedAt),72*3600000);
  s=recordSoak(s,obs(1,{automatic:false}));assert.equal(s.summary.observed,1);
});
test('soak counts unique slots, retains failures and includes missing slots in denominator',()=>{
  let s=recordSoak(null,obs(0));
  s=recordSoak(s,obs(1,{healthy:false}));s=recordSoak(s,obs(1));
  for(let i=2;i<864;i++)if(i!==10)s=recordSoak(s,obs(i));
  s=recordSoak(s,obs(864));
  assert.equal(s.summary.expected,864);assert.equal(s.summary.observed,863);
  assert.equal(s.summary.healthy,862);assert.equal(s.summary.failed,1);assert.equal(s.summary.missing,1);
  assert.equal(s.summary.coveragePass,true);
  const failed=recordSoak(recordSoak(null,obs(0)),obs(864));
  assert.equal(failed.summary.coveragePass,false);
});

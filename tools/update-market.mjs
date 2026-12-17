// Piggyback on the existing Bond Master worker. No additional schedule or paid service.
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,rename,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateMarket,bangkokToday} from '../site/market.mjs';
import {sourceReader} from './discover.mjs';
const root=new URL('../',import.meta.url);
const path=fileURLToPath(new URL('public/market.json',root));
const workbookURL=year=>'https://www.bot.or.th/content/dam/bot/debt-securities/bond-managment-team/e-bidding/AuctionResult'+year+'.xlsx';

export async function refreshMarket({reader=sourceReader(),now=new Date(),force=false,cachePath=path}={}) {
  const stamp=now.toISOString(),today=bangkokToday(now),year=Number(today.slice(0,4));
  let old;
  try { old=validateMarket(JSON.parse(await readFile(cachePath,'utf8'))); } catch { /* no cache */ }
  if(!force && old && bangkokToday(new Date(old.checkedAt))===today) return {status:'skipped',checkedAt:old.checkedAt};
  const dir=await mkdtemp(join(tmpdir(),'bond-auctions-'));
  try {
    const years=[year-1,year];
    const files=await Promise.all(years.map(async y=>{
      const file=await reader(workbookURL(y),'xlsx');
      const p=join(dir,y+'.xlsx');
      await writeFile(p,file.body);
      return [String(y),p];
    }));
    const proc=spawnSync('python3',[fileURLToPath(new URL('tools/read-bot-auctions.py',root)),today,...files.flat()],{encoding:'utf8',maxBuffer:2_000_000,timeout:25000});
    if(proc.status!==0) throw Error('BOT auction workbook validation failed');
    const next=validateMarket({...JSON.parse(proc.stdout),status:'ok',checkedAt:stamp,lastSuccessfulCheck:stamp});
    if (old && old.observations.at(-1).auction>next.observations.at(-1).auction) throw Error('Official auction history moved backwards');
    // Preserve last-known-good data on any failed check.
    await writeFile(cachePath+'.pending',JSON.stringify(next)+'\n');
    await rename(cachePath+'.pending',cachePath);
    return {status:'ok',checkedAt:stamp,observations:next.observations.length,lastAuction:next.observations.at(-1).auction};
  } catch(error) {
    if(old){
      const saved={...old,status:'unavailable',checkedAt:stamp};
      await writeFile(cachePath+'.pending',JSON.stringify(saved)+'\n');
      await rename(cachePath+'.pending',cachePath);
    }
    console.warn('Auction proxy refresh unavailable:',error.message);
    return {status:'unavailable',checkedAt:stamp};
  } finally { await rm(dir,{recursive:true,force:true}); }
}

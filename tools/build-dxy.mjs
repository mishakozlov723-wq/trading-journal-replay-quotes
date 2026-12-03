// Standalone initial seed: no Firebase credentials or production writes.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { generateUrls,processData } from 'dukascopy-node';
import { writeBars,readBars,summary,sha256 } from './data.mjs';
import { aggregateMinutes } from '../oanda-fetch.mjs';
const day=86400000, start=Date.UTC(2017,11,1), end=Math.floor(Date.now()/day)*day;
const scale=100000, cache='.dxy-days', out='static/dxy', files={}, years=[], hours=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
await fs.mkdir(cache,{recursive:true});
await fs.mkdir(out,{recursive:true});
async function download(t){
 const date=new Date(t), key=date.toISOString().slice(0,10), p=path.join(cache,key+'.json');
 const cfg={instrument:'dollaridxusd',priceType:'bid',timeframe:'m1',startDate:date,endDate:new Date(t+day)};
 const [url]=generateUrls(cfg);let raw;
 try{raw=await fs.readFile(p);}catch(e){if(e.code!=='ENOENT')throw e;}
 if(!raw){for(let i=0;i<3;i++){
  const r=await fetch(url,{signal:AbortSignal.timeout(30000)});
  if(r.status===200){raw=Buffer.from(await r.arrayBuffer());break;}
  if(![202,429,503].includes(r.status)||i===2)throw Error(`${key}: HTTP ${r.status}; no archive published`);
  const h=r.headers.get('retry-after');const delay=h?(Number.isFinite(+h)?+h*1000:Date.parse(h)-Date.now()):30000*(i+1);
  if(delay>120000)throw Error(`${key}: resume after ${h}`);await sleep(Math.max(30000,delay||0));
 }await sleep(350);}
 const values=processData({requestedTimeframe:'m1',bufferObjects:[{url,buffer:raw}],priceType:'bid',volumes:true,volumeUnits:'units',ignoreFlats:false});
 let prev=-1;const rows=[];
 for(const [timestamp,open,high,low,close,volume] of values){assert(timestamp>=t&&timestamp<t+day&&timestamp%60000===0&&timestamp>prev);prev=timestamp;assert(Number.isFinite(volume)&&volume>=0);if(!volume)continue;assert(low>40&&high<250&&low<=Math.min(open,close)&&high>=Math.max(open,close));rows.push({timestamp,open,high,low,close});}
 await fs.writeFile(p,raw);return rows;
}
async function save(name,rows,sec){const b=writeBars(rows,scale,sec);assert.deepEqual(readBars(b,scale,sec),rows.map(r=>Object.fromEntries(['timestamp','open','high','low','close'].map(k=>[k,k==='timestamp'?r[k]:Math.round(r[k]*scale)/scale]))));await fs.writeFile(path.join(out,name),b);files[name]={...summary(rows),bytes:b.length,sha256:sha256(b)};}
let total=0,first=null,last=null;
for(let year=2017;Date.UTC(year,0,1)<end;year++){
 const m5=[];for(let t=Math.max(start,Date.UTC(year,0,1));t<Math.min(end,Date.UTC(year+1,0,1));t+=day){
 const utc=new Date(t);if(utc.getUTCDay()===6)continue;
 // Sunday coverage is checked too; a successful empty response is distinct from an HTTP failure.
 const rows=await download(t);if(!rows.length)continue;
 if(last!==null&&rows[0].timestamp-last>5*day)throw Error('Unverified trading gap before '+utc.toISOString());
 last=rows.at(-1).timestamp;first??=rows[0].timestamp;
 m5.push(...aggregateMinutes(rows,300000));hours.push(...aggregateMinutes(rows,3600000));}
 if(!m5.length&&year===new Date(end).getUTCFullYear()&&end-Date.UTC(year,0,1)<5*day)break;
 assert(m5.length>0);if(year>2017&&Date.UTC(year+1,0,1)<=end)assert(m5.length>45000,'Incomplete year '+year);
 await save(`dxy_m5_${year}.bin`,m5,300);years.push(year);total+=m5.length;console.log(year,m5.length);
}
assert(first!==null&&first-start<5*day&&end-last<5*day&&years.length>=6);await save('dxy_h1.bin',hours,3600);
await fs.writeFile(path.join(out,'manifest.json'),JSON.stringify({instrument:{tier:2,dp:3,scale,source:'Dukascopy DOLLAR.IDX/USD BID (static)',h1:summary(hours),m5First:files[`dxy_m5_${years[0]}.bin`].first,m5Years:years,m5Count:total},files},null,2));

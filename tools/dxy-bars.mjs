import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {DAY, readBars, writeBars, summary, sha256} from './data.mjs';
import {firstDay} from './dxy-source.mjs';

export const DXY_SOURCE = 'Synthetic DXY v1 | OANDA M1 midpoints, synchronous open/close of six FX pairs';
export const SCALE = 100000;
export const yearOf = t => new Date(t).getUTCFullYear();
export const dayOf = t => Math.floor(t/DAY)*DAY;

export function aggregate(rows, seconds) {
  const size=seconds*1000;
  const out=[];
  let previous=-Infinity;
  for (const r of rows) {
    assert(r.timestamp>previous,'Duplicate or unsorted DXY quotes');
    previous=r.timestamp;
    const timestamp=Math.floor(previous/size)*size;
    const last=out.at(-1);
    if (!last || timestamp!==last.timestamp) out.push({...r,timestamp});
    else {
      last.high=Math.max(last.high,r.high);
      last.low=Math.min(last.low,r.low);
      last.close=r.close;
    }
  }
  return out;
}

export async function buildSeed(root, dest, cutoff) {
  assert(Number.isSafeInteger(cutoff) && cutoff%DAY===0 && cutoff>firstDay);
  await fs.mkdir(dest,{recursive:true});
  const files={}, h1=[], years=[];
  let m5Count=0,previous=firstDay,minuteCount=0;
  async function save(name,rows,sec) {
    const b=writeBars(rows,SCALE,sec);
    assert.deepEqual(summary(readBars(b,SCALE,sec)),summary(rows));
    files[name]={...summary(rows),bytes:b.length,sha256:sha256(b)};
    await fs.writeFile(path.join(dest,name),b);
  }
  for(let year=2019;year<=yearOf(cutoff-1);year++) {
    const dir=path.join(root,'dxy-m1-'+year);
    const begin=Date.UTC(year,0,1), stop=Math.min(cutoff,Date.UTC(year+1,0,1));
    const m5=[];
    let minutes=0, gap=0, gapAt, maxWeekdayGap=0;
    for(let from=begin;from<stop;from+=3*DAY) {
      const file=path.join(dir,new Date(from).toISOString().slice(0,10));
      const info=JSON.parse(await fs.readFile(file+'.json','utf8'));
      assert(info.from===from && info.to===Math.min(stop,from+3*DAY),'Missing DXY chunk '+file);
      assert(info.sizes.length===6 && info.sizes.every(n=>n>=info.n),'Inconsistent component counts');
      if(!info.n) {
        assert(Math.max(...info.sizes)<30,'Missing DXY trading period '+file);
        continue;
      }
      const rows=readBars(await fs.readFile(file+'.bin'),SCALE,60);
      assert(rows.length===info.n && rows[0].timestamp>=from && rows.at(-1).timestamp<info.to);
      minutes+=rows.length;
      m5.push(...aggregate(rows,300));
    }
    for (const r of m5) {
      const delta=r.timestamp-previous;
      if (delta>gap) {gap=delta;gapAt=new Date(previous).toISOString();}
      if (delta<DAY) maxWeekdayGap=Math.max(maxWeekdayGap,delta);
      previous=r.timestamp;
    }
    console.log(year,{minutes,m5:m5.length,maxGapHours:gap/3600000,gapAt,subDayGapMinutes:maxWeekdayGap/60000});
    assert(gap<=5*DAY && (stop-begin<360*DAY || m5.length>=60000),'DXY coverage check failed '+year);
    if(!m5.length) continue;
    h1.push(...aggregate(m5,3600));
    await save('dxy_m5_'+year+'.bin',m5,300);
    years.push(year);m5Count+=m5.length;minuteCount+=minutes;
  }
  assert(cutoff-previous<5*DAY && h1[0].timestamp<firstDay+3*DAY);
  await save('dxy_h1.bin',h1,3600);
  const instrument={tier:2,dp:3,scale:SCALE,source:DXY_SOURCE,h1:summary(h1),m5First:files['dxy_m5_2019.bin'].first,m5Count,m5Years:years};
  await fs.writeFile(path.join(dest,'manifest.json'),JSON.stringify({instrument,files},null,2)+String.fromCharCode(10));
  console.log({minuteCount,instrument});
}

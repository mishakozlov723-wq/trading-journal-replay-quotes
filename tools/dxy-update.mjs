import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {DAY, summary, writeBars} from './data.mjs';
import {aggregate, DXY_SOURCE, SCALE, dayOf, yearOf} from './dxy-bars.mjs';
import {restoreDxy} from './static-dxy.mjs';
import {download} from './dxy-source.mjs';

const seedDir=fileURLToPath(new URL('../static/dxy/',import.meta.url));
const m5Name=year=>'dxy_m5_'+year+'.bin';
const hourName='dxy_h1.bin';

// Compare one entire prior UTC trading day. Never fill a missing FX leg or
// bridge a missing trading day just because later candles arrived.
export function checkTail(archived, incoming, reference, from, to) {
  const overlap=archived.filter(r=>r.timestamp>=from);
  assert(overlap.length>0,'Missing DXY overlap');
  const last=archived.at(-1).timestamp;
  const old=incoming.filter(r=>r.timestamp<=last);
  const known=new Map(old.map(r=>[r.timestamp,r]));
  let matches=0;
  for (const a of overlap) {
    const b=known.get(a.timestamp);
    if(b && ['open','high','low','close'].every(k=>Math.abs(a[k]-b[k])<=0.00002)) matches++;
  }
  assert(matches>=overlap.length*0.98 && known.has(last),'DXY M1 overlap differs from published M5');
  const fresh=incoming.filter(r=>r.timestamp>last);
  const next=dayOf(last)+DAY;
  assert(fresh.every(r=>r.timestamp>=next && r.timestamp<to),'Unexpected DXY partial day');
  const counts=rows=>{
    const days=new Map();
    for(const r of rows) {
      const t=dayOf(r.timestamp);
      if(t>=next && t<to) days.set(t,(days.get(t)||0)+1);
    }
    return days;
  };
  const expected=counts(reference), actual=counts(fresh);
  for (const [t,n] of expected) {
    const got=actual.get(t)||0;
    assert(n<6 || got>=n*0.70,'DXY coverage '+got+'/'+n+' on '+new Date(t).toISOString());
  }
  for(const t of actual.keys()) assert(expected.has(t),'DXY date missing from EURUSD archive');
  let prev=last;
  for(const r of fresh) {
    assert(r.timestamp>prev && r.timestamp-prev<5*DAY,'Invalid DXY gap');
    prev=r.timestamp;
  }
  return fresh;
}

// Build into detached maps. The caller only commits them after all checks pass.
export async function extendDxy({meta,rowsByFile,cutoff,token,fetchMinutes=download,dir=seedDir}) {
  const current=meta.instruments.DXY;
  const migrating=current?.source!==DXY_SOURCE;
  const staged={instruments:{DXY:current}, files:meta.files};
  const rows=new Map(), bytes=new Map();
  if (migrating) {
    assert(!current || current.source?.startsWith('HistData.com UDX/USD'),'Unexpected DXY provider');
    await restoreDxy(dir,staged,bytes,rows);
  }
  const info=staged.instruments.DXY;
  assert(info?.source===DXY_SOURCE && info.scale===SCALE && info.m5Years[0]===2019,'DXY seed unavailable');
  const base=migrating?rows:rowsByFile;
  const years=info.m5Years;
  const latest=base.get(m5Name(years.at(-1)));
  const hours=base.get(hourName);
  assert.deepEqual(summary(hours),info.h1);
  assert.equal(years.reduce((n,y)=>n+base.get(m5Name(y)).length,0),info.m5Count);
  const last=latest.at(-1).timestamp;
  assert(last<cutoff && Math.floor(last/3600000)*3600000===hours.at(-1).timestamp,'DXY cutoff or H1 mismatch');
  const from=dayOf(last);
  const incoming=[];
  for(let t=from;t<cutoff;t+=3*DAY) {
    const end=Math.min(t+3*DAY,cutoff);
    const minuteRows=await fetchMinutes(t,end,token);
    assert(minuteRows.every(r=>r.timestamp>=t && r.timestamp<end && r.timestamp%60000===0));
    incoming.push(...aggregate(minuteRows,300));
  }
  const reference=[];
  for(let y=yearOf(from);y<=yearOf(cutoff-1);y++) {
    for(const r of rowsByFile.get('eurusd_m5_'+y+'.bin')||[]) if(r.timestamp>=from) reference.push(r);
  }
  const fresh=checkTail(latest,incoming,reference,from,cutoff);
  let instrument=info;
  if(fresh.length) {
    const save=(name,data,sec)=>{
      bytes.set(name,writeBars(data,SCALE,sec));
      rows.set(name,data);
    };
    const h1=hours.concat(aggregate(fresh,3600));
    save(hourName,h1,3600);
    const added=Map.groupBy(fresh,r=>yearOf(r.timestamp));
    for (const [year,bars] of added) {
      const name=m5Name(year);
      save(name,(base.get(name)||[]).concat(bars),300);
    }
    instrument={...info,h1:summary(h1),m5Count:info.m5Count+fresh.length,m5Years:[...new Set([...years,...added.keys()])]};
  }
  return {instrument,bytes,rows,migrating,added:fresh.length,lastUTC:new Date(fresh.at(-1)?.timestamp??last).toISOString()};
}

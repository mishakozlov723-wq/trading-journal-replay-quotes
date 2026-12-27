import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {components, minutes, synthesize} from '../tools/dxy-source.mjs';
import {aggregate, DXY_SOURCE, SCALE} from '../tools/dxy-bars.mjs';
import {checkTail, extendDxy} from '../tools/dxy-update.mjs';
import {DAY, summary, readBars, writeBars} from '../tools/data.mjs';

const day=Date.UTC(2026,11,31);
const row=(timestamp,price=104)=>({timestamp,open:price,high:price,low:price,close:price});

test('DXY M1 uses midpoint, excludes incomplete minutes and rejects a missing instrument',async()=>{
  const mock=async url=>{
    assert.equal(url.searchParams.get('price'),'M');
    assert.equal(url.searchParams.get('granularity'),'M1');
    assert.equal(url.pathname,'/v3/instruments/USD_SEK/candles');
    const bar={time:new Date(day).toISOString(),complete:true,mid:{o:'10',h:'11',l:'9',c:'10.5'}};
    return {ok:true,json:async()=>({instrument:'USD_SEK',granularity:'M1',candles:[bar,{...bar,complete:false}]})};
  };
  const m=await minutes('USD_SEK',day,day+DAY,'test',mock);
  assert.deepEqual([...m],[[day,[10,10.5]]]);
  await assert.rejects(minutes('USD_SEK',day,day+DAY,'test',async()=>({status:403,ok:false})),/403/);
});

test('DXY requires all six simultaneous quotes and respects the sign of each weight',()=>{
  assert.deepEqual(components,['EUR_USD','USD_JPY','GBP_USD','USD_CAD','USD_SEK','USD_CHF']);
  const fx=[1.07,158,1.3,1.43,10.8,0.84].map(v=>new Map([[day,[v,v]]]));
  const price=()=>synthesize(fx,day,day+60000)[0].close;
  const base=price();
  assert(Math.abs(base-105.5749686575)<1e-8);
  [-.576,.136,-.119,.091,.042,.036].forEach((w,i)=>{
    const a=fx[i].get(day);a[1]=a[0]*1.01;
    assert(Math.abs(price()/base-1.01**w)<1e-10);
    a[1]=a[0];
  });
  fx[4].clear();
  assert.deepEqual(synthesize(fx,day,day+60000),[]);
});

test('DXY appends a completed UTC day across a year boundary without touching the old archive',async()=>{
  const old=[row(day)], next=[row(day+DAY,101),row(day+DAY+60000,102),row(day+DAY+120000,100),row(day+DAY+300000,103)];
  const rowsByFile=new Map([['dxy_h1.bin',old],['dxy_m5_2026.bin',old],['eurusd_m5_2027.bin',aggregate(next,300)]]);
  const info={source:DXY_SOURCE,h1:summary(old),scale:SCALE,m5Years:[2019,2026],m5Count:1};
  rowsByFile.set('dxy_m5_2019.bin',[]);
  const call=()=>extendDxy({meta:{instruments:{DXY:info}},rowsByFile,cutoff:day+2*DAY,fetchMinutes:async(t,end)=>[...old,...next].filter(r=>r.timestamp>=t&&r.timestamp<end)});
  const result=await call();
  assert.equal(result.added,2);
  assert(!result.bytes.has('dxy_m5_2026.bin'));
  assert.equal(info.m5Count,1);
  assert.deepEqual(result.instrument.m5Years,[2019,2026,2027]);
  const h=readBars(result.bytes.get('dxy_h1.bin'),SCALE,3600);
  assert.deepEqual(h,[old[0],{timestamp:day+DAY,open:101,high:103,low:100,close:103}]);
  for(const [k,v] of result.rows) rowsByFile.set(k,v);
  Object.assign(info,result.instrument);
  assert.equal((await call()).bytes.size,0);
});

test('DXY rejects a missing overlap, a partial trading day and an internal gap',()=>{
  const old=[row(day)], reference=Array.from({length:12},(_,i)=>row(day+DAY+i*300000));
  assert.throws(()=>checkTail(old,[],reference,day,day+2*DAY),/overlap/);
  assert.throws(()=>checkTail(old,[...old,reference[0]],reference,day,day+2*DAY),/coverage/);
  assert.throws(()=>checkTail(old,[...old,row(day+DAY*2)],reference,day,day+3*DAY),/coverage/);
});

test('DXY migration seed is consistent with all hourly aggregates and never restored over live updates',async()=>{
  const current={source:'HistData.com UDX/USD',h1:{first:1546390800,last:1794603600}};
  const meta={instruments:{DXY:current}};
  const options={meta,rowsByFile:new Map(),cutoff:undefined};
  const {restoreDxy}=await import('../tools/static-dxy.mjs');
  const data=new Map();
  await restoreDxy(fileURLToPath(new URL('../static/dxy/',import.meta.url)),{instruments:{}},new Map(),data);
  const all=[...data].filter(([key])=>key.startsWith('dxy_m5')).flatMap(([,v])=>v);
  const hourly=writeBars(aggregate(all,3600),SCALE,3600);
  const lastDay=Math.floor(all.at(-1).timestamp/DAY)*DAY;
  options.cutoff=lastDay+DAY;
  const source=all.filter(r=>r.timestamp>=lastDay);
  const res=await extendDxy({...options,fetchMinutes:async (t,end)=>source.filter(r=>r.timestamp>=t&&r.timestamp<end)});
  assert.equal(res.instrument.source,DXY_SOURCE);
  assert.deepEqual(res.bytes.get('dxy_h1.bin'),hourly);
  assert.equal(meta.instruments.DXY,current);
  assert.equal(res.instrument.m5Count,all.length);
});

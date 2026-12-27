import {setTimeout as delay} from 'node:timers/promises';
import {DAY} from './data.mjs';

export const components = ['EUR_USD','USD_JPY','GBP_USD','USD_CAD','USD_SEK','USD_CHF'];
const weights = [-0.576, 0.136, -0.119, 0.091, 0.042, 0.036];
export const firstDay = Date.UTC(2019, 0, 1);
const iso = t => new Date(t).toISOString();

export async function minutes(instrument, from, to, token, fetchImpl=fetch) {
  if (!token || !components.includes(instrument) || !(to>from && to-from<=3*DAY)) throw Error('Invalid DXY request');
  const url = new URL('https://api-fxpractice.oanda.com/v3/instruments/'+instrument+'/candles');
  url.search = new URLSearchParams({price:'M',granularity:'M1',from:iso(from),to:iso(to)}).toString();
  const label = instrument+' '+iso(from);
  let body;
  for (let attempt=0;attempt<7;attempt++) {
    let r;
    try {
      r=await fetchImpl(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(45000),redirect:'error'});
      if (r.ok) {body=await r.json();break;}
      await r.body?.cancel();
    } catch { /* Retry temporary connectivity or incomplete downloads. */ }
    if (r && !r.ok && r.status<500 && r.status!==429) throw Error(label+' HTTP '+r.status);
    if (attempt===6) throw Error(label+' download failed '+(r?.status??'network'));
    await delay(1000*2**attempt);
  }
  if (body.instrument!==instrument || body.granularity!=='M1' || !Array.isArray(body.candles)) throw Error(label+' invalid response');
  const out=new Map();
  for (const c of body.candles) {
    const t=Date.parse(c.time),o=+c.mid?.o,h=+c.mid?.h,l=+c.mid?.l,z=+c.mid?.c;
    if (c.complete!==true || t>=to || t<from) continue;
    if (!Number.isFinite(t) || t%60000 || out.has(t) || !(0<l && l<=Math.min(o,z) && Math.max(o,z)<=h && h<10000)) throw Error(label+' invalid M1 candle');
    out.set(t,[o,z]);
  }
  return out;
}

// Only synchronous observations: component highs and lows do not occur at the same instant.
export function synthesize(series, from, to) {
  if (series.length!==components.length) throw Error('Six DXY components required');
  const rows=[];
  for (let t=from;t<to;t+=60000) {
    let open=50.14348112,close=open, i=0;
    for (;i<weights.length;i++) {
      const pair=series[i].get(t);
      if (!pair) break;
      open*=pair[0]**weights[i]; close*=pair[1]**weights[i];
    }
    if (i!==weights.length) continue;
    if (!(open>40 && close>40 && open<200 && close<200)) throw Error('DXY out of range '+iso(t));
    rows.push({timestamp:t,open,high:Math.max(open,close),low:Math.min(open,close),close});
  }
  return rows;
}
export async function download(from,to,token) {
  const series=new Array(components.length);
  let next=0;
  async function worker(offset) {
    if (to-from>=DAY) await delay(offset*600);
    while(next<components.length) {
      const i=next++;
      series[i]=await minutes(components[i],from,to,token);
    }
  }
  await Promise.all([worker(0),worker(1),worker(2)]);
  return synthesize(series,from,to);
}

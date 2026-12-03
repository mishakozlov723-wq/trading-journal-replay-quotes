import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {readBars,summary,sha256} from './data.mjs';
// Only accept the checked-in, offline DXY snapshot. Never call a provider.
export async function restoreDxy(dir,meta,buffers,rowsByFile){
 let spec;try{spec=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8'));}catch(e){if(e.code==='ENOENT'&&!meta.instruments.DXY)return false;throw e;}
 const {instrument:i,files}=spec,ys=i.m5Years;assert(i.tier===2&&i.dp===3&&i.scale===100000&&!i.m3Years&&Array.isArray(ys)&&ys.length>=6);
 assert(ys.every((y,n)=>Number.isInteger(y)&&y>=2017&&y<2038&&(!n||y===ys[n-1]+1)));
 const names=['dxy_h1.bin',...ys.map(y=>`dxy_m5_${y}.bin`)];assert.deepEqual(Object.keys(files).sort(),[...names].sort());
 let changed=!meta.instruments.DXY,count=0;for(const name of names){const hourly=name===names[0],b=await fs.readFile(path.join(dir,name)),f=files[name],h=sha256(b);assert.equal(h,f.sha256);assert.equal(b.length,f.bytes);const rows=readBars(b,i.scale,hourly?3600:300);assert.deepEqual(summary(rows),{n:f.n,first:f.first,last:f.last});if(hourly)assert.deepEqual(summary(rows),i.h1);else{const y=+name.slice(7,11);assert(rows.every(r=>new Date(r.timestamp).getUTCFullYear()===y));count+=rows.length;} buffers.set(name,b);rowsByFile.set(name,rows);if(meta.files?.[name]?.sha256!==h)changed=true;}
 assert.equal(i.m5Count,count);assert.equal(i.m5First,files[names[1]].first);if(meta.instruments.DXY){assert(i.h1.first<=meta.instruments.DXY.h1.first&&i.h1.last>=meta.instruments.DXY.h1.last,'Refusing shorter DXY snapshot');}
 meta.instruments.DXY=i;return changed;
}

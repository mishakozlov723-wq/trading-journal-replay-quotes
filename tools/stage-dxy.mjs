import {minutes,components,firstDay,synthesize} from './dxy-source.mjs';
import {writeBars,DAY} from './data.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs/promises';
const token=process.env.OANDA_API_TOKEN?.trim();
const end=Math.floor(Date.now()/DAY)*DAY;
if (process.argv[2]==='probe') {
  for (const start of [firstDay+DAY,end-7*DAY]) {
    const rows=await minutes('USD_SEK',start,Math.min(start+3*DAY,end),token);
    if (!rows.size) throw Error('USD_SEK empty');
    console.log('USD_SEK M1 midpoint',rows.size,new Date(rows.keys().next().value).toISOString(),new Date([...rows.keys()].at(-1)).toISOString());
  }
} else {
  const year=Number(process.argv[2]);
  if (!Number.isInteger(year)||year<2019||year>new Date().getUTCFullYear()) throw Error('Invalid year');
  const dir='dxy-stage/'+year;
  await fs.mkdir(dir,{recursive:true});
  const stop=Math.min(end,Date.UTC(year+1,0,1));
  const jobs=[];
  for(let t=Date.UTC(year,0,1);t<stop;t+=3*DAY) jobs.push({from:t,to:Math.min(stop,t+3*DAY),parts:[]});
  let next=0,done=0,count=0;
  async function worker(n) {
    await delay(n*650);
    while(next<jobs.length*6) {
      const task=next++,job=jobs[Math.floor(task/6)],i=task%6;
      job.parts[i]=await minutes(components[i],job.from,job.to,token);
      if(job.parts.filter(Boolean).length===6) {
        const rows=synthesize(job.parts,job.from,job.to);
        const sizes=job.parts.map(m=>m.size);
        job.parts=null;
        const path=dir+'/'+new Date(job.from).toISOString().slice(0,10);
        if(rows.length) await fs.writeFile(path+'.bin',writeBars(rows,100000,60));
        await fs.writeFile(path+'.json',JSON.stringify({from:job.from,to:job.to,sizes,n:rows.length}));
        count+=rows.length;
        if(++done%20===0) console.log(year,done,'of',jobs.length,'chunks',count,'minutes');
      }
    }
  }
  await Promise.all([0,1,2].map(worker));
  console.log(year,done,'chunks',count,'DXY minutes');
}

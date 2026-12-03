import urllib.request as u,lzma,struct,concurrent.futures,datetime as dt,math,os,csv,email.utils,time
D=['2026-11-30','2026-12-01','2026-12-02']
def check(d):
 day=dt.date.fromisoformat(d);url=f'https://datafeed.dukascopy.com/datafeed/DOLLARIDXUSD/{day.year}/{day.month-1:02}/{day.day:02}/BID_candles_min_1.bi5'
 time.sleep(8)
 for attempt in range(2):
  try:
   with u.urlopen(url,timeout=30) as r: data=lzma.decompress(r.read()); lm=r.headers.get('Last-Modified','unknown')
   break
  except Exception as e:
   if attempt==1: raise
   delay=getattr(e,"headers",{}).get("Retry-After","60"); delay=int(delay) if delay.isdigit() else 90
   if delay>120: raise
   time.sleep(max(60,delay))
 rows=list(struct.iter_unpack('>5If',data));assert len(rows)==1440 and all(row[0]==i*60 and math.isfinite(row[-1]) and row[-1]>=0 for i,row in enumerate(rows));active=[x for x in rows if x[-1]>0];assert active and all(lo<=min(o,c)<=max(o,c)<=hi for s,o,c,lo,hi,v in active)
 scale=next(k for k in [1,10,100,1000,10000,100000,1000000] if 50<active[0][1]/k<200);t=int(dt.datetime.combine(day,dt.time(),dt.timezone.utc).timestamp());print(d,'active',len(active),'raw scale',scale,'price',active[0][1]/scale,'first/last minute UTC',active[0][0]//60,active[-1][0]//60,'last-modified',lm,flush=True);return [[(t+s)*1000,o/scale,h/scale,l/scale,c/scale,v] for s,o,c,l,h,v in active]
with concurrent.futures.ThreadPoolExecutor(1) as p: days=list(p.map(check,D))
os.makedirs('sample',exist_ok=True)
with open('sample/DXY_m1.csv','w',newline='') as f:
 w=csv.writer(f);w.writerow('timestamp open high low close volume'.split());w.writerows(row for day in days[-3:] for row in day)

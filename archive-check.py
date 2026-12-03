import urllib.request as u, lzma,struct,concurrent.futures,datetime as dt
D=['2025-12-02','2026-11-30','2026-12-01','2026-12-02']
def check(d):
 day=dt.date.fromisoformat(d);url=f'https://datafeed.dukascopy.com/datafeed/DOLLARIDXUSD/{day.year}/{day.month-1:02}/{day.day:02}/BID_candles_min_1.bi5'
 try:
  with u.urlopen(url,timeout=35) as r: data=lzma.decompress(r.read())
  rows=list(struct.iter_unpack('>5If',data));active=[x for x in rows if x[-1]>0];assert active and all(0<=s<86400 and s%60==0 and lo<=min(o,c)<=max(o,c)<=hi for s,o,c,lo,hi,v in active);assert all(a[0]<b[0] for a,b in zip(rows,rows[1:]));print(d,len(rows),len(active),'UTC seconds',active[0][0],active[-1][0],flush=True);return True
 except Exception as e: print(d,type(e).__name__,str(e)[:90],flush=True);return False
with concurrent.futures.ThreadPoolExecutor(3) as p: ok=list(p.map(check,D))
raise SystemExit(0 if all(ok) else 1)

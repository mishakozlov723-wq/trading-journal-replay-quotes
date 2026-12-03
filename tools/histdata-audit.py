"""Download official UDXUSD files to an isolated cache, never publish."""
import sys, requests, zipfile, io, re, pathlib, csv, datetime as dt, math, time
from html.parser import HTMLParser
class Form(HTMLParser):
    active=False
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='form': self.active=a.get('id')=='file_down'
        if self.active and tag=='input' and 'name' in a: self.data[a['name']]=a.get('value','')
    def handle_endtag(self,tag):
        if tag=='form': self.active=False
cache=pathlib.Path('.dxy-days/histdata');cache.mkdir(exist_ok=True,parents=True)
for period in sys.argv[1:]:
    assert re.fullmatch(r'20\d\d(?:/(?:[1-9]|1[012]))?',period)
    dest=cache/(period.replace('/','-')+'.zip');raw=dest.read_bytes() if dest.exists() else None
    if raw is None:
        url='https://www.histdata.com/download-free-forex-historical-data/?/ascii/1-minute-bar-quotes/udxusd/'+period
        with requests.Session() as session:
            page=session.get(url,timeout=30);page.raise_for_status();f=Form();f.data={};f.feed(page.text)
            assert f.data.get('fxpair')=='UDXUSD' and f.data.get('timeframe')=='M1' and f.data.get('tk') and f.data.get('date')==period[:4],f'Wrong form: {period}'
            res=session.post('https://www.histdata.com/get.php',data=f.data,headers={'Referer':url},timeout=60);res.raise_for_status();raw=res.content
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        files=[n for n in z.namelist() if re.fullmatch(r'(?:.*/)?DAT_ASCII_UDXUSD_M1_\d+\.csv',n,re.I)];assert files,z.namelist();seen={};conflicts=set();dups=0;back=0;last=None;count=0;months=set();maxgap=dt.timedelta(0)
        for name in sorted(files):
            with z.open(name) as b:
                for stamp,o,h,l,c,v in csv.reader(io.TextIOWrapper(b,encoding='utf-8-sig'),delimiter=';'):
                    t=dt.datetime.strptime(stamp,'%Y%m%d %H%M%S');o,h,l,c=map(float,(o,h,l,c));assert 40<l<=min(o,c)<=max(o,c)<=h<200 and t.second==0 and t.year==int(period[:4]),(name,stamp,last,o,h,l,c)
                    if '/' in period: assert t.month==int(period.split('/')[1])
                    vals=(o,h,l,c)
                    if t in seen:
                        dups+=1
                        if seen[t]!=vals: conflicts.add(t)
                    seen[t]=vals
                    if last and t<last: back+=1
                    if last: maxgap=max(maxgap,t-last)
                    else: first=t
                    months.add(t.month);last=t;count+=1
        assert count and ('/' in period or len(months)==12)
    if not dest.exists(): tmp=dest.with_suffix('.tmp');tmp.write_bytes(raw);tmp.replace(dest)
    print(period,count,'minutes; UTC:',first+dt.timedelta(hours=5),last+dt.timedelta(hours=5),'max gap:',maxgap,'reversals:',back,'duplicates:',dups,'conflicts:',len(conflicts), 'first conflict:',min(conflicts) if conflicts else None,flush=True);time.sleep(1)

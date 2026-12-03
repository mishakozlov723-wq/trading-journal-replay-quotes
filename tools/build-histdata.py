"""Build offline BID candles from audited local HistData ZIPs; timestamps fixed EST -> UTC."""
import csv,datetime as dt,decimal,hashlib,io,json,pathlib,re,struct,zipfile,calendar
root=pathlib.Path('.dxy-days/histdata'); out=pathlib.Path('static/dxy'); out.mkdir(parents=True,exist_ok=True); slots={300:{},3600:{}};files={};scale=100000;prev=None;count=dups=0
for p in sorted(root.glob('*.zip'),key=lambda p:tuple(map(int,p.stem.split('-')))):
    seen={}
    with zipfile.ZipFile(p) as z:
        for name in sorted(z.namelist()):
            if not re.fullmatch(r'(?:.*/)?DAT_ASCII_UDXUSD_M1_\d+\.csv',name,re.I):continue
            with z.open(name) as stream:
                for stamp,*prices,vol in csv.reader(io.TextIOWrapper(stream,encoding='utf-8-sig'),delimiter=';'):
                    vals=[decimal.Decimal(x)*scale for x in prices];assert all(x==int(x) for x in vals);v=tuple(map(int,vals));o,h,l,c=v;assert 40*scale<l<=min(o,c)<=max(o,c)<=h<200*scale
                    if stamp in seen: assert seen[stamp]==v;dups+=1
                    seen[stamp]=v
    assert seen
    for stamp,(o,h,l,c) in sorted(seen.items()):
        t=calendar.timegm(dt.datetime.strptime(stamp,'%Y%m%d %H%M%S').timetuple())+5*3600;assert t%60==0 and (prev is None or prev<t<prev+5*86400);prev=t;count+=1
        for sec,bars in slots.items():
            key=t-t%sec
            if key not in bars:bars[key]=[o,h,l,c]
            else:b=bars[key];b[1]=max(h,b[1]);b[2]=min(l,b[2]);b[3]=c

def save(name,items):
    rows=[(t,*v) for t,v in items];n=len(rows);b=bytearray(struct.pack('<4i',n,scale,0,0));
    for col in zip(*rows):b.extend(struct.pack('<%di'%n,*col))
    (out/name).write_bytes(b);files[name]=dict(n=n,first=rows[0][0],last=rows[-1][0],bytes=len(b),sha256=hashlib.sha256(b).hexdigest());return {k:files[name][k] for k in ('n','first','last')}
h1=save('dxy_h1.bin',slots[3600].items());years={}
for t,v in slots[300].items():years.setdefault(dt.datetime.fromtimestamp(t,dt.timezone.utc).year,[]).append((t,v))
for y,items in years.items():save(f'dxy_m5_{y}.bin',items)
i=dict(tier=2,dp=3,scale=scale,source='HistData.com UDX/USD M1 BID (static; fixed EST converted to UTC)',h1=h1,m5First=next(iter(slots[300])),m5Count=len(slots[300]),m5Years=list(years));(out/'manifest.json').write_text(json.dumps(dict(instrument=i,files=files),indent=2));print('Unique M1',count,'identical duplicates removed',dups,i)

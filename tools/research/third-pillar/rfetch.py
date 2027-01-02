import urllib.request,zipfile,io,sys,datetime as D,time
from concurrent.futures import ThreadPoolExecutor
B="https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/futures/um/daily/klines"
def g(a):
    s,i,d=a; u=f"{B}/{s}/{i}/{s}-{i}-{d}.zip"
    for k in range(6):
        try: b=urllib.request.urlopen(u,timeout=40).read(); z=zipfile.ZipFile(io.BytesIO(b)); return (s,i,d,"\n".join(l for l in z.read(z.namelist()[0]).decode().splitlines() if l[:1].isdigit()))
        except urllib.error.HTTPError as e:
            if e.code==404: return (s,i,d,None)
        except Exception: pass
        time.sleep(.5*2**k)
    return (s,i,d,None)
S=["XAUUSDT","QQQUSDT","SPYUSDT","NVDAUSDT","TSLAUSDT","GOOGLUSDT"]
dec=[(D.date(2026,12,1)+D.timedelta(k)).isoformat() for k in range(33)]
J=[(s,"1h",d) for s in S for d in dec]+[(s,"1m",d) for s in S for d in dec[20:]]
R=list(ThreadPoolExecutor(24).map(g,J)); mis=[r[:3] for r in R if r[3] is None]
for s in S:
    for i in("1h","1m"): open(f"rwa/{s}_{i}.csv","w").write("\n".join(r[3] for r in R if r[0]==s and r[1]==i and r[3]))
print("missing",sorted({m[2] for m in mis}),len(mis))

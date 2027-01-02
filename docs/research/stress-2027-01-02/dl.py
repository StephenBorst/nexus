import re,io,os,sys,zipfile,ssl,urllib.request,concurrent.futures as cf,datetime as dt
B="https://s3-ap-northeast-1.amazonaws.com/data.binance.vision"; OUT=sys.argv[1]
def get(u):
    for a in range(6):
        try: return urllib.request.urlopen(u,timeout=90).read()
        except urllib.error.HTTPError as e:
            if e.code==404: return None
        except Exception: pass
    raise RuntimeError(u)
def ls(p):
    t=get(f"{B}?prefix={p}&delimiter=/").decode(); assert "<IsTruncated>true" not in t or "daily" in p; k=re.findall(r"<Key>([^<]+)</Key>",t)
    while "<IsTruncated>true" in t:
        t=get(f"{B}?prefix={p}&delimiter=/&marker={k[-1]}").decode(); k+=re.findall(r"<Key>([^<]+)</Key>",t)
    return [x for x in k if x.endswith(".zip")]
def rows(k):
    b=get(f"{B}/{k}"); z=zipfile.ZipFile(io.BytesIO(b)); return [l for l in z.read(z.namelist()[0]).decode().splitlines() if l[:1].isdigit()]
def save(name,keys):
    with cf.ThreadPoolExecutor(24) as ex: parts=list(ex.map(rows,sorted(keys)))
    L=[l for p in parts for l in p]; open(f"{OUT}/{name}.csv","w").write("\n".join(L)); print(name,len(keys),"files",len(L),"rows",keys[0][-28:],keys[-1][-28:],flush=True)
for s in ("BTC","ETH","SOL"):
    m=ls(f"data/futures/um/monthly/klines/{s}USDT/5m/"); last=max(re.search(r"(\d{4}-\d\d)\.zip",k)[1] for k in m)
    d=[k for k in ls(f"data/futures/um/daily/klines/{s}USDT/5m/") if re.search(r"(\d{4}-\d\d)-\d\d\.zip",k)[1]>last]
    save(f"{s}_perp5m",m+d); save(f"{s}_fund",ls(f"data/futures/um/monthly/fundingRate/{s}USDT/"))
    m=[k for k in ls(f"data/spot/monthly/klines/{s}USDT/5m/") if re.search(r"(\d{4}-\d\d)\.zip",k)[1]<=("2020-12" if s=="SOL" else "2020-02")]
    save(f"{s}_spot5m",m)

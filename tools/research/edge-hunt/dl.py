import asyncio,aiohttp,json,re,os,sys,io,zipfile,time,ssl
B="https://s3-ap-northeast-1.amazonaws.com/data.binance.vision"
kind=sys.argv[1]; symsf=sys.argv[2]; conc=int(sys.argv[3]) if len(sys.argv)>3 else 64
syms=json.load(open(symsf))
P={"k1d":lambda s:f"data/futures/um/monthly/klines/{s}/1d/","fund":lambda s:f"data/futures/um/monthly/fundingRate/{s}/","k1h":lambda s:f"data/futures/um/monthly/klines/{s}/1h/","metrics":lambda s:f"data/futures/um/daily/metrics/{s}/","spot1d":lambda s:f"data/spot/monthly/klines/{s}/1d/","spot1h":lambda s:f"data/spot/monthly/klines/{s}/1h/"}[kind]
os.makedirs(f"raw/{kind}",exist_ok=True)
ctx=ssl.create_default_context(cafile="/root/.ccr/ca-bundle.crt")
bad=[];cnt=[0]
async def get(ses,url,params=None):
    for a in range(6):
        try:
            async with ses.get(url,params=params,timeout=aiohttp.ClientTimeout(total=90)) as r:
                if r.status==200: return await r.read()
                if r.status==404: return None
        except Exception as e: pass
        await asyncio.sleep(0.5*2**a)
    raise RuntimeError(url)
async def one(ses,sem,s):
    out=f"raw/{kind}/{s}.csv"
    if os.path.exists(out): return
    keys=[];m=""
    while True:
        async with sem: t=(await get(ses,B,{"prefix":P(s),"marker":m,"delimiter":"/"})).decode()
        k=re.findall(r"<Key>([^<]+)</Key>",t); keys+=k
        if "<IsTruncated>true" not in t: break
        m=k[-1]
    keys=[k for k in keys if k.endswith(".zip")]
    async def g(k):
        async with sem: b=await get(ses,f"{B}/{k}")
        cnt[0]+=1
        z=zipfile.ZipFile(io.BytesIO(b)); return z.read(z.namelist()[0]).decode()
    try: parts=await asyncio.gather(*[g(k) for k in keys])
    except Exception as e: bad.append((s,str(e)[:100])); return
    if kind=="metrics":
        # keep one row per hour
        rows=[]
        for p in parts:
            for l in p.splitlines():
                if l[:2]=="20" and l[14:16]=="00": rows.append(l)
        txt="\n".join(rows)
    else: txt="\n".join(l for p in parts for l in p.splitlines() if l[:1].isdigit())
    open(out+".t","w").write(txt); os.rename(out+".t",out)
async def main():
    sem=asyncio.Semaphore(conc); t=time.time()
    async with aiohttp.ClientSession(trust_env=True,connector=aiohttp.TCPConnector(limit=conc,ssl=ctx)) as ses:
        it=iter(syms)
        async def w():
            for s in it: await one(ses,sem,s)
        await asyncio.gather(*[w() for _ in range(24)])
    print(kind,cnt[0],"files",round(time.time()-t),"s bad",bad)
asyncio.run(main())

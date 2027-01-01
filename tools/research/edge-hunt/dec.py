import sys,asyncio,aiohttp,ssl,io,zipfile,json; sys.path.insert(0,"scr")
from common import *
B="https://s3-ap-northeast-1.amazonaws.com/data.binance.vision"
S=[s for s in cols if pd.notna(c[s].iloc[-1]) and (RK[s].iloc[-45:]<=120).any()]
async def main():
    ctx=ssl.create_default_context(cafile="/root/.ccr/ca-bundle.crt"); sem=asyncio.Semaphore(80); rows=[]
    async with aiohttp.ClientSession(trust_env=True,connector=aiohttp.TCPConnector(limit=80,ssl=ctx)) as ses:
        async def g(s,d):
            u=f"{B}/data/futures/um/daily/klines/{s}/1d/{s}-1d-2026-12-{d:02d}.zip"
            async with sem:
                for a in range(5):
                    try:
                        async with ses.get(u) as r:
                            if r.status==404: return
                            z=zipfile.ZipFile(io.BytesIO(await r.read())); l=z.read(z.namelist()[0]).decode().splitlines()[-1].split(","); rows.append((s,d,float(l[4]),float(l[7]),float(l[10]))); return
                    except Exception: await asyncio.sleep(1)
        await asyncio.gather(*[g(s,d) for s in S for d in range(1,32)])
    pickle.dump(rows,open("dec.pkl","wb")); print(len(S),len(rows))
asyncio.run(main())

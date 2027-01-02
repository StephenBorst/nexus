from p1 import *
import p1,urllib.request,zipfile,io,time
from concurrent.futures import ThreadPoolExecutor
B="https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/futures/um/daily/klines"
def g(a):
    s,d=a
    for k in range(6):
        try:
            z=zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(f"{B}/{s}/1d/{s}-1d-{d}.zip",timeout=40).read())); l=[x for x in z.read(z.namelist()[0]).decode().splitlines() if x[:1].isdigit()][0].split(","); return s,d,float(l[4]),float(l[7])
        except urllib.error.HTTPError as e:
            if e.code==404: return s,d,None,None
        except Exception: pass
        time.sleep(.5*2**k)
    return s,d,None,None
days=pd.date_range("2026-12-01","2026-12-31"); al=ORD
rows=list(ThreadPoolExecutor(32).map(g,[(s,d.strftime("%Y-%m-%d")) for s in al for d in days]))
ix=dates.append(days); C=c.reindex(ix); Q=qv.reindex(ix); Fm=f.reindex(ix)
for s,d,x,v in rows:
    if x and v: C.at[pd.Timestamp(d),s]=x; Q.at[pd.Timestamp(d),s]=v
for s in al:
    try: x=pd.read_csv(f"raw/fund/{s}.csv",header=None)
    except Exception: continue
    t=pd.to_datetime(x[0],unit="ms"); z=x[2].astype(float).groupby((t-pd.Timedelta(minutes=5)).dt.floor("D").values).sum(); z=z[z.index>="2026-12-01"]; Fm.loc[Fm.index.intersection(z.index),s]=z.reindex(Fm.index.intersection(z.index)).values
print("days missing",sum(r[2] is None for r in rows),"dec funding cells",int(Fm.loc["2026-12-01":,al].notna().sum().sum()))
RR=C/C.shift(1)-1; n=C.notna().cumsum(); mv2=Q.rolling(30,min_periods=20).median().where((n>=60)&C.notna())
p1.dates=ix; p1.T=len(ix); p1.R=RR; p1.rr_=np.nan_to_num(RR.values); p1.ff=Fm.fillna(0).values; p1.F7=Fm.rolling(7,min_periods=5).mean()*365
for L in LB: p1.RET[L]=C/C.shift(L)-1; p1.SD[L]=RR.rolling(L,min_periods=max(5,int(L*.7))).std()
p1.BETA=pd.DataFrame(0,index=ix,columns=cols)
p1.UN["ord"]=(mv2[ORD].reindex(columns=cols).rank(axis=1,ascending=False)<=N)
for fa,L,h in(("B",14,7),("A",14,7),("C",14,7),("A",30,3)):
    r=run(fa,L,h); d=r["s"]["2026-12-01":"2026-12-31"]; chk=r["s"]["2025-01-01":"2026-11-30"]; cn=r["coin"]["2026-12-01":].sum().sort_values()
    print(fa,L,h,"Dec net %.1f%% of the book, %d of %d days up | check, 2025-Nov 26 SR %.2f"%(d.sum()*100,(d>0).sum(),len(d),sr(chk)),"best",[(k[:-4],round(v*100,1)) for k,v in cn[::-1][:3].items()],"worst",[(k[:-4],round(v*100,1)) for k,v in cn[:3].items()])
r=run("B",14,7)
S=(p1.RET[14]/p1.SD[14]).where(p1.UN["ord"]).loc["2026-12-31"].dropna().sort_values(); print("today's ranking, top",[x[:-4] for x in S.index[::-1][:3]],"bottom",[x[:-4] for x in S.index[:3]])
for fa in "ABC":
    for h in(7,):
        x=run(fa,14,h)["s"]["2025-01-01":"2026-12-31"]; p,ci=boot(x); print(f"with December: {fa} 14/{h} {x.mean()*36500:.1f}%/yr SR {sr(x):.2f} p {p:.3f} ci {ci[0]*100:.0f}..{ci[1]*100:.0f} 2026 {x['2026'].mean()*36500:.1f}")

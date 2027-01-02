import pandas as pd,numpy as np,json,glob,warnings; warnings.filterwarnings("ignore")
NY="America/New_York"; BM={"XAU":"XAUUSDT","NAS100":"QQQUSDT","SPX500":"SPYUSDT","NVDA":"NVDAUSDT","TSLA":"TSLAUSDT","GOOGL":"GOOGLUSDT"}
O=json.load(open("rwa/orderly.json"))
def kl(s,i="1h"):
    fs=[f"rwa/{s}_{i}.csv"]+([f"eh/raw/k1h/{s}.csv"] if i=="1h" else [])
    d=pd.concat([pd.read_csv(f,header=None) for f in fs]); d.index=pd.to_datetime(d[0],unit="ms",utc=True); return d[~d.index.duplicated()].sort_index()
K={k:kl(v) for k,v in BM.items()}
FU={k:(lambda x:pd.Series(x[2].astype(float).values,index=pd.to_datetime(x[0],unit="ms",utc=True)))(pd.read_csv(f"eh/raw/fund/{v}.csv",header=None)) for k,v in BM.items()}
# ---- logger readings today
L=pd.DataFrame([json.loads(l) for f in glob.glob("books/*.jsonl") for l in open(f)]); L=L[L.ok==True]
BK={}
print("LOGGER today (Sat), in+out cost bps before fees: n",len(L)//6,L.ts.min()[:16],L.ts.max()[:16])
for s,g in L.groupby("symbol"):
    c=pd.DataFrame(list(g.cost_bps)).astype(float); k=s.split("_")[1]; BK[k]=c["5000"].median()
    print(f"  {k:7s} $1k {c['1000'].median():5.1f} $5k {c['5000'].median():5.1f} ({c['5000'].min():.1f}-{c['5000'].max():.1f}) $10k {c['10000'].median():5.1f} too thin@5k {c['5000'].isna().sum()} | bar {g.bar_bps.iloc[0]} over bar {100*(c['5000']>g.bar_bps.iloc[0]).mean():.0f}%")
# ---- tape: effective spread
print("\nTAPE vs Binance 1m, buyers paid minus sellers got (bps) = in+out cost; by session")
def sess(t):
    n=t.tz_convert(NY); m=n.hour*60+n.minute; d=n.dayofweek
    if d==5 or (d==4 and m>=1020) or (d==6 and m<1080): return "weekend"
    hol=n.strftime("%m-%d") in("12-25","01-01")
    return "us_hours" if d<5 and 570<=m<960 and not hol else "overnight"
for k,v in BM.items():
    m=kl(v,"1m"); mid=(m[1].astype(float)+m[4].astype(float))/2; t=pd.DataFrame(O[k]["tr"],columns=["t","side","p","q"]); t.index=pd.to_datetime(t.t,unit="ms",utc=True); t["ref"]=mid.reindex(t.index.floor("min")).values; t=t.dropna()
    t["b"]=np.log(t.p/t.ref)*1e4; t["x"]=np.where(t.side=="BUY",1.,-1.); t["s"]=[sess(i) for i in t.index]; t["d"]=t.index.floor("4h"); line=f"  {k:7s} "
    for s in("us_hours","overnight","weekend"):
        g=t[t.s==s]
        if len(g)<20: line+=f"| {s} n={len(g)} - "; continue
        xb=g.b-g.groupby("d").b.transform("mean"); xx=g.x-g.groupby("d").x.transform("mean"); beta=(xb*xx).sum()/(xx**2).sum(); rs=np.random.default_rng(1); ds=g.d.unique(); bs=[]
        for _ in range(500):
            w=pd.Series(rs.choice(ds,len(ds))).value_counts().reindex(g.d).fillna(0).values; q=(w*xx**2).sum(); bs.append(2*(w*xb*xx).sum()/q if q else np.nan)
        line+=f"| {s} n={len(g)} med${(g.p*g.q).median():.0f} {2*beta:.1f} ({np.nanpercentile(bs,5):.1f} to {np.nanpercentile(bs,95):.1f}) "
    print(line)
# ---- hourly activity + stray
print("\nORDERLY HOURLY since",pd.to_datetime(O["XAU"]["o"][0][0],unit="s").date(),": hours with a trade, median $ a day; stray = |Orderly/HL - its own 7-day median|, hours that traded")
for k in BM:
    o=pd.DataFrame(O[k]["o"],columns=["t","o","c","v"]).set_index("t"); o.index=pd.to_datetime(o.index,unit="s",utc=True); o=o[~o.index.duplicated()]; h=pd.DataFrame(O[k]["hl"],columns=["t","o","c","v"]).set_index("t"); h.index=pd.to_datetime(h.index,unit="s",utc=True)
    w=pd.Series([sess(i) for i in o.index],index=o.index); usd=o.v*o.c; day=usd.groupby(o.index.tz_convert(NY).date).sum(); dw=pd.Series([pd.Timestamp(d).dayofweek>=5 for d in day.index],index=day.index)
    b=np.log(o.c/h.c.reindex(o.index))*1e4; dv=(b-b.rolling(168,min_periods=72).median()).abs().where(o.v>0)
    bi=K[k][4].astype(float).reindex(o.index); b2=np.log(bi/h.c.reindex(o.index))*1e4; dv2=(b2-b2.rolling(168,min_periods=72).median()).abs()
    we=w=="weekend"
    print(f"  {k:7s} traded hours us {100*(o.v[w=='us_hours']>0).mean():.0f}% night {100*(o.v[w=='overnight']>0).mean():.0f}% wkend {100*(o.v[we]>0).mean():.0f}% | $/day wkday {day[~dw].median():,.0f} wkend {day[dw].median():,.0f} | stray wkday med {dv[~we].median():.1f} p90 {dv[~we].quantile(.9):.1f}, wkend med {dv[we].median():.1f} p90 {dv[we].quantile(.9):.1f} | Binance-HL wkend med {dv2[we].median():.1f} p90 {dv2[we].quantile(.9):.1f}")
# ---- weekend trades
print("\nWEEKEND TEST"); ROW=[]
for k in BM:
    d=K[k]; op=d[1].astype(float); ix=d.index.tz_convert(NY); px=pd.Series(op.values,index=ix)
    fh=17 if k in("XAU","NAS100","SPX500") else 16
    for fr in sorted({x.date() for x in ix if x.dayofweek==4}):
        at=lambda dd,hh: px.get(pd.Timestamp(fr).tz_localize(NY)+pd.DateOffset(days=dd,hours=hh))
        f,su,m9,m10=at(0,fh),at(2,17),at(3,9),at(3,10)
        if None in(f,su,m9,m10): continue
        ts=lambda dd,hh:(pd.Timestamp(fr).tz_localize(NY)+pd.DateOffset(days=dd,hours=hh)).tz_convert("UTC")
        fu=FU[k][(FU[k].index>ts(2,17))&(FU[k].index<=ts(3,10)+pd.Timedelta("1min"))].sum()
        ROW.append((k,pd.Timestamp(fr),np.log(su/f)*1e4,np.log(m10/su)*1e4,np.log(m9/f)*1e4,np.log(m10/m9)*1e4,fu*1e4))
W=pd.DataFrame(ROW,columns=["k","w","d1","r1","d2","r2","fu"]); W["bk"]=W.k.map(BK)
print("weekends",W.w.nunique(),"from",W.w.min().date(),"market-weekends",len(W)); print(W.groupby("k").agg(n=("d1","size"),abs_wkend_move=("d1",lambda x:x.abs().median()),p90=("d1",lambda x:x.abs().quantile(.9))).round(0).to_string())
def test(W,dc,rc,th,hedf,mult=1):
    x=W[W[dc].abs()>=th].copy(); s=-np.sign(x[dc]); x["g"]=s*x[rc]; x["n"]=x.g-mult*(5+x.bk)-(s*x.fu if hedf else 0); return x
rs=np.random.default_rng(5)
for nm,dc,rc,hf in(("W1 Sun17->Mon10","d1","r1",True),("W2 Mon9->Mon10","d2","r2",False)):
    for th in(25,50,100):
        x=test(W,dc,rc,th,hf); g=x.groupby("w").n.agg(["sum","size"]); a=g.values; bs=[]
        for _ in range(5000): q=a[rs.integers(0,len(a),len(a))].sum(0); bs.append(q[0]/q[1])
        mu=x.n.mean(); p=np.mean(np.array(bs)-mu>=mu); wk=sorted(W.w.unique()); mid=wk[len(wk)//2]
        print(f"  {nm} >= {th}bps{'*' if th==50 else ' '}: trades {len(x)} on {len(g)} weekends, gross {x.g.mean():6.1f} net {mu:6.1f} bps (95% {np.percentile(bs,2.5):.0f} to {np.percentile(bs,97.5):.0f}) p {p:.3f} win {100*(x.n>0).mean():.0f}% | halves {x.n[x.w<mid].mean():.0f} {x.n[x.w>=mid].mean():.0f} | 2x {test(W,dc,rc,th,hf,2).n.mean():.0f} | "+" ".join(f"{k}:{v:.0f}" for k,v in x.groupby('k').n.mean().items()))
W["ok"]=1; print("corr weekend move vs Sun17->Mon10: %.2f ; move to Mon9 vs next hour: %.2f"%(W.d1.corr(W.r1),W.d2.corr(W.r2)))

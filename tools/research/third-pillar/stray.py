import re
src=open("wk.py").read().split("# ---- weekend trades")[0]; src=src.split("# ---- tape")[0]+src[src.index("def sess"):src.index("for k,v in BM.items():\n    m=kl")]
exec(src)
for k in BM:
    o=pd.DataFrame(O[k]["o"],columns=["t","o","c","v"]).set_index("t"); o.index=pd.to_datetime(o.index,unit="s",utc=True); o=o[~o.index.duplicated()]
    h=pd.DataFrame(O[k]["hl"],columns=["t","o","c","v"]).set_index("t"); h.index=pd.to_datetime(h.index,unit="s",utc=True)
    b=np.log(o.c/h.c.reindex(o.index))*1e4; b=b-b.rolling(168,min_periods=72).median(); n=o.index.tz_convert(NY); w=np.array([sess(i)=="weekend" for i in o.index]); tr=(o.v>0).values
    T=[]; last=None
    wkid=pd.Series([(i-pd.Timedelta(days=(i.dayofweek-4)%7)).date() for i in n],index=o.index)
    for wk,g in b[w&tr].groupby(wkid[w&tr]):
        big=g[g.abs()>=25]
        if not len(big): continue
        t0=big.index[0]; fri=pd.Timestamp(wk).tz_localize(NY); end=(fri+pd.DateOffset(days=3,hours=10)).tz_convert("UTC")
        if end not in o.index or t0+pd.Timedelta("1h") not in o.index: continue
        # trade the next hour that prints on Orderly, out Mon 10:00
        nx=[t for t in o.index[(o.index>t0)&(o.index<end)] if o.v[t]>0]
        if not nx: continue
        e=nx[0]; s=-np.sign(b[t0]); oo=s*np.log(o.o[end]/o.c[e])*1e4; hh=s*np.log(h.o[end]/h.c[e])*1e4
        T.append((str(wk),round(b[t0]),round(b[e]),round(oo),round(hh),round(oo-hh),round(o.v[e]*o.c[e])))
    wks=wkid[w&tr].nunique(); cost=5+BK[k]
    print(f"{k}: weekends with a 25+ bps stray in a traded hour {len(T)} of {wks}; $ traded in stray hours, median {np.median((o.v*o.c)[(w&tr)&(b.abs()>=25).values]) if ((w&tr)&(b.abs()>=25).values).any() else 0:.0f}; Orderly leg alone net {np.mean([x[3] for x in T])-cost if T else 0:.0f} bps; hedged on HL net of ~{cost+6:.0f}bps {np.mean([x[5] for x in T])-cost-6 if T else 0:.0f} bps")
    for x in T: print("    ",x)

import pandas as pd,numpy as np,os,json,pickle
C={};QV={};TB={};F={}
for f in sorted(os.listdir("raw/k1d")):
    s=f[:-4]
    try: d=pd.read_csv(f"raw/k1d/{f}",header=None)
    except pd.errors.EmptyDataError: continue
    d=d.drop_duplicates(0); ix=pd.to_datetime(d[0],unit="ms").dt.floor("D")
    d.index=ix; d=d[~d.index.duplicated()]
    d=d[d[7]>0]   # no trades = halted
    C[s]=d[4].astype(float);QV[s]=d[7].astype(float);TB[s]=d[10].astype(float)
    try:
        x=pd.read_csv(f"raw/fund/{f}",header=None); t=pd.to_datetime(x[0],unit="ms")
        # a payment at 00:00 belongs to the day before (held into it); within day otherwise
        day=(t-pd.Timedelta(minutes=5)).dt.floor("D"); F[s]=x[2].astype(float).groupby(day.values).sum()
    except pd.errors.EmptyDataError: pass
ix=pd.date_range("2019-09-01","2026-11-30")
P={k:pd.DataFrame(v).reindex(ix) for k,v in dict(C=C,QV=QV,TB=TB,F=F).items()}
P["F"]=P["F"].reindex(columns=P["C"].columns)
pickle.dump(P,open("panel.pkl","wb"))
c=P["C"];print(c.shape, "listed",c.notna().any().sum(),"dead by Nov 30",(c.iloc[-3:].isna().all()&c.notna().any()).sum())
n=c.notna().cumsum(); mv=P["QV"].rolling(30,min_periods=20).median().where((n>=60)&c.notna())
rk=mv.rank(axis=1,ascending=False)
ev=rk.le(70).any(); print(ev.sum()); first=c.apply(lambda s:s.first_valid_index())
new=first[(first>"2025-06-01")]; print("post mid-2025 listings with rank<=70 ever:",[s[:-4] for s in new.index if ev[s]])
print("all others ever<=70:",[s[:-4] for s in c.columns if ev[s] and s not in new.index])
print("funding missing share in top50:", (P['F'].isna()&rk.le(50)).sum().sum()/rk.le(50).sum().sum())

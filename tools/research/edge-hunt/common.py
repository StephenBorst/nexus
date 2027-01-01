import pandas as pd,numpy as np,pickle,warnings; warnings.filterwarnings("ignore")
P=pickle.load(open("panel.pkl","rb")); c,qv,tb,f=P["C"],P["QV"],P["TB"],P["F"]
first=c.apply(lambda s:s.first_valid_index())
wk=qv.index.day_of_week>=5; rr=qv[wk].median()/qv[~wk].median()
NAMED={"PAXGUSDT","XAUTUSDT","DEFIUSDT","FOOTBALLUSDT","BLUEBIRDUSDT","BTCDOMUSDT","USDCUSDT"}
EXC=[s for s in c.columns if (first[s]>pd.Timestamp("2025-06-01") and rr[s]<0.45) or s in NAMED]
cols=[s for s in c.columns if s not in EXC]
c,qv,tb,f=[x[cols] for x in (c,qv,tb,f)]
dates=c.index; R=c/c.shift(1)-1
n=c.notna().cumsum(); mv=qv.rolling(30,min_periods=20).median().where((n>=60)&c.notna())
RK=mv.rank(axis=1,ascending=False)
V=R.rolling(30,min_periods=20).std()
MAJ=["BTCUSDT","ETHUSDT","SOLUSDT"]; COST=pd.Series(10e-4,index=cols); COST[MAJ]=3.5e-4
b=R["BTCUSDT"]; BETA=(R.rolling(60,min_periods=40).cov(b)).div(b.rolling(60,min_periods=40).var(),axis=0)
ERAS=[("to 2021","2019-01-01","2021-12-31"),("2022-24","2022-01-01","2024-12-31"),("2025-26","2025-01-01","2026-11-30")]
def boot(x,B=10000,L=30,seed=7):
    x=np.asarray(x,float); N=len(x); k=int(np.ceil(N/L)); g=np.random.default_rng(seed)
    cs=np.concatenate([[0],np.cumsum(np.concatenate([x,x[:L]]))]); bl=cs[L:]-cs[:-L]; bl=bl[:N]
    m=bl[g.integers(0,N,(B,k))].sum(1)/(k*L); mu=x.mean()
    return (np.mean(m-mu>=mu)+1/B, np.percentile(m,[2.5,97.5])*365)
def stats(x):
    x=x.dropna(); a=x.mean()*365; s=x.std()*365**.5; e=x.cumsum(); dd=(e-e.cummax()).min()
    return dict(ann=a,vol=s,sr=a/s if s else 0,dd=dd)

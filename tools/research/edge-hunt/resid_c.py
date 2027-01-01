"""After the result: is version C fragile? Other lags and windows, all coins, unseen ranks, costs, delay."""
import sys; sys.path.insert(0,"scr")
import resid_x6 as rx; from resid_x6 import *
import pandas as pd
LA=[s for s in cols if (RK[s]<=100).any()]
def calc(a): L,W,K=a; return cres(L,W,K)
def d2(a,b,i="2021-12-06"):
    d=pd.DataFrame({"a":a,"b":b}).dropna()[i:"2026-11-30"]; d=d/d.std(); d=d.a-d.b; return d.mean()*365**.5,boot(d)[0]
def job5(a): return a[0],q(a[1],**{**dict(hold=7),**a[2]})[0]
if __name__=="__main__":
    with ProcessPoolExecutor(4) as ex:
        cf=[(OC,180,5),(OC,90,5),(OC,365,5),(OC,180,1),(OC,180,3),(OC,180,10)]; G=dict(zip([x[1:] for x in cf],ex.map(calc,cf)))
        parts=[LA[i::4] for i in range(4)]; P4=list(ex.map(calc,[(p,180,5) for p in parts])); CA=pd.DataFrame(np.nan,index=dates,columns=cols)
        for p,x in zip(parts,P4): CA[p]=x[p]
        k=dict(only=OC,N=30); J=[("plain",S7,k)]+[(f"C window {w} lags {l}",g,k) for (w,l),g in G.items()]+[("plain 2x",S7,{**k,"cost":2}),("C 2x",G[(180,5)],{**k,"cost":2}),("plain late",S7,{**k,"delay":1}),("C late",G[(180,5)],{**k,"delay":1}),("plain all50",S7,dict(N=50)),("C all50",CA,dict(N=50))]
        o=dict(ex.map(job5,J))
    for n in o: print(f"{n:22s} SR {stats(o[n]['2021-12-06':])['sr']:.2f}",end=""); b_="plain 2x" if "2x" in n else "plain late" if "late" in n else "plain all50" if "all50" in n else "plain"; x=d2(o[n],o[b_]) if n!=b_ else None; print("" if x is None else "  vs plain %+.2f p %.3f"%x)
    x=d2(o["C all50"],o["plain all50"],"2020-04-13"); print("all50 since 2020: plain %.2f C %.2f diff %+.2f p %.3f"%(stats(o['plain all50'])['sr'],stats(o['C all50'])['sr'],*x))
    xs.RK=(RK0-50).where(RK0>50); a,b_=q(S7)[0],q(CA)[0]; print("ranks 51-100: plain %.2f C %.2f diff %+.2f p %.3f"%(stats(a)['sr'],stats(b_)['sr'],*d2(b_,a,"2021-01-01")))
    y=pd.DataFrame({"plain":o["plain"],"C":o["C window 180 lags 5"]})["2022":"2026-11-30"]; print((y.groupby(y.index.year).sum()*100).round(1).T.to_string())
    T=pickle.load(open("out_ts.pkl","rb"))["maj"]; D=pd.DataFrame({"t":T,"p":o["plain"],"C":o["C window 180 lags 5"]}).dropna()["2021-12-06":]; v_=(D/D.rolling(90,min_periods=60).std().shift(1)).dropna(); print("with trend: plain %.2f, C %.2f, trend alone %.2f"%tuple(stats(z_)['sr'] for z_ in ((v_.t+v_.p)/2,(v_.t+v_.C)/2,v_.t)), "corr C/trend",round(D.resample('W').sum().corr().loc['C','t'],2))

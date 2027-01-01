import sys; sys.path.insert(0,"scr")
import atk; from atk import *
X=extra(); L7=X["X4"][0][7]
def st(nm,s):
    s=s["2021-12-06":]; x=stats(s);p,_=boot(s);e=[s[a:b_].mean()*36500 if len(s[a:b_])>60 else float('nan') for _,a,b_ in ERAS]; print(f"{nm:46s} ann {x['ann']*100:5.1f} vol {x['vol']*100:4.1f} SR {x['sr']:5.2f} dd {x['dd']*100:5.1f} | "+" ".join(f"{z_:6.1f}" for z_ in e)+f" | p {p:.4f}",flush=True); return s
def run3(a): nm,s,kw=a; return nm,q(s,**{**dict(N=30,hold=7),**kw})[0]
def zr(s,N=30):
    u=(RK<=N)&V.notna()&BETA.notna()&L7.notna(); r=s.where(u).rank(axis=1,pct=True); return r
OU=mv[OC].reindex(columns=cols).rank(axis=1,ascending=False)<=30
def zo(s): return s.where(OU&L7.notna()).rank(axis=1,pct=True)
J=[("flow top30",S7,{}),("crowd top30",-L7,{}),("flow+crowd top30",zr(S7)+zr(-L7),{}),
("Orderly coins: flow",S7,{"only":OC}),("Orderly coins: crowd",-L7,{"only":OC}),("Orderly coins: flow+crowd",zo(S7)+zo(-L7),{"only":OC}),("Orderly coins: flow+crowd 20bps",zo(S7)+zo(-L7),{"only":OC,"cost":2}),("Orderly coins: flow+crowd 2 days late",zo(S7)+zo(-L7),{"only":OC,"delay":2}),
("crowd, past returns removed",resid(-L7,ctl[:3]),{}),("crowd, all controls removed",resid(-L7,ctl),{})]
if __name__=="__main__":
    o={}
    with ProcessPoolExecutor(4) as ex:
        for nm,s in ex.map(run3,J): o[nm]=st(nm,s)
    T=pickle.load(open("out_ts.pkl","rb"))["maj"]; D=pd.DataFrame({**o,"trend":T}).dropna(); print(D[["flow top30","crowd top30","Orderly coins: flow+crowd","trend"]].resample("W").sum().corr().round(2).to_string())
    vt=(D/D.rolling(90,min_periods=60).std().shift(1)*(0.10/365**.5)).dropna()
    for cs in (["trend"],["Orderly coins: flow"],["Orderly coins: flow+crowd"],["trend","Orderly coins: flow"],["trend","Orderly coins: flow+crowd"]):
        y=vt[cs].mean(axis=1); x=stats(y); m=y.resample("ME").sum(); print(" + ".join(cs),y.index[0].date(),"SR %.2f ann %.1f dd %.1f months up %.0f%%"%(x['sr'],x['ann']*100,x['dd']*100,(m>0).mean()*100),"yrs",(y.groupby(y.index.year).sum()*100).round(1).to_dict(), "p %.4f"%boot(y)[0])

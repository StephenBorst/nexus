import sys; sys.path.insert(0,"scr")
import xs; from xs import *
ti=2*tb/qv-1; S7=ti.rolling(7,min_periods=6).mean()
orl=[x['symbol'] for x in json.load(open("live/futures.json"))['data']['rows']]
base={x.split("_")[1] for x in orl}; al={"RAY":"RAYSOL"}
OC=[s for s in cols if s[:-4] in base or s[:-4] in al.values()]
LQ=[s for s in cols if s[:-4] in "ETH SOL BTC HYPE ZEC AVAX FET RAYSOL TAO 1000BONK BNB JUP XRP DOGE XPL ONDO CAKE ENA S ETHFI HBAR PENGU AAVE SPX LINK NEAR".split()]
U=(RK<=50)&V.notna()&BETA.notna()
def z(x): x=x.where(U); r=x.rank(axis=1); return (r.sub(r.mean(axis=1),axis=0)).div(r.std(axis=1),axis=0)
def resid(y,X):
    Y=z(y).values; XX=[z(x).values for x in X]; o=np.full(Y.shape,np.nan)
    for t in range(len(Y)):
        M=np.column_stack([np.ones(Y.shape[1])]+[x[t] for x in XX]); ok=~np.isnan(Y[t])&~np.isnan(M).any(1)
        if ok.sum()>20: bb=np.linalg.lstsq(M[ok],Y[t][ok],rcond=None)[0]; o[t,ok]=Y[t][ok]-M[ok]@bb
    return pd.DataFrame(o,index=dates,columns=cols)
ret=lambda k:c/c.shift(k)-1
ctl=[ret(7),ret(28),ret(60),V,np.log(mv),f.rolling(7,min_periods=6).mean(),np.log(qv.rolling(7).mean()/mv)]
def run(a):
    nm,s,kw=a; x,cn,fu,co=q(s,**{**dict(N=50,hold=7,sign=1),**kw}); return nm,x,cn
RK0=RK.copy()
J=[("judged",S7,{}),("own-coin change (minus its 90d avg)",S7-ti.rolling(90,min_periods=60).mean(),{}),("coin habit (90d avg)",ti.rolling(90,min_periods=60).mean(),{}),
("controls removed (ret7/28/60,vol,size,fund,volume surge)",resid(S7,ctl),{}),("past returns removed only",resid(S7,ctl[:3]),{}),
("skip a week (signal 7d old)",S7,{"delay":7}),("equal weight",S7,{"ivol":False}),
("top 20 coins",S7,{"N":20}),("top 30 coins",S7,{"N":30}),
("coins Orderly lists, top 50",S7,{"only":OC}),("Orderly's 26 most traded",S7,{"only":LQ,"N":30}),("Orderly's 26, 20bps",S7,{"only":LQ,"N":30,"cost":2}),("judged, 30 bps a side",S7,{"cost":3}),("hold 14",S7,{"hold":14}),("hold 28",S7,{"hold":28}),("top/bottom tenth",S7,{"frac":10}),("top/bottom third",S7,{"frac":3})]
if __name__=="__main__":
    out={}
    with ProcessPoolExecutor(4) as ex:
        for nm,s,cn in ex.map(run,J):
            x=stats(s); p,_=boot(s); e=[s[a:b_].mean()*365*100 for _,a,b_ in ERAS]; out[nm]=s
            print(f"{nm:58s} from {s.index[0].date()} ann {x['ann']*100:6.1f} vol {x['vol']*100:5.1f} SR {x['sr']:5.2f} dd {x['dd']*100:6.1f} | "+" ".join(f"{z_:6.1f}" for z_ in e)+f" | p {p:.4f}",flush=True)
    s=out["judged"]; print("by year",(s.groupby(s.index.year).sum()*100).round(1).to_dict())
    A=pickle.load(open("out_a.pkl","rb")); T=pickle.load(open("out_ts.pkl","rb"))
    D=pd.DataFrame({"X6":s,"X1":A[("X1","set28*")][0],"X2":A[("X2","set7*")][0],"X3":A[("X3","set30*")][0],"X7":A[("X7","set3*")][0],"BTC":R["BTCUSDT"],"trendMaj":T["maj"],"T2":T["T2_20"]}).dropna()
    print(D.resample("W").sum().corr().round(2).to_string())
    W=D.resample("W").sum(); Y=W["X6"]; X=np.column_stack([np.ones(len(W)),W[["X1","X2","X3","X7","BTC","trendMaj"]]]); bb,*_=np.linalg.lstsq(X,Y,rcond=None); e=Y-X@bb; se=np.sqrt(np.diag(np.linalg.inv(X.T@X))*e.var()*len(e)/(len(e)-7)); print("alpha/yr %.1f%% t %.2f"%(bb[0]*5200,bb[0]/se[0]),"loads",dict(zip(["X1","X2","X3","X7","BTC","tr"],bb[1:].round(2))))
    # monotone fifths: gross fwd 7d return over universe mean
    fw=(c.shift(-7)/c-1).where(U); fw=fw.sub(fw.mean(axis=1),axis=0); qn=S7.where(U).rank(axis=1,pct=True)
    print("fifths, next-7d return vs universe, bps:",[round(fw.where((qn>k/5)&(qn<=(k+1)/5)).stack().mean()*1e4) for k in range(5)])
    for a_,b_ in (("2020","2021"),("2022","2024"),("2025","2026")): print("   ",a_,[round(fw.loc[a_:b_].where(((qn>k/5)&(qn<=(k+1)/5)).loc[a_:b_]).stack().mean()*1e4) for k in range(5)])
    # holdout: ranks 51-100
    pickle.dump(out,open("out_atk.pkl","wb"))
    print("OC",len(OC),"LQ",len(LQ))

import sys; sys.path.insert(0,"scr")
from common import *
import json
from concurrent.futures import ProcessPoolExecutor
fr=f.fillna(0)
def q(sig,N=50,hold=7,sign=1,ivol=True,delay=0,only=None,cost=1.0,hedge=True,legs=False,frac=5):
    """long the highest sig. returns daily net series + per-coin pnl"""
    U=(RK<=N)&V.notna()&BETA.notna()
    if only is not None: U=(mv[only].reindex(columns=cols).rank(axis=1,ascending=False)<=N)&V.notna()&BETA.notna()
    S=(sig*sign).where(U).values; v=V.values; be=BETA.values; r=np.nan_to_num(R.values); fu=fr.values
    T,K=S.shape; co=COST.values*cost; ib=cols.index("BTCUSDT")
    pnl=np.zeros(T);coin=np.zeros(K);tot_to=np.zeros(T);hed=np.zeros(T);lg=np.zeros(T);sh=np.zeros(T);start=None;FU=np.zeros(T);CO=np.zeros(T)
    for o in range(hold):
        w=np.zeros(K)
        for t in range(o,T):
            # w held over day t was set at close t-1-delay
            if t>0:
                g=w*r[t]; fp=-w*fu[t]; pnl[t]+=(g.sum()+fp.sum())/hold; coin+=(g+fp)/hold; FU[t]+=fp.sum()/hold
            if (t-o)%hold==0:
                d=t-delay
                if d<0: continue
                ok=np.flatnonzero(~np.isnan(S[d]))
                if len(ok)<20: nw=np.zeros(K)
                else:
                    if start is None or t<start: start=t
                    k=max(2,len(ok)//frac); od=ok[np.argsort(S[d][ok],kind="stable")]; lo,hi=od[:k],od[-k:]
                    nw=np.zeros(K)
                    for side,ix in ((1,hi),(-1,lo)):
                        x=1/v[d][ix] if ivol else np.ones(k); nw[ix]+=side*.5*x/x.sum()
                    if hedge: nw[ib]-=(nw*np.nan_to_num(be[d])).sum()
                tc=np.abs(nw-w)*co; pnl[t]-=tc.sum()/hold; CO[t]-=tc.sum()/hold; coin-=tc/hold; w=nw
    s=pd.Series(pnl,index=dates).iloc[(start or 0)+1:]
    return s,pd.Series(coin,index=cols),pd.Series(FU,index=dates).loc[s.index].mean()*365,pd.Series(CO,index=dates).loc[s.index].mean()*365
def sigs():
    ti=(2*tb/qv-1)
    return {
    "X1":({k:c/c.shift(k)-1 for k in(14,28,60)},28,1,7,50),
    "X2":({k:f.rolling(k,min_periods=k-1).mean() for k in(3,7,14)},7,-1,7,50),
    "X3":({k:R.rolling(k,min_periods=int(k*.7)).std() for k in(14,30,60)},30,-1,7,50),
    "X6":({k:ti.rolling(k,min_periods=k-1).mean() for k in(3,7,14)},7,1,7,50),
    "X7":({k:c/c.shift(k)-1 for k in(1,3,5)},3,-1,3,50)}
def extra():
    import glob
    L={};A={}
    for g in glob.glob("raw/metrics/*.csv"):
        s=os.path.basename(g)[:-4]
        try: d=pd.read_csv(g,header=None)
        except pd.errors.EmptyDataError: continue
        t=pd.to_datetime(d[0]); day=(t-pd.Timedelta(minutes=5)).dt.floor("D")
        cr=pd.to_numeric(d[6],errors="coerce"); tp=pd.to_numeric(d[5],errors="coerce")
        L[s]=np.log(cr.where(cr>0)).groupby(day.values).mean(); A[s]=np.log(tp.where(tp>0)).groupby(day.values).mean()
    L=pd.DataFrame(L).reindex(index=dates,columns=cols);A=pd.DataFrame(A).reindex(index=dates,columns=cols)
    # universe needs the file: coins without it are NaN and drop out of the ranking
    return {"X4":({k:L.rolling(k,min_periods=max(1,k-1)).mean() for k in(1,7,14)},7,-1,7,30),
            "X5":({k:(A-L).rolling(k,min_periods=max(1,k-1)).mean() for k in(1,7,14)},7,1,7,30)}
def job(a):
    name,lab,kw,S=a; s,cn,fu,co=q(S,**kw); return name,lab,s,cn,fu,co
def report(defs,tag):
    jobs=[]
    for nm,(d,J,sg,h,N) in defs.items():
        base=dict(N=N,hold=h,sign=sg)
        for k in d: jobs.append((nm,f"set{k}"+("*" if k==J else ""),base,d[k]))
        jobs+= [(nm,"2xcost",{**base,"cost":2},d[J]),(nm,"late",{**base,"delay":1},d[J]),(nm,"nohedge",{**base,"hedge":False},d[J])]
    out={}
    with ProcessPoolExecutor(4) as ex:
        for nm,lab,s,cn,fu,co in ex.map(job,jobs):
            out[(nm,lab)]=(s,cn); x=stats(s); e=[s[a:b_].mean()*365*100 for _,a,b_ in ERAS]
            line=f"{nm} {lab:8s} from {s.index[0].date()} ann {x['ann']*100:6.1f}% vol {x['vol']*100:5.1f} SR {x['sr']:5.2f} dd {x['dd']*100:6.1f} | eras "+" ".join(f"{z:6.1f}" for z in e)+f" | fund {fu*100:5.1f} cost {co*100:5.1f}"
            if "*" in lab:
                p,ci=boot(s); top=cn.drop("BTCUSDT").sort_values(); tot=s.sum()
                line+=f" | p {p:.4f} ci {ci[0]*100:.0f}..{ci[1]*100:.0f} | top {top.index[-1]} {top.iloc[-1]/tot*100:.0f}% {top.index[-2]} {top.iloc[-2]/tot*100:.0f}% btc {cn['BTCUSDT']/tot*100:.0f}%"
            print(line,flush=True)
    pickle.dump(out,open(f"out_{tag}.pkl","wb"))
import os
if __name__=="__main__":
    if sys.argv[1]=="a":
        big=R.stack(); big=big[big.abs()>3].dropna(); print("big moves",[(str(a.date()),b_,round(v_,1)) for (a,b_),v_ in big.items()])
        report(sigs(),"a")
    else: report(extra(),"m")

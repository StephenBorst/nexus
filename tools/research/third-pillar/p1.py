import sys; sys.path.insert(0,"scr")
from common import *
import json
from concurrent.futures import ProcessPoolExecutor
OL=json.load(open("../orderly_list.json")); base={x["s"].split("_")[1] for x in OL}
ALIAS={"1000FLOKI":"1000FLOKI"}
ORD=[s for s in cols if s[:-4] in base]
N=25; MIN=12; TR=("2020-01-01","2024-12-31"); TE=("2025-01-01","2026-11-30")
LB=(7,14,30); HD=(7,3)
# keep enough closes: no trading days are NaN
RET={k:c/c.shift(k)-1 for k in LB}
SD={k:R.rolling(k,min_periods=max(5,int(k*.7))).std() for k in LB}
F7=f.rolling(7,min_periods=5).mean()*365
def universe(which):
    m=mv[ORD] if which=="ord" else mv
    return (m.reindex(columns=cols).rank(axis=1,ascending=False)<=N)
UN={"ord":universe("ord"),"all":universe("all")}
ib=cols.index("BTCUSDT"); rr_=np.nan_to_num(R.values); ff=f.fillna(0).values; CO=COST.values.copy()
def run(fam,L,hold,uni="ord",cost=1.0,delay=0,hedge=False,dual=False,offs=None,trades=False,k=3):
    S=RET[L] if fam!="B" else RET[L]/(SD[L]*L**.5)
    raw=RET[L].values
    S=S.where(UN[uni]&RET[L].notna()).values; fa=F7.values; be=BETA.values
    T,K=S.shape; co=CO*cost; offs=range(hold) if offs is None else offs; H=len(offs)
    pnl=np.zeros(T); coin=np.zeros((T,K)); gross=np.zeros(T); fund=np.zeros(T); cst=np.zeros(T); start=None; TL=[]
    for o in offs:
        w=np.zeros(K); opn={}
        for t in range(o,T):
            if t>0:
                g=w*rr_[t]; fp=-w*ff[t]; coin[t]+=(g+fp)/H; gross[t]+=g.sum()/H; fund[t]+=fp.sum()/H
                if trades:
                    for i,x in opn.items(): x[3]+=np.sign(w[i])*rr_[t][i]-np.sign(w[i])*ff[t][i]
            if (t-o)%hold==0 and t-delay>=0:
                d=t-delay; ok=np.flatnonzero(~np.isnan(S[d])); nw=np.zeros(K)
                if len(ok)>=MIN:
                    if start is None or t<start: start=t
                    od=ok[np.argsort(S[d][ok],kind="stable")]; hi=list(od[::-1]); lo=list(od)
                    if fam=="C":
                        hi=[i for i in hi if not fa[d][i]>.30]; lo=[i for i in lo if not fa[d][i]<-.30]
                    hi=hi[:k]; lo=[i for i in lo if i not in hi][:k]
                    if dual: hi=[i for i in hi if raw[d][i]>0]; lo=[i for i in lo if raw[d][i]<0]
                    nw[hi]=.5/k; nw[lo]=-.5/k
                legs=nw.copy()
                if hedge: nw[ib]-=(nw*np.nan_to_num(be[d])).sum()
                tc=np.abs(nw-w)*co; coin[t]-=tc/H; cst[t]-=tc.sum()/H
                if trades:
                    for i in list(opn):
                        if np.sign(legs[i])!=opn[i][1]: x=opn.pop(i); TL.append((cols[i],x[1],dates[x[0]],dates[t],x[3]-2*co[i]))
                    for i in np.flatnonzero(legs):
                        if i not in opn: opn[i]=[t,np.sign(legs[i]),0,0.0]
                w=nw
    s=pd.Series(coin.sum(1),index=dates).iloc[(start or 0)+1:]
    return dict(s=s,coin=pd.DataFrame(coin,index=dates,columns=cols),g=pd.Series(gross,index=dates),f=pd.Series(fund,index=dates),c=pd.Series(cst,index=dates),tl=TL)
def sl(x,w): return x[w[0]:w[1]]
def sr(x): return x.mean()/x.std()*365**.5 if x.std() else 0
def trend():
    out=0
    for m in MAJ:
        v=sum(np.sign(c[m]-c[m].shift(k)) for k in (28,60,120)); p=np.sign(v).fillna(0)
        out=out+(p.shift(1)*R[m]-p.shift(1)*f[m].fillna(0)-p.diff().abs().shift(1)*3.5e-4).fillna(0)/3
    return out
def job(a):
    a=dict(a); key=a.pop("key"); r=run(**a); return key,r["s"],r["g"],r["f"],r["c"],r["coin"][TE[0]:TE[1]].sum(),r["tl"]
if __name__=="__main__":
    print("orderly coins matched",len(ORD),"| not on Binance:",sorted(base-{s[:-4] for s in ORD}))
    u=UN["ord"].sum(axis=1); print("first day with >=12 coins",u[u>=MIN].index[0].date()," coins/day 2021,23,25:",[int(u[y].median()) for y in("2021","2023","2025")])
    jobs=[dict(key=(fa,L,h,un),fam=fa,L=L,hold=h,uni=un) for fa in "ABC" for L in LB for h in HD for un in("ord","all")]
    res={}
    with ProcessPoolExecutor(4) as ex:
        for k_,s,g,fu,cs,cn,tl in ex.map(job,jobs): res[k_]=(s,g,fu,cs,cn)
        st=trend(); rows=[]
        print("\nfam L hold | SEEN %/yr SR | UNSEEN gross fund cost NET %/yr SR maxDD | 2025 2026 | all-coins unseen net SR")
        for fa in "ABC":
            for h in HD:
                for L in LB:
                    s,g,fu,cs,cn=res[(fa,L,h,"ord")]; a=sl(s,TR); b=sl(s,TE); z=sl(res[(fa,L,h,"all")][0],TE); za=sl(res[(fa,L,h,"all")][0],TR); e=b.cumsum()
                    y=lambda x: sl(x,TE).mean()*36500
                    print(f"{fa} {L:3d} {h} | {a.mean()*36500:6.1f} {sr(a):5.2f} | {y(g):6.1f} {y(fu):5.1f} {y(cs):6.1f} {b.mean()*36500:6.1f} {sr(b):5.2f} {(e-e.cummax()).min()*100:6.1f} | {b['2025'].mean()*36500:6.1f} {b['2026'].mean()*36500:6.1f} | seen {za.mean()*36500:6.1f} {sr(za):5.2f} unseen {z.mean()*36500:6.1f} {sr(z):5.2f}")
        pick={fa:max(((L,h) for L in LB for h in HD),key=lambda x:sr(sl(res[(fa,*x,"ord")][0],TR))) for fa in "ABC"}
        print("\npicked on seen years:",pick)
        J=[]
        for fa,(L,h) in pick.items():
            b0=dict(fam=fa,L=L,hold=h)
            J+=[dict(key=(fa,"2x"),**b0,cost=2),dict(key=(fa,"late"),**b0,delay=1),dict(key=(fa,"btc hedge"),**b0,hedge=True),dict(key=(fa,"dual"),**b0,dual=True),dict(key=(fa,"zero cost"),**b0,cost=0),dict(key=(fa,"k5"),**b0,k=5)]
            J+=[dict(key=(fa,"tr",o),**b0,offs=[o],trades=True) for o in range(h)]
        X={}
        for k_,s,g,fu,cs,cn,tl in ex.map(job,J): X[k_]=(s,cn,tl)
    for fa,(L,h) in pick.items():
        s,_,_,_,cn=res[(fa,L,h,"ord")]; b=sl(s,TE); p,ci=boot(b); pt,cit=boot(sl(s,TR)); tot=b.sum(); tp=cn.sort_values()
        print(f"\n== {fa} L{L} h{h}: unseen net {b.mean()*36500:.1f}%/yr SR {sr(b):.2f} p {p:.3f} ci {ci[0]*100:.0f}..{ci[1]*100:.0f} | seen p {pt:.3f} ci {cit[0]*100:.0f}..{cit[1]*100:.0f}")
        print("  top coins (pct pts of book, total",round(tot*100,1),"):",[(a[:-4],round(v*100,1)) for a,v in tp.iloc[::-1][:4].items()],"worst",[(a[:-4],round(v*100,1)) for a,v in tp[:4].items()])
        for lab in("2x","late","btc hedge","dual","zero cost","k5"):
            z=sl(X[(fa,lab)][0],TE); print(f"  {lab:10s} {z.mean()*36500:6.1f}%/yr SR {sr(z):5.2f}  (seen SR {sr(sl(X[(fa,lab)][0],TR)):.2f})")
        m=pd.concat([b,st.reindex(b.index),R['BTCUSDT'].reindex(b.index)],axis=1); w=m.resample("W").sum()
        print("  corr with Slow Trend votes: daily %.2f weekly %.2f | with BTC daily %.2f weekly %.2f"%(m.corr().iloc[0,1],w.corr().iloc[0,1],m.corr().iloc[0,2],w.corr().iloc[0,2]))
        per=[]
        for o in range(h):
            so,_,tl=X[(fa,"tr",o)]; t=pd.DataFrame(tl,columns=["c","side","in","out","r"]); t=t[(t["in"]>=TE[0])&(t["out"]<=TE[1])]; z=sl(so,TE); per.append((z.mean()*36500,sr(z),len(t),t.r.mean()*1e4,t.r.median()*1e4,(t.r>0).mean()*100,t[t.side>0].r.mean()*1e4,t[t.side<0].r.mean()*1e4,(t.out-t["in"]).dt.days.mean()))
        for q in per: print("   start %d: net %.1f%%/yr SR %.2f | closed trades %d avg %.0f bps median %.0f win %.0f%% long %.0f short %.0f held %.1fd"%((per.index(q),)+q))
    # walk-forward
    K=[(fa,L,h) for fa in "ABC" for L in LB for h in HD]; M=pd.DataFrame({k_:res[(*k_,"ord")][0] for k_ in K}).loc["2020-01-01":]
    out=[];ch=[]
    for q in pd.date_range("2022-01-01","2026-10-01",freq="QS"):
        past=M[:q-pd.Timedelta(days=1)]; best=max(K,key=lambda x:sr(past[x].dropna())); ch.append(best); out.append(M[best][q:q+pd.offsets.QuarterEnd(0)])
    wf=pd.concat(out); z=sl(wf,TE); p,ci=boot(z); print("\nwalk-forward 2022-26 %.1f%%/yr SR %.2f | unseen %.1f%%/yr SR %.2f p %.3f | 2025 %.1f 2026 %.1f"%(wf.mean()*36500,sr(wf),z.mean()*36500,sr(z),p,z['2025'].mean()*36500,z['2026'].mean()*36500)); print(ch)
    b_=sl(M,TE); print("best of 18 on unseen (hindsight):",b_.apply(sr).sort_values().tail(3).round(2).to_dict())
    pickle.dump((res,pick,st),open("p1.pkl","wb"))

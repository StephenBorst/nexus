from p1 import *
import p1
res,pick,st=pickle.load(open("p1.pkl","rb"))
def rep(n,r,w=TE):
    b=sl(r["s"] if isinstance(r,dict) else r,w); print(f"{n:42s} {b.mean()*36500:7.1f}%/yr SR {sr(b):5.2f} | 2025 {b['2025'].mean()*36500:7.1f} 2026 {b['2026'].mean()*36500:7.1f}",flush=True); return b
if __name__=="__main__":
    a=run("B",14,7,uni="all"); rep("B14/7 all coins",a); cn=a["coin"][TE[0]:TE[1]]; tot=cn.sum().sum()
    print("  top:",[(k[:-4],round(v*100,1)) for k,v in cn.sum().sort_values()[::-1][:8].items()],"total",round(tot*100,1)); z=cn.sum(axis=1).sort_values()[::-1]; print("  best days:",[(str(k.date()),round(v*100,1)) for k,v in z[:8].items()])
    x=cn.stack().sort_values()[::-1][:6]; print("  best coin-days:",[(str(k[0].date()),k[1],round(v*100,1),round(R.at[k]*100)) for k,v in x.items()])
    u=p1.UN["all"]; print("  members 2025-10 and 2026-06:",[s[:-4] for s in u.columns[u.loc["2025-10-15"]]],[s[:-4] for s in u.columns[u.loc["2026-06-15"]]])
    b=rep("B14/7 orderly",res[("B",14,7,"ord")][0])
    base=p1.UN["ord"].copy(); base_all=p1.UN["all"].copy()
    def with_uni(lst,n=25):
        p1.UN["ord"]=(mv[lst].reindex(columns=cols).rank(axis=1,ascending=False)<=n)
    with_uni([s for s in ORD if s!="ZECUSDT"]); rep("  without ZEC",run("B",14,7))
    with_uni([s for s in ORD if s not in("ZECUSDT","UNIUSDT","WIFUSDT")]); rep("  without its 3 best",run("B",14,7))
    for n in(20,30): with_uni(ORD,n); rep(f"  top {n}",run("B",14,7))
    ov=json.load(open("../ovol.json"))
    for fl in(5e3,10e3,25e3):
        l=[s for s in ORD if ov.get(s[:-4],0)>=fl]; with_uni(l); rep(f"  Orderly median day >= ${fl/1e3:.0f}k ({len(l)} coins)",run("B",14,7))
    p1.UN["ord"]=base
    cb={}
    for ln in open("../cb.txt").read().splitlines()[1:]:
        q=ln.split()
        if len(q)==5 and q[4] not in("null",""): cb[q[0]]=min(cb.get(q[0],1e9),float(q[4]))
    co=p1.CO.copy(); miss=0
    for s in ORD: p1.CO[cols.index(s)]=(2.5+cb.get(s[:-4],30))*1e-4
    print("  median one-side cost incl fee, orderly coins:",np.median([p1.CO[cols.index(s)]*1e4 for s in ORD]))
    rep("  each coin's own Orderly book at $5K",run("B",14,7)); p1.CO[:]=co
    print("lookback sweep (hold 7):")
    for L in(10,12,16,18,21,25):
        p1.RET[L]=c/c.shift(L)-1; p1.SD[L]=R.rolling(L,min_periods=int(L*.7)).std(); s=run("B",L,7); rep(f"  B{L}",s); 
    # placebo: random ranks that persist like the signal
    g=np.random.default_rng(3); sh=[]
    keep=p1.RET[14],p1.SD[14]
    for i in range(60):
        pm=g.permutation(ORD); m=keep[0].copy(); m[ORD]=keep[0][pm].values; d=keep[1].copy(); d[ORD]=keep[1][pm].values
        p1.RET[14],p1.SD[14]=m,d; sh.append(sr(sl(run("B",14,7)["s"],TE)))
    p1.RET[14],p1.SD[14]=keep; print("placebo (coin names shuffled) SR unseen: mean %.2f sd %.2f share>=real %.3f"%(np.mean(sh),np.std(sh),np.mean(np.array(sh)>=sr(b))))
    # X6 and X1
    sys.argv=["x","none"]; import xs
    ti=(2*tb/qv-1).rolling(7,min_periods=6).mean(); ol=[s for s in ORD]
    x6,_,_,_=xs.q(ti,N=30,hold=7,only=ol); rep("X6 orderly top30",x6)
    D=pd.concat([b,x6.reindex(b.index),st.reindex(b.index)],axis=1,keys=["B","X6","ST"]); print(D.corr().round(2).to_string()); W=D.resample("W").sum(); print("weekly",W.corr().round(2).to_string())
    n=D/D.std(); 
    for lab,mix in(("ST",["ST"]),("X6",["X6"]),("B",["B"]),("ST+X6",["ST","X6"]),("ST+B",["ST","B"]),("all three",["ST","X6","B"])): print(f"  mix {lab:10s} SR {sr(n[mix].mean(axis=1)):.2f}")
    full=pd.concat([res[("B",14,7,"ord")][0],x6,st],axis=1,keys=["B","X6","ST"]).loc["2022":].dropna(); print("2022-26 corr",full.corr().round(2).iloc[0].to_dict()); print("by year B:",(res[("B",14,7,"ord")][0].groupby(lambda d:d.year).sum()*100).round(0).to_dict()); print("by quarter 25-26:",(b.resample("QE").sum()*100).round(0).astype(int).tolist())

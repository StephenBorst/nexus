import sys; sys.path.insert(0,"scr")
from common import *
import json
LB=(28,60,120)
def votes(C):
    s=sum(np.sign(C-C.shift(k)) for k in LB); ok=C.shift(120).notna()
    return np.sign(s).where(ok)
def trend(C,Ret,Fu,U,co,cost=1.0,delay=0,gross=1.0,side=0):
    D=votes(C).shift(delay); 
    if side: D=D.where(D==side,0).where(D.notna())
    v=Ret.rolling(30,min_periods=20).std(); D=D.where(U&v.notna()); T,K=D.shape; d=D.values; vv=v.values; r=np.nan_to_num(Ret.values); fu=Fu.fillna(0).values
    pnl=np.zeros(T); coin=np.zeros(K); start=None
    for o in range(7):
        sz=np.zeros(K); w=np.zeros(K)
        for t in range(o,T):
            g=w*(r[t]-fu[t]); pnl[t]+=g.sum()/7; coin+=g/7
            if (t-o)%7==0:
                ok=np.flatnonzero(~np.isnan(d[t])); sz=np.zeros(K)
                if len(ok): x=1/vv[t][ok]; sz[ok]=gross*x/x.sum()
                if len(ok) and start is None: start=t
            nw=sz*np.nan_to_num(d[t]); tc=np.abs(nw-w)*co*cost; pnl[t]-=tc.sum()/7; coin-=tc/7; w=nw
    return pd.Series(pnl,index=C.index).iloc[(start or 0)+1:],pd.Series(coin,index=C.columns)
def line(nm,s,cn=None,p=False,eras=ERAS):
    x=stats(s); e=[s[a:b_].mean()*365*100 for _,a,b_ in eras]
    l=f"{nm:22s} from {s.index[0].date()} ann {x['ann']*100:6.1f}% vol {x['vol']*100:5.1f} SR {x['sr']:5.2f} dd {x['dd']*100:6.1f} | eras "+" ".join(f"{z:6.1f}" for z in e)
    if p:
        pp,ci=boot(s); l+=f" | p {pp:.4f} ci {ci[0]*100:.0f}..{ci[1]*100:.0f}"
        if cn is not None: t=cn.sort_values(); l+=f" | top {t.index[-1]} {t.iloc[-1]/s.sum()*100:.0f}% {t.index[-2]} {t.iloc[-2]/s.sum()*100:.0f}%"
    print(l,flush=True); return s
out={}
co=COST.values
for N in (10,20,50): 
    s,cn=trend(c,R,f,RK<=N,co); out[f"T2_{N}"]=line(f"T2 top{N}{'*' if N==20 else ''}",s,cn,True)
U=RK<=20
line("T2 2xcost",trend(c,R,f,U,co,cost=2)[0]); line("T2 late",trend(c,R,f,U,co,delay=1)[0])
line("T2 long only",trend(c,R,f,U,co,side=1)[0]); line("T2 short only",trend(c,R,f,U,co,side=-1)[0])
M=pd.DataFrame(False,index=dates,columns=cols); M[MAJ]=True; out["maj"]=line("ref BTC ETH SOL",*trend(c,R,f,M,co),True)
X=U.copy(); X[MAJ]=False; out["T2x"]=line("T2 top20 ex maj",*trend(c,R,f,X,co),True)
# T3
fd=first[cols]; BR=b.fillna(0)
def t3(a,z,cost=1.0,delay=0):
    pnl=pd.Series(0.0,index=dates); act=pd.Series(0,index=dates); per={}
    i0=0
    for s in cols:
        if s in MAJ or pd.isna(fd[s]) or fd[s]<=dates[0]+pd.Timedelta(days=5): continue
        p=c[s].loc[fd[s]:]; i=dates.get_loc(fd[s])+a-1+delay; j=min(i+(z-a),len(dates)-1)
        if i>=len(dates)-1 or np.isnan(c[s].iloc[i]): continue
        q_=c[s].iloc[i:j+1].ffill(); P0=q_.iloc[0]; e=-(q_.diff()/P0).fillna(0)+(f[s].iloc[i:j+1].fillna(0)*q_/P0).where(q_.index>q_.index[0],0)
        bb=c["BTCUSDT"].iloc[i:j+1]; h=(bb.diff()/bb.iloc[0]).fillna(0)-(f["BTCUSDT"].iloc[i:j+1].fillna(0)*bb/bb.iloc[0]).where(bb.index>bb.index[0],0)
        x=e+h; x.iloc[0]-=(10e-4+3.5e-4)*cost; x.iloc[-1]-=(10e-4*q_.iloc[-1]/P0+3.5e-4)*cost
        pnl.loc[x.index]+=x/20; act.loc[x.index]+=1; per[s]=(fd[s],x.sum(),float(e.sum()),float(x.cumsum().min()))
    st=act[act>0].index[0]; return pnl.loc[st:],pd.DataFrame(per,index=["d","net","short","worst"]).T,act
for a,z,l in ((7,60,"*"),(3,60,""),(14,60,""),(7,30,""),(7,90,"")):
    s,per,act=t3(a,z); out[f"T3_{a}_{z}"]=line(f"T3 {a}-{z}{l}",s,None,True); net=per.net.astype(float)
    print("    events",len(per),"mean %.1f%% median %.1f%% win %.0f%% worst %.0f%% p5 %.0f%%"%(net.mean()*100,net.median()*100,(net>0).mean()*100,net.min()*100,net.quantile(.05)*100),"by yr",(net.groupby(pd.to_datetime(per.d).dt.year).agg(["mean","count"])*[100,1]).round(1).T.to_dict("list") if l else "","top share %.0f%%"%(net.max()/net.sum()*100))
line("T3 2xcost",t3(7,60,2)[0]); line("T3 late",t3(7,60,delay=1)[0])
# T1
import arch.data
from arch.data import sp500,nasdaq
def px(s): d=pd.read_csv(f"raw/{s}.csv",header=None); k=d[0].where(d[0]<1e14,d[0]/1000); x=pd.Series(d[4].values,index=pd.to_datetime(k,unit="ms").dt.floor("D").values); return x[~x.index.duplicated()]
def solo(nm,x,eras):
    ix=pd.date_range(x.index[0],x.index[-1]); C=x.reindex(ix).ffill().to_frame("a"); Rt=C/C.shift(1)-1; F0=Rt*0
    s,_=trend(C,Rt,F0,C.notna(),np.array([3.5e-4])); s=s[s!=0] if False else s
    out["T1_"+nm]=line("T1 "+nm,s,None,True,eras); 
    l2,_=trend(C,Rt,F0,C.notna(),np.array([3.5e-4]),side=1); print("     long only",{k:round(v_,3) for k,v_ in stats(l2).items()},"hold",{k:round(v_,3) for k,v_ in stats(Rt['a'].loc[s.index[0]:]).items()}, "2x/late SR",round(stats(trend(C,Rt,F0,C.notna(),np.array([7e-4]))[0])['sr'],2),round(stats(trend(C,Rt,F0,C.notna(),np.array([3.5e-4]),delay=1)[0])['sr'],2))
solo("gold PAXG",px("spot1d/PAXGUSDT"),ERAS)
E3=[("a","1999-01-01","2005-12-31"),("b","2006-01-01","2012-12-31"),("c","2013-01-01","2018-12-31")]
solo("SP500",sp500.load()["Adj Close"],E3); solo("Nasdaq",nasdaq.load()["Adj Close"],E3)
P0=pickle.load(open("panel.pkl","rb"))["C"]; print({s:str(first[s].date()) for s in ("XAUUSDT","XAGUSDT","SPYUSDT","QQQUSDT","NVDAUSDT","TSLAUSDT")})
solo("silver XAG perp",P0["XAGUSDT"].dropna(),ERAS)
# C1
h=pd.read_csv("raw/k1h/BTCUSDT.csv",header=None); h.index=pd.to_datetime(h[0],unit="ms"); H=h[4]/h[1]-1; hr=H.groupby([H.index.floor("D"),H.index.hour]).sum().unstack()
for hs,l in (((21,22),""),((22,23),"*"),((21,22,23),""),((23,),"late"),((23,0),"late 23-01")):
    g=hr[list(hs)].sum(axis=1) if 0 not in hs else hr[23]+hr[0].shift(-1)
    s=(g-7e-4).dropna(); line(f"C1 {hs}{l}",s,None,True); print("     gross bps/day %.1f"%(g.mean()*1e4), [round(g[a:b_].mean()*1e4,1) for _,a,b_ in ERAS])
pickle.dump(out,open("out_ts.pkl","wb"))

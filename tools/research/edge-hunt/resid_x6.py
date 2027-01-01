"""Follow-up: past returns taken out of X6. Plan committed first (1da3966)."""
import sys; sys.path.insert(0,"scr")
import atk; from atk import *
OU=lambda L,N:(mv[L].reindex(columns=cols).rank(axis=1,ascending=False)<=N)&V.notna()&BETA.notna()
r1=R
def xres(y,X,u,ranks=True):
    g=lambda x:(x.where(u).rank(axis=1) if ranks else x.where(u)).values
    Y=g(y);XX=[g(x) for x in X]; o=np.full(Y.shape,np.nan)
    for t in range(len(Y)):
        M=np.column_stack([np.ones(Y.shape[1])]+[x[t] for x in XX]); ok=~np.isnan(Y[t])&~np.isnan(M).any(1)
        if ok.sum()>=15: bb=np.linalg.lstsq(M[ok],Y[t][ok],rcond=None)[0]; o[t,ok]=Y[t][ok]-M[ok]@bb
    return pd.DataFrame(o,index=dates,columns=cols)
def cres(L,W=180,K=5):
    o=pd.DataFrame(np.nan,index=dates,columns=cols)
    for s in L:
        y=ti[s].values; X=np.column_stack([r1[s].shift(k).values for k in range(1,K+1)]); M=np.column_stack([np.ones(len(y)),X]); ok=~np.isnan(y)&~np.isnan(M).any(1); z_=np.full(len(y),np.nan)
        for t in range(len(y)):
            a=slice(max(0,t-W+1),t+1); i=ok[a]
            if ok[t] and i.sum()>=60:
                m=M[a][i]; bb=np.linalg.lstsq(m,y[a][i],rcond=None)[0]; z_[t]=y[t]-(X[t]-m[:,1:].mean(0))@bb[1:]
        o[s]=z_
    return o.rolling(7,min_periods=6).mean()
def run4(a): nm,s,kw=a; return nm,q(s,**{**dict(hold=7),**kw})[0]
def ln(nm,s,a="2021-12-06"):
    s=s[a:];x=stats(s);p,_=boot(s);e=[s[i:j].mean()*36500 if len(s[i:j])>60 else float('nan') for i,j in(("2022-01-01","2024-12-31"),("2025-01-01","2026-11-30"))]
    print(f"{nm:34s} {s.index[0].date()} ann {x['ann']*100:5.1f} SR {x['sr']:5.2f} dd {x['dd']*100:5.1f} | {e[0]:6.1f} {e[1]:6.1f} | p {p:.3f}",flush=True); return s
if __name__=="__main__":
    u=OU(OC,30);u2=OU(LQ,30);CC=cres(OC)
    J=[]
    for g,L,uu in (("30",OC,u),("26",LQ,u2)):
        k=dict(only=L,N=30); A=xres(S7,[ret(7)],uu)
        J+=[(g+" plain",S7,k),(g+" A",A,k),(g+" B",xres(S7,[ret(7),ret(28)],uu),k),(g+" C",CC,k),(g+" plain 2x",S7,{**k,"cost":2}),(g+" A 2x",A,{**k,"cost":2}),(g+" A raw values",xres(S7,[ret(7)],uu,False),k)]
    J+=[("30 plain on C's coins/days",S7.where(CC.notna()),dict(only=OC,N=30)),("30 returns 7d only (buy risers)",ret(7),dict(only=OC,N=30)),("30 returns 28d only",ret(28),dict(only=OC,N=30)),("30 the part taken out by A",S7.where(u).rank(axis=1)-xres(S7,[ret(7)],u),dict(only=OC,N=30))]
    o={}
    with ProcessPoolExecutor(4) as ex:
        for nm,s in ex.map(run4,J): o[nm]=ln(nm,s)
    print("full history from Dec 2020:"); 
    with ProcessPoolExecutor(4) as ex:
        for nm,s in ex.map(run4,J[:4]): ln(nm,s,"2020-12-15")
    def diff(a,b,i="2021-12-06",j="2026-11-30"):
        d=pd.DataFrame({"a":o[a],"b":o[b]}).dropna(); d=d/d.std(); d=(d.a-d.b)[i:j]; return d
    for g in ("30","26"):
        for x in ("A","B","C"):
            d=diff(f"{g} {x}",f"{g} plain"); p,_=boot(d); print(g,x,"minus plain: SR diff %.2f"%(d.mean()*365**.5),"p better %.3f"%p,"eras",[round(diff(f"{g} {x}",f"{g} plain",i,j).mean()*365**.5,2) for i,j in(("2022-01-01","2024-12-31"),("2025-01-01","2026-11-30")) if len(diff(f"{g} {x}",f"{g} plain",i,j))>60])
        d=diff(f"{g} A 2x",f"{g} plain 2x"); print(g,"A 2x minus plain 2x %.2f"%(d.mean()*365**.5))
    # premise
    f7=S7.where(u); ic=lambda a,b:a.rank(axis=1).corrwith(b.rank(axis=1),axis=1)["2021-12-06":].iloc[::7].dropna()
    t=lambda x:f"{x.mean():+.3f} (t {x.mean()/x.std()*len(x)**.5:.1f})"
    fw=(c.shift(-7)/c-1).where(u)
    print("rank link, this week's return -> next week's return",t(ic(ret(7).where(u),fw)),"| 1d -> next 1d",t(ret(1).where(u).rank(axis=1).corrwith((c.shift(-1)/c-1).where(u).rank(axis=1),axis=1)["2021-12-06":].dropna()),"| 28d -> next 7d",t(ic(ret(28).where(u),fw)))
    print("flow: this week -> next week",t(ic(f7,S7.shift(-7).where(u))),"| 4 weeks on",t(ic(f7,S7.shift(-28).where(u))),"| flow vs same week's return",t(ic(f7,ret(7).where(u))))

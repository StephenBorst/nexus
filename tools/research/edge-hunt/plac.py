import sys; sys.path.insert(0,"scr")
import xs; from xs import *
ti=2*tb/qv-1; S7=ti.rolling(7,min_periods=6).mean()
def pl(seed):
    g=np.random.default_rng(seed); p=g.permutation(len(cols)); X=pd.DataFrame(S7.rank(axis=1).values[:,p],index=dates,columns=cols)
    # a coin wears another coin's whole signal history; missing days filled with a persistent random number
    rnd=pd.DataFrame(g.normal(size=(len(dates),len(cols))),index=dates,columns=cols).rolling(7).mean(); X=rnd if seed%2 else X.fillna(rnd*50+300)
    s,_,_,co=q(X); return stats(s)["sr"],stats(s)["ann"],co
if __name__=="__main__":
    with ProcessPoolExecutor(2) as ex: r=np.array(list(ex.map(pl,range(120))))
    print("placebo SR mean %.2f sd %.2f max %.2f | ann mean %.1f%% cost %.1f%%"%(r[:,0].mean(),r[:,0].std(),r[:,0].max(),r[:,1].mean()*100,r[:,2].mean()*100))
    # holdout ranks 51-100
    xs.RK=(RK-50).where(RK>50)
    for nm,S,sg in (("X6 ranks 51-100",S7,1),("X2 ranks 51-100",f.rolling(7,min_periods=6).mean(),-1),("X1 ranks 51-100",c/c.shift(28)-1,1)):
        s,cn,fu,co=q(S,sign=sg); x=stats(s);p,_=boot(s);print(nm,s.index[0].date(),{k:round(v_,3) for k,v_ in x.items()},[round(s[a:b_].mean()*36500,1) for _,a,b_ in ERAS],"p",p)

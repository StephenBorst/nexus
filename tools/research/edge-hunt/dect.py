import sys; sys.path.insert(0,"scr")
import common as K; from common import *
import json
rows=pd.DataFrame(pickle.load(open("dec.pkl","rb")),columns=["s","d","c","qv","tb"]); nd=pd.date_range("2026-12-01","2026-12-31")
def ext(old,k): 
    w=rows.pivot(index="d",columns="s",values=k); w.index=nd[w.index-1]; return pd.concat([old,w.reindex(columns=cols)])
c2,q2,t2=ext(c,"c"),ext(qv,"qv"),ext(tb,"tb"); f2=pd.concat([f,pd.DataFrame(0.0,index=nd,columns=cols)])
import xs
xs.c=c2;xs.dates=c2.index;xs.R=c2/c2.shift(1)-1; n2=c2.notna().cumsum(); xs.mv=q2.rolling(30,min_periods=20).median().where((n2>=60)&c2.notna()); xs.RK=xs.mv.rank(axis=1,ascending=False)
xs.V=xs.R.rolling(30,min_periods=20).std(); bb=xs.R["BTCUSDT"]; xs.BETA=xs.R.rolling(60,min_periods=40).cov(bb).div(bb.rolling(60,min_periods=40).var(),axis=0); xs.fr=f2.fillna(0)
ti=2*t2/q2-1; S7=ti.rolling(7,min_periods=6).mean(); F7=f2.copy(); F7.loc[nd]=np.nan
s,cn,_,_=xs.q(S7); d=s["2026-12-01":]; print("flow December: %.2f%%, up days %d/%d, vol-typical month sd %.1f%%"%(d.sum()*100,(d>0).sum(),len(d),s["2022":].resample("ME").sum().std()*100)); m=s["2022":].resample("ME").sum(); print("months up since 2022 %.0f%% worst %.1f%% longest losing run %d"%((m>0).mean()*100,m.min()*100,max((len(list(g)) for k,g in __import__('itertools').groupby(m<0) if k),default=0)))
print("last 12 months",(s.resample("ME").sum().tail(13)*100).round(1).tolist()); yr=s.resample("QE").sum()["2022":]; print("quarters",(yr*100).round(1).tolist())
# small, tradeable versions
orl=[x['symbol'] for x in json.load(open("live/futures.json"))['data']['rows']]; base={x.split("_")[1] for x in orl}|{"RAYSOL"}
OC=[x for x in cols if x[:-4] in base]
REC=[x+"USDT" for x in "BTC ETH SOL BNB DOGE XRP LINK AVAX HYPE ARB ZEC NEAR SUI PUMP ENA ONDO INJ ZRO".split() if x+"USDT" in cols]
def st(nm,s):
    s=s[:"2026-11-30"]; x=stats(s);p,_=boot(s);e=[s[a:b_].mean()*36500 if len(s[a:b_])>60 else float('nan') for _,a,b_ in ERAS]; y=stats(s["2022":]); print(f"{nm:44s} from {s.index[0].date()} ann {x['ann']*100:5.1f} SR {x['sr']:5.2f} dd {x['dd']*100:5.1f} | "+" ".join(f"{z_:6.1f}" for z_ in e)+f" | p {p:.4f} | since 2022 SR {y['sr']:.2f}",flush=True)
for N in (20,30,40,50): st(f"Orderly-listed {len(OC)} coins, top {N}",xs.q(S7,only=OC,N=N)[0])
st("Orderly-listed top 30, hold 14",xs.q(S7,only=OC,N=30,hold=14)[0]); st("  at 20 bps a side",xs.q(S7,only=OC,N=30,hold=14,cost=2)[0]); st("judged hold 14",xs.q(S7,hold=14)[0])
# new listing tail
fd=first[cols]; w=[]
for s in cols:
    if s in MAJ or pd.isna(fd[s]) or fd[s]<dates[0]+pd.Timedelta(days=5): continue
    i=dates.get_loc(fd[s])+6; j=min(i+53,len(dates)-1)
    if i>=len(dates)-1 or np.isnan(c[s].iloc[i]): continue
    p=c[s].iloc[i:j+1]; w.append((s,str(fd[s].date()),round(p.iloc[0],5),round(p.ffill().iloc[-1]/p.iloc[0],1),round(p.max()/p.iloc[0],1)))
w=pd.DataFrame(w,columns=["s","d","p0","end","max"]).sort_values("end",ascending=False); print(w.head(8).to_string()); print("listings",len(w),"down after 53d %.0f%%"%((w.end<1).mean()*100),"median %.2f"%w.end.median(),"hit 2x first %.0f%%"%((w['max']>=2).mean()*100))
b_=json.load(open("live/signals_book-costs.json"))['rows']; g={}
for r in b_:
    k=r['k'].split('|')[1]
    for z_ in ('in','out'):
        if r.get(z_) is not None: g.setdefault(k.split('_')[1],[]).append(r[z_])
print("book cost a side at $100 risk, median bps",{k:(round(float(np.median(v_)),1),len(v_)) for k,v_ in sorted(g.items())})

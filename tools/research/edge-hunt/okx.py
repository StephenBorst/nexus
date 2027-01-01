import sys; sys.path.insert(0,"scr")
from common import *
import json
rows=pd.DataFrame(pickle.load(open("dec.pkl","rb")),columns=["s","d","c","qv","tb"]); nd=pd.date_range("2026-12-01","2026-12-31")
def ext(old,k): w=rows.pivot(index="d",columns="s",values=k); w.index=nd[w.index-1]; return pd.concat([old,w.reindex(columns=cols)])
c2,q2,t2=ext(c,"c"),ext(qv,"qv"),ext(tb,"tb")
O={};n={}
for k in "BTC ETH SOL BNB DOGE XRP LINK AVAX HYPE ARB WLD ZEC NEAR SUI PUMP ENA ONDO INJ ZRO".split():
    d=json.load(open(f"okt/{k}.json"))["perp"]; d=pd.DataFrame(d); d.index=pd.to_datetime(d.t,unit="ms").dt.floor("D").values; g=d.groupby(level=0)[["buy","sell"]].sum(); cnt=d.groupby(level=0).size(); g=g[cnt==24]; O[k+"USDT"]=g.buy/(g.buy+g.sell); n[k]=len(g)
O=pd.DataFrame(O); S=[x for x in O if x in cols]; B=(t2/q2)[S].reindex(O.index); O=O[S]
ok=B.notna()&O.notna(); print("days",len(O),"coins",len(S))
print("daily: time corr per coin median %.2f min %.2f"%(O.corrwith(B).median(),O.corrwith(B).min()),O.corrwith(B).round(2).to_dict())
o7,b7=O.rolling(7).mean().dropna(),B.rolling(7).mean().reindex(O.rolling(7).mean().dropna().index)
print("7d, coin against coin, rank corr median %.2f (p10 %.2f)"%(o7.corrwith(b7,axis=1,method="pearson").median(),o7.rank(axis=1).corrwith(b7.rank(axis=1),axis=1).quantile(.1)), "rank median %.2f"%o7.rank(axis=1).corrwith(b7.rank(axis=1),axis=1).median())
t=lambda x:x.rank(axis=1)>len(S)-4; b_=lambda x:x.rank(axis=1)<=4
print("same pick among top/bottom 4 (chance %.2f): %.2f"%(4/len(S),((t(o7)&t(b7)).sum(axis=1).mean()+(b_(o7)&b_(b7)).sum(axis=1).mean())/8))
print(pd.DataFrame({"okx":O.mean().round(3),"bin":B.mean().round(3)}).T.to_string())

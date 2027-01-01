import sys; sys.path.insert(0,"scr")
import atk; from atk import *
def show(nm,s):
    x=stats(s);p,_=boot(s);e=[s[a:b_].mean()*365*100 if len(s[a:b_])>30 else float('nan') for _,a,b_ in ERAS];print(f"{nm:44s} from {s.index[0].date()} ann {x['ann']*100:6.1f} vol {x['vol']*100:5.1f} SR {x['sr']:5.2f} dd {x['dd']*100:6.1f} | "+" ".join(f"{z_:6.1f}" for z_ in e)+f" | p {p:.4f}",flush=True)
sp={}
for s in cols:
    b_=s[:-4]
    for p in ("1000000","1000","1M"):
        if b_.startswith(p) and len(b_)>len(p)+1: b_=b_[len(p):];break
    try: d=pd.read_csv(f"raw/spot1d/{b_}USDT.csv",header=None)
    except Exception: continue
    k=d[0].where(d[0]<1e14,d[0]/1000); d.index=pd.to_datetime(k,unit="ms").dt.floor("D").values; d=d[~d.index.duplicated()]; d=d[d[7]>0]; sp[s]=2*d[10]/d[7]-1
SP=pd.DataFrame(sp).reindex(index=dates,columns=cols); SP7=SP.rolling(7,min_periods=6).mean()
has=SP7.notna()
show("spot taker share, spot-listed coins",q(SP7)[0]); show("  perp taker share, same coins",q(S7.where(has))[0])
print("   coin-by-coin rank corr spot vs perp signal", round(z(SP7).corrwith(z(S7.where(has)),axis=1).mean(),2))
both=(z(SP7)+z(S7.where(has))); show("  both added",q(both)[0]); show("  perp minus spot",q(z(S7.where(has))-z(SP7))[0])
s=pickle.load(open("out_atk.pkl","rb"))["judged"]; T=pickle.load(open("out_ts.pkl","rb")); A=pickle.load(open("out_a.pkl","rb"))
m=T["maj"]; x2=A[("X2","set7*")][0]; D=pd.DataFrame({"flow":s,"trend":m,"carry":x2}).dropna()
vt=D/D.rolling(90,min_periods=60).std().shift(1)*(0.10/365**.5); vt=vt.dropna()
for nm,cs in (("trend alone @10%",["trend"]),("flow alone @10%",["flow"]),("trend+flow",["trend","flow"]),("trend+flow+carry",["trend","flow","carry"])):
    for a in ("2020","2022","2025"):
        y=vt[cs].mean(axis=1)[a:]; x=stats(y); print(f"   {nm:20s} since {a}: SR {x['sr']:.2f} ann {x['ann']*100:.1f}% vol {x['vol']*100:.1f}% dd {x['dd']*100:.1f}% worst yr {(y.groupby(y.index.year).sum()*100).min():.1f}%")
for a in ("2022","2025"): print("flow since",a,{k:round(v_,2) for k,v_ in stats(s[a:]).items()}, "boot p",boot(s[a:])[0])
bc=json.load(open("live/signals_book-costs.json")); print(list(bc)[:10], str(bc)[:600])
w=c[[x for x in cols]]; 

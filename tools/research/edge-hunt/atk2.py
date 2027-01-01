import sys; sys.path.insert(0,"scr")
import atk; from atk import *
N={"ret7":0,"ret28":1,"ret60":2,"vol":3,"size":4,"fund":5,"surge":6}
def run2(a):
    nm,kind,arg=a
    if kind=="res": s=q(resid(S7,[ctl[N[k]] for k in arg]))[0]
    elif kind=="raw": s=q(arg[0],sign=arg[1],N=arg[2] if len(arg)>2 else 50)[0]
    elif kind=="half":   # inside one size half, top 50
        xs.RK=(RK0.where((RK0<=25) if arg=="big" else ((RK0>25)&(RK0<=50)))); s=q(S7,N=50)[0]; xs.RK=RK0
    return nm,s
J2=[("minus "+k,"res",[k]) for k in N]+[("minus all but size","res",[k for k in N if k!="size"]),("size alone: long big, short small","raw",(np.log(mv),1)),("only ranks 1-25","half","big"),("only ranks 26-50","half","small")]
if __name__=="__main__":
    out={}
    with ProcessPoolExecutor(4) as ex:
        for nm,s in ex.map(run2,J2):
            x=stats(s); p,_=boot(s); e=[s[a:b_].mean()*365*100 for _,a,b_ in ERAS]; out[nm]=s
            print(f"{nm:38s} from {s.index[0].date()} ann {x['ann']*100:6.1f} vol {x['vol']*100:5.1f} SR {x['sr']:5.2f} dd {x['dd']*100:6.1f} | "+" ".join(f"{z_:6.1f}" for z_ in e)+f" | p {p:.4f}",flush=True)
    Zs={k:z(ctl[i]) for k,i in N.items()}; s7=z(S7); print("avg rank corr of signal with:",{k:round(s7.corrwith(v_,axis=1).mean(),2) for k,v_ in Zs.items()})
    m=S7.where(U); print("level by year median share of taker buying:", ((m.median(axis=1).groupby(dates.year).mean()+1)/2).round(4).to_dict(), "spread p90-p10", ((m.quantile(.9,axis=1)-m.quantile(.1,axis=1))/2).groupby(dates.year).mean().round(4).to_dict())
    l=S7.iloc[-1].where(U.iloc[-1]).dropna().sort_values(); print("now top",[(k[:-4],round((v_+1)/2,3)) for k,v_ in l.tail(10).items()],"bottom",[(k[:-4],round((v_+1)/2,3)) for k,v_ in l.head(10).items()])

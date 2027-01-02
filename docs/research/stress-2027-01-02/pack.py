# CSV -> one dense 5-minute array a coin (o,h,l,c; NaN = no candle) from 2017-08-01, spot before the perps begin, perps after. Plus funding.
import sys,numpy as np,pandas as pd
I,O=sys.argv[1:3]; T0=int(pd.Timestamp("2017-08-01",tz="UTC").timestamp()*1000); T1=int(pd.Timestamp("2027-01-01",tz="UTC").timestamp()*1000); S=300000; N=(T1-T0)//S
for c in ("BTC","ETH","SOL"):
    a=np.full((N,4),np.nan)
    rd=lambda k: pd.read_csv(f"{I}/{c}_{k}.csv",header=None,usecols=[0,1,2,3,4]).drop_duplicates(0).sort_values(0).values
    p=rd("perp5m"); cut=p[0,0]
    for x in (rd("spot5m"),p):
        if x is not p: x=x[x[:,0]<cut]
        i=((x[:,0]-T0)//S).astype(int); ok=(i>=0)&(i<N); a[i[ok]]=x[ok,1:5]
    a.tofile(f"{O}/{c}.f64"); f=pd.read_csv(f"{I}/{c}_fund.csv",header=None).drop_duplicates(0).sort_values(0)
    np.array([((f[0]+1800000)//3600000).values,f[2].values],dtype=float).T.tofile(f"{O}/{c}.fund")
    live=~np.isnan(a[:,0]); first=np.argmax(live)
    print(c,"from",pd.Timestamp(T0+first*S,unit="ms"),"perps",pd.Timestamp(cut,unit="ms"),"holes",int((~live[first:]).sum()),"last",pd.Timestamp(T0+(N-1-np.argmax(live[::-1]))*S,unit="ms"),"funding",len(f),"intervals",f[1].value_counts().to_dict())

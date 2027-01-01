import sys; sys.path.insert(0,"scr")
from common import *
fd=first[cols]
out=[]
for s in cols:
    if s in MAJ or pd.isna(fd[s]) or fd[s]<=dates[0]+pd.Timedelta(days=5): continue
    i=dates.get_loc(fd[s])+6; j=min(i+53,len(dates)-1)
    if i>=len(dates)-1 or np.isnan(c[s].iloc[i]): continue
    p=c[s].iloc[i:j+1].ffill(); P0=p.iloc[0]; fu=(f[s].iloc[i+1:j+1].fillna(0)*p.iloc[1:]/P0).sum(); out.append((s,1-p.iloc[-1]/P0,fu,(c["BTCUSDT"].iloc[j]/c["BTCUSDT"].iloc[i]-1)))
d=pd.DataFrame(out,columns=["s","px","fund","btc"]); d["net"]=d.px+d.fund+d.btc-.0027; print(d.sort_values("net").head(5).round(2).to_string()); print("mean %.3f without worst1 %.3f worst3 %.3f; win %.2f; price only mean %.3f"%(d.net.mean(),d.net.sort_values()[1:].mean(),d.net.sort_values()[3:].mean(),(d.net>0).mean(),d.px.mean()))
# capped at a 100% loss stop at daily closes (exploratory)

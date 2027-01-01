import urllib.request,re,sys,json
B="https://s3-ap-northeast-1.amazonaws.com/data.binance.vision"
def ls(prefix,delim="/"):
    out=[];m=""
    while True:
        u=f"{B}?delimiter={delim}&prefix={prefix}&marker={m}"
        t=urllib.request.urlopen(u,timeout=60).read().decode()
        p=re.findall(r"<Prefix>([^<]+)</Prefix>",t)[1:]
        out+=p
        if "<IsTruncated>true" not in t: break
        m=re.findall(r"<NextMarker>([^<]+)",t)[0]
    return out
s=[x.split("/")[-2] for x in ls("data/futures/um/monthly/klines/")]
f=[x.split("/")[-2] for x in ls("data/futures/um/monthly/fundingRate/")]
json.dump({"k":s,"f":f},open("syms.json","w"))
u=[x for x in s if x.endswith("USDT")]
print(len(s),len(u),len(f)); print([x for x in u if any(k in x for k in("XAU","XAG","PAXG","TSLA","NVDA","SPX","NAS","QQQ","SPY","DOM","DEFI","FOOT","BLUE","USDC","USD1","FDUSD","TUSD"))])

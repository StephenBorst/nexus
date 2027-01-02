import { writeFileSync } from "node:fs";
const j=async(u)=>(await fetch(u)).json();
const f=await j("https://api-evm.orderly.org/v1/public/futures"), rw=new Set((await j("https://api-evm.orderly.org/v1/public/rwa/info")).data.rows.map(r=>r.symbol.split("_")[1]));
const rows=f.data.rows.filter(r=>!rw.has(r.symbol.split("_")[1]));
writeFileSync(process.argv[2],JSON.stringify(rows.map(r=>({s:r.symbol,a:r["24h_amount"],fund:r.last_funding_rate}))));
const W="wss://ws-evm.orderly.org/ws/stream/OqdphuyCtYWxwzhxyLLjOWNdFP7sQt8RPWzmb5xY";
const ws=new WebSocket(W); await new Promise((o,n)=>{ws.onopen=o;ws.onerror=n});
const wait=new Map(); ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.event==="ping")return ws.send('{"event":"pong"}'); wait.get(m.id)?.(m)};
const fill=(L,u)=>{let l=u,q=0;for(const[p,s]of L){const t=Math.min(l,p*s);q+=t/p;l-=t;if(l<=1e-9)return u/q}return null};
const out=[];
for(const r of rows){const id="a"+r.symbol;const p=new Promise(o=>{wait.set(id,o);setTimeout(()=>o(null),5000)});ws.send(JSON.stringify({id,event:"request",params:{type:"orderbook",symbol:r.symbol}}));const m=await p;const d=m?.data;if(!d?.bids?.length||!d?.asks?.length){out.push([r.symbol,null]);continue}
 const b=d.bids.map(x=>x.map(Number)).sort((x,y)=>y[0]-x[0]),a=d.asks.map(x=>x.map(Number)).sort((x,y)=>x[0]-y[0]),mid=(a[0][0]+b[0][0])/2;
 const c=u=>{const x=fill(a,u),y=fill(b,u);return x&&y?+((x-y)/mid*1e4/2).toFixed(1):null};out.push([r.symbol.split("_")[1],Math.round(r["24h_amount"]/1e3),c(500),c(1000),c(5000)]);await new Promise(o=>setTimeout(o,80))}
console.log("coin, 24h $k, one-side cost bps at $500/$1k/$5k");console.log(out.sort((x,y)=>y[1]-x[1]).map(x=>x.join(" ")).join("\n"));process.exit(0)

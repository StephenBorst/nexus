import { readFileSync } from "node:fs";
import { walkTrend, slowTrendEvents, barsOf } from "/home/user/nexus/app/lib/slowTrend.mjs";
import { R_CONTRACT_TREND } from "/home/user/nexus/app/lib/rContract.mjs";
const H=3600e3; const ms=t=>t>1e14?Math.floor(t/1e3):t;
function load(f){return readFileSync(f,"utf8").trim().split("\n").filter(Boolean).map(l=>{const a=l.split(",").map(Number);return{t:ms(a[0]),o:a[1],h:a[2],l:a[3],c:a[4]}})}
function fund(f){try{return readFileSync(f,"utf8").trim().split("\n").map(l=>{const a=l.split(",").map(Number);return[ms(a[0]),a[2]]})}catch{return[]}}
function go(name,f,ff,bookBps){
  const bars=barsOf(load(f)),F=fund(ff),hs=[...bars.keys()].sort((a,b)=>a-b),h0=hs[0];
  const close=d=>{for(let h=d*24+23;h>d*24+11;h--){const b=bars.get(h);if(b)return b.c}return null};
  const voteOf=day=>{const l=close(day-1);if(!l)return null;let v=0;for(const n of[28,60,120]){const t=close(day-1-n);if(!t)return null;v+=Math.sign(l-t)}return v>0?"LONG":v<0?"SHORT":null};
  const startMs=(Math.floor(h0/24)+122)*24*H, ev=slowTrendEvents(name,bars,()=>null,{startMs,voteOf}), c={...R_CONTRACT_TREND,voteOf}, T=[];
  for(const e of ev){const h=e.t/H,b=bars.get(h);if(!b)continue;const w=walkTrend(bars,h,e.side,b.o,c);if(!w?.done)continue;const s=e.side==="LONG"?1:-1;let fu=0;for(const[t,r]of F)if(t>e.t&&t<=w.h*H+6e4)fu+=-s*r;
    const cost=(5+bookBps)/1e4,sl=w.slPercent/100;T.push({t:e.t,side:e.side,why:w.reason,r:w.r,net:w.r-cost/sl+fu/sl,net2:w.r-2*cost/sl+fu/sl,bps:(w.r*sl-cost+fu)*1e4,sl})}
  const mean=(a)=>a.reduce((x,y)=>x+y,0)/a.length; if(!T.length)return console.log(name,"no trades (needs 120 days of votes first)",hs.length);
  const M={};for(const x of T)(M[new Date(x.t).toISOString().slice(0,7)]??=[]).push(x.net);const mk=Object.values(M);let sd=1;const rnd=()=>{sd=(sd*48271)%2147483647;return sd/2147483647};const bs=[];for(let i=0;i<5000;i++){let s=0,n=0;for(let k=0;k<mk.length;k++){const a=mk[Math.floor(rnd()*mk.length)];s+=a.reduce((x,y)=>x+y,0);n+=a.length}bs.push(s/n)}bs.sort((a,b)=>a-b);
  let cum=0,pk=0,dd=0;for(const x of T){cum+=x.net;pk=Math.max(pk,cum);dd=Math.max(dd,pk-cum)}
  const g=(f)=>{const a=T.filter(f);return a.length?`${a.length}:${mean(a.map(x=>x.net)).toFixed(2)}R`:"0"};
  console.log(`${name} n=${T.length} from ${new Date(T[0].t).toISOString().slice(0,10)} gross ${mean(T.map(x=>x.r)).toFixed(3)}R NET ${mean(T.map(x=>x.net)).toFixed(3)}R (95% ${bs[125].toFixed(2)} to ${bs[4875].toFixed(2)}) 2xcost ${mean(T.map(x=>x.net2)).toFixed(3)}R avg ${mean(T.map(x=>x.bps)).toFixed(0)}bps win ${(100*T.filter(x=>x.net>0).length/T.length).toFixed(0)}% stop ${(100*mean(T.map(x=>x.sl))).toFixed(1)}% dd ${dd.toFixed(1)}R | long ${g(x=>x.side==="LONG")} short ${g(x=>x.side==="SHORT")} | SL ${g(x=>x.why==="SL")} TURN ${g(x=>x.why==="TURN")} TIME ${g(x=>x.why==="TIMEOUT")}`);
  console.log("   by year",Object.entries(T.reduce((a,x)=>{const y=new Date(x.t).getUTCFullYear();(a[y]??=[]).push(x.net);return a},{})).map(([y,a])=>`${y} ${a.reduce((p,q)=>p+q,0).toFixed(1)}R/${a.length}`).join(" · "));
}
const B={XAU:4.9,NVDA:5.8,TSLA:4.7,GOOGL:4.6,QQQ:12.5,SPY:18.5};
go("PAXG spot (gold, no funding)","eh/raw/spot1h/PAXGUSDT.csv","x",B.XAU);
for(const k of ["XAU","QQQ","SPY","NVDA","TSLA","GOOGL"])go(k+" perp",`eh/raw/k1h/${k}USDT.csv`,`eh/raw/fund/${k}USDT.csv`,B[k]);

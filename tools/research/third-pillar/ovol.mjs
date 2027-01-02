import { readFileSync, writeFileSync } from "node:fs";
const L=JSON.parse(readFileSync("orderly_list.json")); const now=Math.floor(Date.now()/1000), out={};
const q=[...L]; await Promise.all([1,2,3,4].map(async()=>{while(q.length){const r=q.shift();const t0=Date.now();try{const d=await(await fetch(`https://api-evm.orderly.org/tv/history?symbol=${r.s}&resolution=1D&from=${now-86400*40}&to=${now}`)).json();
 const u=(d.t||[]).map((t,i)=>d.v[i]*d.c[i]).slice(-31,-1).sort((a,b)=>a-b);const k=r.s.split("_")[1];out[k]=Math.max(out[k]??0,u.length?u[u.length>>1]:0)}catch(e){console.log(r.s,String(e))}await new Promise(o=>setTimeout(o,Math.max(0,600-(Date.now()-t0))))}}));
writeFileSync("ovol.json",JSON.stringify(out));console.log(Object.entries(out).sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+":"+Math.round(v/1e3)+"k").join(" "));

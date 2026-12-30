const {market}=require('./market');
const {analyze}=require('../../engine/analyzer');
const base=(process.env.MARKET_API_BASE||'https://api.binance.com').replace(/\/$/,'');
async function scanMarkets(limit=10){
 const count=Math.max(1,Math.min(20,Number(limit)||10));
 const response=await fetch(base+'/api/v3/ticker/24hr',{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw new Error('دریافت فهرست بازارها ناموفق بود: HTTP '+response.status);
 const tickers=await response.json();
 const selected=tickers.filter(x=>/^[A-Z0-9]+USDT$/.test(x.symbol)&&Number(x.quoteVolume)>0).sort((a,b)=>Number(b.quoteVolume)-Number(a.quoteVolume)).slice(0,count);
 const results=[];const errors=[];let index=0;
 async function worker(){while(index<selected.length){const item=selected[index++];try{const data=await market(item.symbol,'1h',100);const signal=analyze(data);results.push({...signal,quoteVolume:Number(item.quoteVolume),change24h:Number(item.priceChangePercent)});}catch(e){errors.push({symbol:item.symbol,error:e.message});}}}
 await Promise.all(Array.from({length:4},worker));
 results.sort((a,b)=>b.score-a.score);
 return {provider:'Binance Spot public API',interval:'1h',scanned:selected.length,successful:results.length,errors,results,createdAt:new Date().toISOString(),mode:'PAPER_ONLY'};
}
module.exports={scanMarkets};

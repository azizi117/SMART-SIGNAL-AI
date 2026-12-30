const BASE='https://api.twelvedata.com';
const PAIRS=['EUR/USD','GBP/USD','USD/JPY','AUD/USD','USD/CAD'];
const INTERVAL_MS={ '1m':60000, '10m':600000 };
const cache=new Map();

async function market(symbol,interval='10m',limit=200){
 const cacheKey=symbol+'|'+interval;
 const cached=cache.get(cacheKey);
 if(cached&&Date.now()-cached.fetchedAt<15000)return cached.data;
 if(!Object.prototype.hasOwnProperty.call(INTERVAL_MS,interval))throw new Error('Forex supports 1-minute and 10-minute signal timeframes only.');
 if(!PAIRS.includes(symbol))throw new Error('Forex symbol is not in the enabled pair list.');
 const key=process.env.TWELVE_DATA_API_KEY;
 if(!key)throw new Error('TWELVE_DATA_API_KEY is not configured in Render.');
 const url=new URL(BASE+'/time_series');
 url.searchParams.set('symbol',symbol);
 url.searchParams.set('interval',interval==='1m'?'1min':'5min');
 const requested=Math.max(100,Math.min(250,Math.trunc(limit)||200));
 url.searchParams.set('outputsize',String(Math.min(500,requested*2+10)));
 url.searchParams.set('timezone','UTC');
 url.searchParams.set('apikey',key);
 const response=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});
 const body=await response.json().catch(()=>null);
 if(!response.ok||!body||body.status==='error'||!Array.isArray(body.values)){
  const detail=body?.message||body?.code||'Unknown Twelve Data response';
  throw new Error('Twelve Data: '+String(detail).slice(0,150));
 }
 const source=body.values.map(v=>{
  const time=Date.parse(String(v.datetime).replace(' ','T')+'Z');
  return {time,open:Number(v.open),high:Number(v.high),low:Number(v.low),close:Number(v.close),volume:0};
 }).filter(k=>Number.isFinite(k.time)&&[k.open,k.high,k.low,k.close].every(n=>Number.isFinite(n)&&n>0)).sort((a,b)=>a.time-b.time);
 const groups=new Map();
 for(const k of source){
  const bucket=Math.floor(k.time/INTERVAL_MS[interval])*INTERVAL_MS[interval];
  const g=groups.get(bucket);
  if(!g)groups.set(bucket,{time:bucket,open:k.open,high:k.high,low:k.low,close:k.close,count:1});
  else{g.high=Math.max(g.high,k.high);g.low=Math.min(g.low,k.low);g.close=k.close;g.count++;}
 }
 const candles=[...groups.values()].filter(g=>interval==='1m'?(g.count===1&&g.time+60000<=Date.now()):g.count===2&&g.time+INTERVAL_MS[interval]<=Date.now()).map(({count,...k})=>k).slice(-Math.max(50,Math.min(250,Math.trunc(limit)||200)));
 const minimumCandles=Math.min(90,Math.max(50,Math.floor(requested*0.75)));
 if(candles.length<minimumCandles)throw new Error('Not enough complete 10-minute Forex candles returned by Twelve Data.');
 const last=candles.at(-1);
 if(Date.now()-last.time>(interval==='1m'?3*60*1000:30*60*1000))throw new Error('Forex market data is stale or the market is closed.');
 const data={symbol,provider:'Twelve Data',marketType:'forex',assetClass:'FOREX',interval,candles,last:last.close};
 cache.set(cacheKey,{fetchedAt:Date.now(),data});
 return data;
}
module.exports={market,PAIRS};

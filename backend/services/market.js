const BASE=(process.env.TOOBIT_API_BASE||'https://api.toobit.com').replace(/\/$/,'');
const intervals=new Set(['1m','5m','10m','15m','30m','1h','2h','4h','6h','12h','1d','1w']);
const intervalMs={'1m':60000,'5m':300000,'10m':600000,'15m':900000,'30m':1800000,'1h':3600000,'2h':7200000,'4h':14400000,'6h':21600000,'12h':43200000,'1d':86400000,'1w':604800000};
async function request(path){
 const r=await fetch(BASE+path,{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error('Toobit API HTTP '+r.status);
 const data=await r.json();
 if(data&&typeof data==='object'&&!Array.isArray(data)&&data.code&&Number(data.code)!==200)throw new Error('Toobit API code '+data.code);
 return data;
}
async function exchangeInfo(){
 const data=await request('/api/v1/exchangeInfo');
 if(!data||typeof data!=='object')throw new Error('پاسخ اطلاعات بازار توبیت نامعتبر است');
 return data;
}
async function ticker24h(marketType='spot'){
 if(!['spot','futures'].includes(marketType))throw new Error('نوع بازار نامعتبر است');
 const endpoint=marketType==='futures'?'/quote/v1/contract/ticker/24hr':'/quote/v1/ticker/24hr';
 const raw=await request(endpoint);
 const rows=Array.isArray(raw)?raw:(Array.isArray(raw?.data)?raw.data:[]);
 return rows.map(x=>({symbol:x.s,change24h:Number(x.pcp),last:Number(x.c)})).filter(x=>typeof x.symbol==='string'&&Number.isFinite(x.change24h));
}
async function market(symbol,interval='1h',limit=200,marketType='spot'){
 if(typeof symbol!=='string'||symbol.length<5||symbol.length>40||!/^[A-Z0-9-]+$/.test(symbol))throw new Error('نماد توبیت نامعتبر است');
 if(!intervals.has(interval))throw new Error('تایم‌فریم پشتیبانی نمی‌شود');
 if(!['spot','futures'].includes(marketType))throw new Error('نوع بازار نامعتبر است');
 const safeLimit=Math.max(50,Math.min(500,Math.trunc(Number(limit)||200)));
 const sourceInterval=interval==='10m'?'5m':interval;
 // Fetch extra candles because the currently-open candle is discarded below.
 // Otherwise requesting exactly 200 returns at most 199 closed candles.
 const sourceLimit=interval==='10m'?Math.min(1000,safeLimit*2+4):Math.min(1000,safeLimit+2);
 const endTime=Date.now(),startTime=endTime-intervalMs[sourceInterval]*(sourceLimit+2);
 const query='?symbol='+encodeURIComponent(symbol)+'&interval='+sourceInterval+'&startTime='+startTime+'&endTime='+endTime+'&limit='+sourceLimit;
 const raw=await request('/quote/v1/klines'+query);
 if(!Array.isArray(raw)||raw.length<30)throw new Error('داده کندل کافی از توبیت دریافت نشد');
 let candles=raw.map(k=>({time:Number(k[0]),open:Number(k[1]),high:Number(k[2]),low:Number(k[3]),close:Number(k[4]),volume:Number(k[5])})).filter(k=>Number.isFinite(k.time)&&k.time+intervalMs[sourceInterval]<=Date.now()).sort((a,b)=>a.time-b.time);
 if(interval==='10m'){
  const groups=new Map();
  for(const k of candles){const bucket=Math.floor(k.time/600000)*600000;const g=groups.get(bucket);
   if(!g)groups.set(bucket,{time:bucket,open:k.open,high:k.high,low:k.low,close:k.close,volume:k.volume,count:1});
   else{g.high=Math.max(g.high,k.high);g.low=Math.min(g.low,k.low);g.close=k.close;g.volume+=k.volume;g.count++;}
  }
  candles=[...groups.values()].filter(g=>g.count===2).map(({count,...k})=>k).slice(-safeLimit);
 }else{
  candles=candles.slice(-safeLimit);
 }
 if(candles.length<30)throw new Error('برای ساخت کندل کافی، داده معتبر از توبیت دریافت نشد');
 const valid=candles.every(k=>[k.time,k.open,k.high,k.low,k.close,k.volume].every(Number.isFinite)&&k.open>0&&k.high>0&&k.low>0&&k.close>0&&k.high>=Math.max(k.open,k.close,k.low)&&k.low<=Math.min(k.open,k.close,k.high)&&k.volume>=0);
 if(!valid)throw new Error('داده دریافتی توبیت نامعتبر است');
 return {symbol,provider:'Toobit public market API',marketType,interval,candles,last:candles.at(-1).close};
}
module.exports={market,exchangeInfo,ticker24h};

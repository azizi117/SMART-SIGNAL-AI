const base=(process.env.MARKET_API_BASE||'https://api.binance.com').replace(/\/$/,'');
const intervals=new Set(['5m','15m','1h','4h','1d']);
async function market(symbol,interval='1h',limit=200){
 if(typeof symbol!=='string'||!/^[A-Z0-9]{5,20}$/.test(symbol)) throw new Error('نماد نامعتبر است؛ مانند BTCUSDT وارد کنید.');
 if(!intervals.has(interval))throw new Error('تایم‌فریم پشتیبانی نمی‌شود');
 const requested=Number(limit);
 const safeLimit=Number.isFinite(requested)?Math.max(50,Math.min(500,Math.trunc(requested))):200;
 const url=base+'/api/v3/klines?symbol='+encodeURIComponent(symbol)+'&interval='+interval+'&limit='+safeLimit;
 const r=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
 if(!r.ok) throw new Error('Market API HTTP '+r.status);
 const raw=await r.json();
 if(!Array.isArray(raw)||raw.length<30) throw new Error('داده کندل کافی نیست');
 const candles=raw.map(k=>({time:Number(k[0]),open:Number(k[1]),high:Number(k[2]),low:Number(k[3]),close:Number(k[4]),volume:Number(k[5])}));
 const valid=candles.every(k=>[k.time,k.open,k.high,k.low,k.close,k.volume].every(Number.isFinite)&&k.open>0&&k.high>0&&k.low>0&&k.close>0&&k.high>=Math.max(k.open,k.close,k.low)&&k.low<=Math.min(k.open,k.close,k.high)&&k.volume>=0);
 if(!valid)throw new Error('داده دریافتی بازار نامعتبر است');
 return {symbol,provider:'Binance public market API',interval,candles,last:candles.at(-1).close};
}
module.exports={market};

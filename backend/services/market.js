const base=(process.env.MARKET_API_BASE||'https://api.binance.com').replace(/\/$/,'');
const intervals=new Set(['5m','15m','1h','4h','1d']);
async function market(symbol,interval='1h',limit=200){
 if(!/^[A-Z0-9]{5,20}$/.test(symbol)) throw new Error('نماد نامعتبر است؛ مانند BTCUSDT وارد کنید.');
 if(!intervals.has(interval))throw new Error('تایم‌فریم پشتیبانی نمی‌شود');
 const safeLimit=Math.max(50,Math.min(500,Number(limit)||200));
 const url=base+'/api/v3/klines?symbol='+encodeURIComponent(symbol)+'&interval='+interval+'&limit='+safeLimit;
 const r=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
 if(!r.ok) throw new Error('Market API HTTP '+r.status);
 const raw=await r.json();
 if(!Array.isArray(raw)||raw.length<30) throw new Error('داده کندل کافی نیست');
 const candles=raw.map(k=>({time:k[0],open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]}));
 return {symbol,provider:'Binance public market API',interval,candles,last:candles.at(-1).close};
}
module.exports={market};

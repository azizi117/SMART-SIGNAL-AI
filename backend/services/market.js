const base=(process.env.MARKET_API_BASE||'https://api.binance.com').replace(/\/$/,'');
async function market(symbol){
 if(!/^[A-Z0-9]{5,20}$/.test(symbol)) throw new Error('نماد نامعتبر است؛ مانند BTCUSDT وارد کنید.');
 const url=base+'/api/v3/klines?symbol='+encodeURIComponent(symbol)+'&interval=1h&limit=200';
 const r=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
 if(!r.ok) throw new Error('Market API HTTP '+r.status);
 const raw=await r.json();
 if(!Array.isArray(raw)||!raw.length) throw new Error('داده کندل موجود نیست');
 const candles=raw.map(k=>({time:k[0],open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]}));
 return {symbol,provider:'Binance public market API',candles,last:candles.at(-1).close};
}
module.exports={market};

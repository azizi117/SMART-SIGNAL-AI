const test=require('node:test');const assert=require('node:assert/strict');const {ema,sma,rsi,macd,atr,supportResistance,fibonacci}=require('../engine/indicators');const {analyze}=require('../engine/analyzer');
test('EMA returns null for insufficient history',()=>assert.equal(ema([1,2],3),null));
test('SMA returns null for insufficient history',()=>assert.equal(sma([1,2],3),null));
test('RSI returns null for insufficient history',()=>assert.equal(rsi([1,2],3),null));
test('RSI returns 50 for a flat market',()=>assert.equal(rsi(Array(20).fill(100)),50));
test('RSI returns 100 for a market with gains and no losses',()=>assert.equal(rsi(Array.from({length:20},(_,i)=>100+i)),100));
test('RSI returns 0 for a market with losses and no gains',()=>assert.equal(rsi(Array.from({length:20},(_,i)=>120-i)),0));
test('RSI uses Wilder smoothing on a reference price series',()=>{
 const values=[44.34,44.09,44.15,43.61,44.33,44.83,45.10,45.42,45.84,46.08,45.89,46.03,45.61,46.28,46.28,46.00,46.03,46.41,46.22,45.64,46.21];
 assert.ok(Math.abs(rsi(values,14)-62.880718309962404)<1e-10);
});
test('MACD exposes line, signal and histogram',()=>{const m=macd(Array.from({length:80},(_,i)=>100+i));assert.ok(Number.isFinite(m.line));assert.ok(Number.isFinite(m.signal));assert.ok(Number.isFinite(m.histogram));});
test('ATR, support/resistance and Fibonacci calculate from candles',()=>{const candles=Array.from({length:70},(_,i)=>({open:100+i,high:102+i,low:99+i,close:101+i,volume:10}));assert.ok(atr(candles)>0);assert.ok(supportResistance(candles).resistance>supportResistance(candles).support);assert.equal(Object.keys(fibonacci(candles).levels).length,5);});
test('analysis returns five targets and risk metrics',()=>{const candles=Array.from({length:80},(_,i)=>({open:100+i*.4,high:101+i*.4,low:99+i*.4,close:100+i*.4,volume:100}));const a=analyze({symbol:'BTCUSDT',provider:'test',candles});assert.equal(a.takeProfits.length,5);assert.ok(['BUY','SELL','WAIT'].includes(a.side));assert.ok(a.atr>0);assert.ok(a.supportResistance);if(a.side!=='WAIT'){assert.equal(a.riskReward.length,5);assert.ok(a.side==='BUY'?a.stopLoss<a.entry:a.stopLoss>a.entry);}});
test('analysis rejects insufficient candle history',()=>assert.throws(()=>analyze({symbol:'BTCUSDT',candles:[{close:1}]})));

const test=require('node:test');const assert=require('node:assert/strict');const {ema,rsi}=require('../engine/indicators');const {analyze}=require('../engine/analyzer');
test('EMA returns null for insufficient history',()=>assert.equal(ema([1,2],3),null));
test('RSI returns null for insufficient history',()=>assert.equal(rsi([1,2],14),null));
test('analysis returns five take profit levels',()=>{const candles=Array.from({length:60},(_,i)=>({close:100+i*.4}));const a=analyze({symbol:'BTCUSDT',provider:'test',candles});assert.equal(a.takeProfits.length,5);assert.ok(['BUY','SELL','WAIT'].includes(a.side));});

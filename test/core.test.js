const test=require('node:test');
const assert=require('node:assert/strict');
const {rsi}=require('../engine/indicators');
const {analyze}=require('../engine/analyzer');
const {store}=require('../backend/services/store');

test('RSI returns neutral 50 for a flat market',()=>{
 assert.equal(rsi(Array(20).fill(100)),50);
});
test('RSI returns 100 when there are gains but no losses',()=>{
 assert.equal(rsi(Array.from({length:20},(_,i)=>100+i)),100);
});
test('RSI returns 0 when there are losses but no gains',()=>{
 assert.equal(rsi(Array.from({length:20},(_,i)=>120-i)),0);
});
test('flat candles produce WAIT rather than a directional signal',()=>{
 const candles=Array.from({length:220},(_,i)=>({time:i,open:100,high:101,low:99,close:100,volume:10}));
 const result=analyze({symbol:'TESTUSDT',provider:'test',interval:'1h',candles});
 assert.equal(result.side,'WAIT');
 assert.equal(result.rsi,50);
});
test('paper trade rejects non-finite prices',()=>{
 assert.throws(()=>store.open({symbol:'TESTUSDT',side:'BUY',entry:Infinity,stopLoss:90,takeProfits:[110,120,130,140,150]}));
});
test('paper trade opens and closes with a finite exit price',()=>{
 const trade=store.open({symbol:'TESTUSDT',side:'BUY',entry:100,stopLoss:90,takeProfits:[110,120,130,140,150]});
 const closed=store.close(trade.id,110);
 assert.equal(closed.status,'CLOSED');
 assert.equal(closed.pnlPct,10);
 assert.throws(()=>store.close(trade.id,NaN));
});

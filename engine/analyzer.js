const {ema,sma,rsi,macd,bands,atr,supportResistance,fibonacci}=require('./indicators');
function analyze(market){
 const candles=market.candles||[],c=candles.map(x=>x.close),price=c.at(-1);
 if(c.length<30||!Number.isFinite(price))throw new Error('برای تحلیل معتبر حداقل ۳۰ کندل لازم است');
 const fast=ema(c,9),slow=ema(c,21),strength=rsi(c),momentum=macd(c),bb=bands(c),average=sma(c,50),volatility=atr(candles),sr=supportResistance(candles),fib=fibonacci(candles);
 const tolerance=Math.max(Math.abs(price)*1e-10,Number.EPSILON);
 let score=50;const reasons=[];
 if(fast-slow>tolerance){score+=15;reasons.push('EMA 9 بالاتر از EMA 21 است');}
 else if(slow-fast>tolerance){score-=15;reasons.push('EMA 9 پایین‌تر از EMA 21 است');}
 else reasons.push('میانگین‌های EMA تقریباً برابرند؛ روند مشخص نیست');
 if(average!==null){if(price-average>tolerance){score+=5;reasons.push('قیمت بالاتر از SMA 50 است');}else if(average-price>tolerance){score-=5;reasons.push('قیمت پایین‌تر از SMA 50 است');}}
 if(strength!==null&&strength<35){score+=10;reasons.push('RSI در محدوده اشباع فروش است');}else if(strength!==null&&strength>65){score-=10;reasons.push('RSI در محدوده اشباع خرید است');}
 if(momentum?.histogram>tolerance){score+=10;reasons.push('هیستوگرام MACD مثبت است');}else if(momentum?.histogram < -tolerance){score-=10;reasons.push('هیستوگرام MACD منفی است');}
 const side=score>=60?'BUY':score<=40?'SELL':'WAIT';
 const risk=Math.max(volatility||0,price*.008,Math.abs(price-(slow||price))*.8);
 const stopLoss=side==='BUY'?price-risk:price+risk;
 const takeProfits=[1,2,3,4,5].map(n=>side==='BUY'?price+risk*n:price-risk*n);
 const riskReward=side==='WAIT'?null:takeProfits.map(x=>Number((Math.abs(x-price)/Math.abs(price-stopLoss)).toFixed(2)));
 return {symbol:market.symbol,provider:market.provider,interval:market.interval||'1h',price,side,score:Math.round(Math.max(0,Math.min(100,score))),entry:price,stopLoss,takeProfits,riskReward,rsi:strength,ema9:fast,ema21:slow,sma50:average,macd:momentum,bollinger:bb,atr:volatility,supportResistance:sr,fibonacci:fib,reasons,createdAt:new Date().toISOString(),mode:'RULE_BASED_PAPER_ONLY',notice:'تحلیل الگوریتمی و آزمایشی است؛ مدل AI آموزش‌دیده یا تضمین سود نیست.'};
}
module.exports={analyze};

const {ema,rsi,macd,bands}=require('./indicators');
function analyze(market){
 const c=market.candles.map(x=>x.close),price=c.at(-1),fast=ema(c,9),slow=ema(c,21),strength=rsi(c),momentum=macd(c),bb=bands(c);
 let score=50,reasons=[];
 if(fast>slow){score+=15;reasons.push('EMA 9 بالاتر از EMA 21 است');}else{score-=15;reasons.push('EMA 9 پایین‌تر از EMA 21 است');}
 if(strength!==null&&strength<35){score+=12;reasons.push('RSI در محدوده اشباع فروش است');}
 if(strength!==null&&strength>65){score-=12;reasons.push('RSI در محدوده اشباع خرید است');}
 if(momentum>0){score+=8;reasons.push('مومنتوم MACD مثبت است');}else{score-=8;reasons.push('مومنتوم MACD منفی است');}
 const side=score>=58?'BUY':score<=42?'SELL':'WAIT';
 const risk=Math.max(price*.008,Math.abs(price-(slow||price))*.8);
 const stopLoss=side==='BUY'?price-risk:price+risk;
 const takeProfits=[1,2,3,4,5].map(n=>side==='BUY'?price+risk*n:price-risk*n);
 return {symbol:market.symbol,provider:market.provider,price,side,score:Math.round(Math.max(0,Math.min(100,score))),entry:price,stopLoss,takeProfits,rsi:strength,ema9:fast,ema21:slow,macd:momentum,bollinger:bb,reasons,createdAt:new Date().toISOString(),mode:'RULE_BASED_PAPER_ONLY',notice:'امتیاز الگوریتمی است؛ مدل AI آموزش‌دیده یا تضمین سود نیست.'};
}
module.exports={analyze};

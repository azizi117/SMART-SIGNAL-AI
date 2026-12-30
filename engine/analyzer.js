const {ema,sma,rsi,macd,bands,atr,supportResistance,fibonacci}=require('./indicators');

function analyze(market){
 const candles=market.candles||[],c=candles.map(x=>Number(x.close)),price=c.at(-1);
 if(c.length<50||!Number.isFinite(price)||price<=0)throw new Error('برای تحلیل معتبر حداقل ۵۰ کندل لازم است');
 const fast=ema(c,9),slow=ema(c,21),strength=rsi(c),momentum=macd(c),bb=bands(c),average=sma(c,50),volatility=atr(candles),sr=supportResistance(candles),fib=fibonacci(candles);
 const last=candles.at(-1),previous=candles.slice(-21,-1);
 let points=0;const reasons=[],strategies=[];
 const vote=(name,weight,direction,reason)=>{
  if(!direction)return;
  points+=weight*direction;
  strategies.push({name,direction:direction>0?'BUY':'SELL',weight});
  reasons.push(reason);
 };
 // 1) EMA trend alignment.
 vote('EMA trend',12,fast>slow?1:fast<slow?-1:0,fast>slow?'روند EMA 9/21 صعودی است':fast<slow?'روند EMA 9/21 نزولی است':'');
 // 2) SMA50 market regime.
 vote('SMA50 regime',8,average!==null?(price>average?1:price<average?-1:0):0,average!==null?(price>average?'قیمت بالای SMA 50 است':'قیمت زیر SMA 50 است'):'');
 // 3) RSI momentum, avoiding overbought/oversold chasing.
 vote('RSI momentum',8,strength!==null?(strength>=52&&strength<=68?1:strength<=48&&strength>=32?-1:0):0,
  strength!==null&&strength>=52&&strength<=68?'RSI مومنتوم صعودی را تأیید می‌کند':strength!==null&&strength<=48&&strength>=32?'RSI مومنتوم نزولی را تأیید می‌کند':'');
 // 4) MACD momentum.
 vote('MACD',10,momentum?.histogram>0?1:momentum?.histogram<0?-1:0,momentum?.histogram>0?'هیستوگرام MACD مثبت است':momentum?.histogram<0?'هیستوگرام MACD منفی است':'');
 // 5) Bollinger midline trend confirmation.
 vote('Bollinger midline',6,bb?(price>bb.middle?1:price<bb.middle?-1:0):0,bb?(price>bb.middle?'قیمت بالای خط میانی باند بولینگر است':'قیمت زیر خط میانی باند بولینگر است'):'');
 // 6) Last-candle body confirmation.
 const body=Number(last.close)-Number(last.open);
 const range=Math.max(Number(last.high)-Number(last.low),Number.EPSILON);
 const bodyRatio=Math.abs(body)/range;
 vote('Candle confirmation',6,bodyRatio>=0.55?(body>0?1:-1):0,bodyRatio>=0.55?(body>0?'کندل اخیر تأیید صعودی دارد':'کندل اخیر تأیید نزولی دارد'):'');
 // 7) 20-candle breakout. The current candle is excluded from the reference range.
 if(previous.length===20){
  const priorHigh=Math.max(...previous.map(x=>Number(x.high)));
  const priorLow=Math.min(...previous.map(x=>Number(x.low)));
  vote('Range breakout',8,price>priorHigh?1:price<priorLow?-1:0,price>priorHigh?'شکست سقف ۲۰ کندل اخیر':price<priorLow?'شکست کف ۲۰ کندل اخیر':'');
 }
 const score=Math.max(0,Math.min(100,Math.round(50+points)));
 const side=score>=68?'BUY':score<=32?'SELL':'WAIT';
 const agreement=strategies.filter(x=>x.direction===side).length;
 const risk=Math.max(volatility||0,price*.008,Math.abs(price-(slow||price))*.8);
 const stopLoss=side==='BUY'?price-risk:price+risk;
 const takeProfits=[1,2,3,4,5].map(n=>side==='BUY'?price+risk*n:price-risk*n);
 const riskReward=side==='WAIT'?null:takeProfits.map(x=>Number((Math.abs(x-price)/Math.abs(price-stopLoss)).toFixed(2)));
 const nearestLevel=side==='BUY'?sr?.resistance:sr?.support;
 const roomToLevel=Number.isFinite(nearestLevel)?Math.abs(nearestLevel-price):null;
 return {symbol:market.symbol,provider:market.provider,interval:market.interval||'1h',price,side,score,confidence:side==='SELL'?100-score:score,
  agreementCount:agreement,strategyCount:strategies.length,strategies,entry:price,stopLoss,takeProfits,riskReward,
  rsi:strength,ema9:fast,ema21:slow,sma50:average,macd:momentum,bollinger:bb,atr:volatility,
  supportResistance:sr,fibonacci:fib,nearestSupportResistance:nearestLevel??null,roomToNearestLevel:roomToLevel,
  reasons,createdAt:new Date().toISOString(),mode:'MULTI_STRATEGY_RULE_BASED_PAPER_ONLY',
  notice:'امتیاز هم‌جهتی استراتژی‌ها احتمال برد نیست؛ بک‌تست محدود به داده تاریخی موجود است و سود یا نرخ برد آینده را تضمین نمی‌کند.'};
}
module.exports={analyze};

const {ema,sma,rsi,macd,bands,atr,supportResistance,fibonacci}=require('./indicators');

function analyze(market){
 const candles=Array.isArray(market.candles)?market.candles:[];
 const c=candles.map(x=>Number(x.close));
 const price=c.at(-1);
 if(candles.length<80||!Number.isFinite(price)||price<=0)throw new Error('برای استراتژی جدید حداقل ۸۰ کندل معتبر لازم است');
 if(candles.some((x,i)=>![x.open,x.high,x.low,x.close].every(n=>Number.isFinite(Number(n))&&Number(n)>0)||Number(x.high)<Math.max(Number(x.open),Number(x.close),Number(x.low))||Number(x.low)>Math.min(Number(x.open),Number(x.close),Number(x.high))))throw new Error('داده کندل نامعتبر است');

 const e9=ema(c,9),e21=ema(c,21),e50=ema(c,50),e50Prev=ema(c.slice(0,-5),50);
 const strength=rsi(c),priorRsi=rsi(c.slice(0,-3)),momentum=macd(c),priorMacd=macd(c.slice(0,-2));
 const bb=bands(c),volatility=atr(candles),sr=supportResistance(candles),fib=fibonacci(candles);
 const last=candles.at(-1),prev=candles.at(-2);
 const body=Number(last.close)-Number(last.open);
 const range=Math.max(Number(last.high)-Number(last.low),Number.EPSILON);
 const bodyRatio=Math.abs(body)/range;
 const closeLocation=(Number(last.close)-Number(last.low))/range;
 const recent=candles.slice(-21,-1);
 const priorHigh=Math.max(...recent.map(x=>Number(x.high)));
 const priorLow=Math.min(...recent.map(x=>Number(x.low)));
 const recentLows=candles.slice(-10,-5).map(x=>Number(x.low));
 const latestLows=candles.slice(-5).map(x=>Number(x.low));
 const recentHighs=candles.slice(-10,-5).map(x=>Number(x.high));
 const latestHighs=candles.slice(-5).map(x=>Number(x.high));
 const higherLows=Math.min(...latestLows)>Math.min(...recentLows);
 const lowerHighs=Math.max(...latestHighs)<Math.max(...recentHighs);
 const candleRange=range;
 const atrRatio=volatility/price;
 const priorAtr=atr(candles.slice(0,-5));
 const priorRanges=candles.slice(-21,-1).map(x=>Number(x.high)-Number(x.low));
 const averageRange=priorRanges.reduce((a,b)=>a+b,0)/Math.max(1,priorRanges.length);
 const fiveBarMove=price-Number(candles.at(-6).close);
 const votes=[];
 const add=(group,name,buy,sell,detail)=>{
  const direction=buy&&!sell?'BUY':sell&&!buy?'SELL':'NEUTRAL';
  votes.push({group,name,direction,detail});
 };
 // 1–4: Trend structure.
 add('TREND','EMA 9/21',e9>e21,e9<e21,'هم‌جهتی میانگین‌های سریع');
 add('TREND','EMA 21/50',e21>e50,e21<e50,'جهت روند میان‌مدت');
 add('TREND','Price vs EMA50',price>e50,price<e50,'موقعیت قیمت نسبت به روند');
 add('TREND','EMA50 slope',e50>e50Prev,e50<e50Prev,'شیب میانگین ۵۰');
 // 5–8: Momentum.
 add('MOMENTUM','RSI regime',strength>=52&&strength<=68,strength<=48&&strength>=32,'مومنتوم بدون تعقیب اشباع');
 add('MOMENTUM','RSI slope',strength>priorRsi,strength<priorRsi,'تغییر مومنتوم RSI');
 add('MOMENTUM','MACD histogram',momentum?.histogram>0,momentum?.histogram<0,'جهت هیستوگرام MACD');
 add('MOMENTUM','MACD expansion',momentum?.histogram>priorMacd?.histogram,momentum?.histogram<priorMacd?.histogram,'شتاب هیستوگرام MACD');
 // 9–12: Market structure.
 add('STRUCTURE','20-bar breakout',price>priorHigh,price<priorLow,'شکست محدوده ۲۰ کندل کامل قبلی');
 add('STRUCTURE','Swing structure',higherLows,lowerHighs,'ساختار سقف/کف پنج کندل');
 add('STRUCTURE','Close progression',Number(last.close)>Number(prev.close),Number(last.close)<Number(prev.close),'پیشروی قیمت نسبت به کندل قبل');
 add('STRUCTURE','Bollinger midline',bb&&price>bb.middle,bb&&price<bb.middle,'جایگاه نسبت به میانه باند');
 // 13–15: Directional volatility confirmation; tradability remains a separate hard filter.
 add('VOLATILITY','ATR expansion with direction',volatility>priorAtr&&body>0,volatility>priorAtr&&body<0,'افزایش دامنه واقعی همراه با جهت کندل');
 add('VOLATILITY','Range expansion with direction',candleRange>averageRange*1.1&&body>0,candleRange>averageRange*1.1&&body<0,'گسترش دامنه همراه با جهت حرکت');
 add('VOLATILITY','Normalized five-bar impulse',fiveBarMove>volatility*0.5,fiveBarMove< -volatility*0.5,'شتاب پنج‌کندلی نسبت به ATR');
 // 16–18: Candle confirmation.
 add('PRICE_ACTION','Candle body direction',body>0,body<0,'جهت بدنه کندل');
 add('PRICE_ACTION','Body strength',body>0&&bodyRatio>=0.55,body<0&&bodyRatio>=0.55,'قدرت بدنه کندل');
 add('PRICE_ACTION','Close location',closeLocation>=0.7,closeLocation<=0.3,'محل بسته‌شدن در دامنه کندل');

 const buyVotes=votes.filter(x=>x.direction==='BUY').length;
 const sellVotes=votes.filter(x=>x.direction==='SELL').length;
 const groupNames=['TREND','MOMENTUM','STRUCTURE','VOLATILITY','PRICE_ACTION'];
 const strategyVotes=groupNames.map(group=>{
  const items=votes.filter(x=>x.group===group);
  const buy=items.filter(x=>x.direction==='BUY').length;
  const sell=items.filter(x=>x.direction==='SELL').length;
  return {name:group,buy,sell,direction:buy>sell?'BUY':sell>buy?'SELL':'NEUTRAL'};
 });
 // Four independent strategy families: trend, momentum, structure, and price-action/volatility.
 const families=[
  {name:'TREND',direction:strategyVotes[0].direction},
  {name:'MOMENTUM',direction:strategyVotes[1].direction},
  {name:'STRUCTURE',direction:strategyVotes[2].direction},
  {name:'PRICE_ACTION_VOLATILITY',direction:(strategyVotes[3].direction===strategyVotes[4].direction?strategyVotes[3].direction:'NEUTRAL')}
 ];
 const buyStrategies=families.filter(x=>x.direction==='BUY').length;
 const sellStrategies=families.filter(x=>x.direction==='SELL').length;
 const tradable=Number.isFinite(volatility)&&volatility>0&&atrRatio>=0.00015&&atrRatio<=0.025&&candleRange<=volatility*2.5;
 const side=tradable&&buyStrategies>=3?'BUY':tradable&&sellStrategies>=3?'SELL':'WAIT';
 const aligned=side==='BUY'?buyStrategies:side==='SELL'?sellStrategies:Math.max(buyStrategies,sellStrategies);
 const score=Math.max(0,Math.min(100,Math.round(50+(buyStrategies-sellStrategies)/4*50)));
 const confidence=side==='SELL'?100-score:score;
 const risk=Math.max(volatility*1.5,price*0.0005);
 const stopLoss=side==='BUY'?price-risk:side==='SELL'?price+risk:null;
 const takeProfits=side==='WAIT'?[]:[2,3,4].map(n=>side==='BUY'?price+risk*n:price-risk*n);
 const nearestLevel=side==='BUY'?sr?.resistance:sr?.support;
 return {
  symbol:market.symbol,provider:market.provider,interval:market.interval||'10m',price,side,score,confidence,
  agreementCount:aligned,strategyCount:4,confirmationCount:aligned,confirmationRequired:3,
  confirmationGroups:strategyVotes.filter(x=>x.direction!=='NEUTRAL').length,
  strategies:families.map(x=>({...x})),indicatorChecks:votes.map(x=>({name:x.name,group:x.group,direction:x.direction})),
  entry:price,stopLoss,takeProfits,riskReward:side==='WAIT'?[]:[2,3,4],
  rsi:strength,ema9:e9,ema21:e21,sma50:e50,macd:momentum,bollinger:bb,atr:volatility,
  supportResistance:sr,fibonacci:fib,nearestSupportResistance:nearestLevel??null,
  reasons:votes.filter(x=>x.direction===side).map(x=>x.detail),
  mode:'FOUR_STRATEGY_3_OF_4_PAPER_ONLY',
  notice:'چهار خانواده استراتژی بررسی می‌شوند و حداقل سه تأیید هم‌جهت لازم است؛ امتیاز احتمال برد نیست و نتیجه آینده را تضمین نمی‌کند.'
 };
}
module.exports={analyze};

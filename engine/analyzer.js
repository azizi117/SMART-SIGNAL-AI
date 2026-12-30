const {ema,rsi,macd,bands,atr,supportResistance,fibonacci}=require('./indicators');

const clamp=(v,min=0,max=100)=>Math.max(min,Math.min(max,v));
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const candleSide=(c)=>c.close>c.open?'BUY':c.close<c.open?'SELL':'NEUTRAL';
function pivots(candles,span=2){
 const highs=[],lows=[];
 for(let i=span;i<candles.length-span;i++){
  const x=candles[i],left=candles.slice(i-span,i),right=candles.slice(i+1,i+span+1);
  if(left.every(y=>x.high>y.high)&&right.every(y=>x.high>=y.high))highs.push({index:i,price:x.high});
  if(left.every(y=>x.low<y.low)&&right.every(y=>x.low<=y.low))lows.push({index:i,price:x.low});
 }
 return {highs,lows};
}
function analyze(market){
 const candles=(Array.isArray(market.candles)?market.candles:[]).filter(x=>[x.time,x.open,x.high,x.low,x.close].every(v=>Number.isFinite(Number(v))));
 const c=candles.map(x=>Number(x.close)),n=candles.length,price=c.at(-1);
 if(n<200||!Number.isFinite(price)||price<=0)throw new Error('برای EMA200 و تحلیل شش استراتژی حداقل ۲۰۰ کندل بسته و معتبر لازم است');
 if(candles.some(x=>x.open<=0||x.high<Math.max(x.open,x.close,x.low)||x.low>Math.min(x.open,x.close,x.high)))throw new Error('داده کندل نامعتبر است');
 const bars=candles.map(x=>({...x,open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close),volume:Number(x.volume)||0}));
 const last=bars.at(-1),prev=bars.at(-2),body=last.close-last.open,range=Math.max(last.high-last.low,1e-12),bodyRatio=Math.abs(body)/range,closePos=(last.close-last.low)/range;
 const e20=ema(c,20),e50=ema(c,50),e200=ema(c,200),r=rsi(c),rPrev=rsi(c.slice(0,-3)),m=macd(c),mPrev=macd(c.slice(0,-2)),vol=atr(bars),priorAtr=atr(bars.slice(0,-5));
 const sr=supportResistance(bars,60),recent=bars.slice(-61,-1),priorHigh=Math.max(...recent.map(x=>x.high)),priorLow=Math.min(...recent.map(x=>x.low));
 const piv=pivots(bars.slice(-80),2),swingHighs=piv.highs.slice(-4),swingLows=piv.lows.slice(-4);
 const latestHigh=swingHighs.at(-1)?.price,previousHigh=swingHighs.at(-2)?.price,latestLow=swingLows.at(-1)?.price,previousLow=swingLows.at(-2)?.price;
 const volAvg=mean(bars.slice(-21,-1).map(x=>x.volume)),volumeAvailable=volAvg>0&&last.volume>0;
 const votes=[];
 const add=(strategy,name,buy,sell,detail,weight=1)=>votes.push({strategy,name,direction:buy&&!sell?'BUY':sell&&!buy?'SELL':'NEUTRAL',detail,weight});
 // 1) Price action: engulfing, pin bars, structure break and rejection.
 const bullEngulf=prev.close<prev.open&&last.close>last.open&&last.open<=prev.close&&last.close>=prev.open;
 const bearEngulf=prev.close>prev.open&&last.close<last.open&&last.open>=prev.close&&last.close<=prev.open;
 const lowerWick=Math.min(last.open,last.close)-last.low,upperWick=last.high-Math.max(last.open,last.close);
 const bullPin=lowerWick>=Math.max(bodyRatio*range*1.8,range*.5)&&closePos>.65;
 const bearPin=upperWick>=Math.max(bodyRatio*range*1.8,range*.5)&&closePos<.35;
 const bullBos=last.close>priorHigh,bearBos=last.close<priorLow;
 const paBuy=(bullEngulf||bullPin||bullBos)&&last.close>prev.close;
 const paSell=(bearEngulf||bearPin||bearBos)&&last.close<prev.close;
 add('PRICE_ACTION','Engulfing / Pin Bar / BOS',paBuy,paSell,'تأیید کندلی و شکست ساختار قیمت',1.2);
 // 2) Breakout and retest. A real volume confirmation is mandatory when volume exists.
 const priorResistance=Math.max(...bars.slice(-31,-2).map(x=>x.high)),priorSupport=Math.min(...bars.slice(-31,-2).map(x=>x.low));
 const brokeUp=bars.slice(-4,-1).some(x=>x.close>priorResistance),brokeDown=bars.slice(-4,-1).some(x=>x.close<priorSupport);
 const retestUp=brokeUp&&last.low<=priorResistance*1.003&&last.close>priorResistance&&last.close>last.open;
 const retestDown=brokeDown&&last.high>=priorSupport*.997&&last.close<priorSupport&&last.close<last.open;
 const volumeOk=!volumeAvailable||last.volume>=volAvg*1.25;
 add('BREAKOUT_RETEST','Breakout + retest + volume',retestUp&&volumeOk,retestDown&&volumeOk,'شکست، پولبک و تأیید حجم؛ نبود حجم معتبر باعث خنثی‌شدن تأیید است',1.2);
 // 3) Liquidity sweep / SMC: equal liquidity, sweep, CHoCH/BOS and simple OB/FVG confluence.
 const eqHigh=recent.filter(x=>Math.abs(x.high-priorHigh)/priorHigh<.0015).length>=2;
 const eqLow=recent.filter(x=>Math.abs(x.low-priorLow)/priorLow<.0015).length>=2;
 const sweepLow=last.low<priorLow&&last.close>priorLow&&last.close>last.open;
 const sweepHigh=last.high>priorHigh&&last.close<priorHigh&&last.close<last.open;
 const bullChoch=Number.isFinite(previousHigh)&&last.close>previousHigh;
 const bearChoch=Number.isFinite(previousLow)&&last.close<previousLow;
 const fvgBull=n>=3&&bars.at(-1).low>bars.at(-3).high,fvgBear=n>=3&&bars.at(-1).high<bars.at(-3).low;
 const obBull=bars.slice(-8,-1).some((x,i,a)=>x.close<x.open&&a.slice(i+1).some(y=>y.close>x.high));
 const obBear=bars.slice(-8,-1).some((x,i,a)=>x.close>x.open&&a.slice(i+1).some(y=>y.close<x.low));
 const smcBuy=sweepLow&&(bullChoch||fvgBull||obBull||eqLow),smcSell=sweepHigh&&(bearChoch||fvgBear||obBear||eqHigh);
 add('LIQUIDITY_SMC','Liquidity sweep / CHoCH / OB / FVG',smcBuy,smcSell,'جمع‌آوری نقدینگی و تغییر ساختار همراه با هم‌پوشانی ناحیه',1.25);
 // 4) EMA 20/50/200 directional regime and fresh cross.
 const prev20=ema(c.slice(0,-1),20),prev50=ema(c.slice(0,-1),50);
 const emaBuy=e20>e50&&e50>e200&&price>e20&&prev20<=prev50;
 const emaSell=e20<e50&&e50<e200&&price<e20&&prev20>=prev50;
 const emaTrendBuy=e20>e50&&e50>e200&&price>e50,emaTrendSell=e20<e50&&e50<e200&&price<e50;
 add('EMA','EMA20/50/200 trend and cross',emaBuy||emaTrendBuy,emaSell||emaTrendSell,'روند و تقاطع EMA20/50 با فیلتر EMA200',1.25);
 // 5) RSI divergence using confirmed swing lows/highs, plus non-extreme RSI regime.
 const rsiSeries=[];
 for(let i=Math.max(20,n-50);i<n;i++)rsiSeries.push({index:i,value:rsi(c.slice(0,i+1))});
 const rsiAt=i=>rsiSeries.find(x=>x.index===i)?.value;
 const lowPairs=swingLows.slice(-2),highPairs=swingHighs.slice(-2);
 const bullishDiv=lowPairs.length===2&&lowPairs[1].price<lowPairs[0].price&&rsiAt(lowPairs[1].index+Math.max(0,n-80))>rsiAt(lowPairs[0].index+Math.max(0,n-80));
 const bearishDiv=highPairs.length===2&&highPairs[1].price>highPairs[0].price&&rsiAt(highPairs[1].index+Math.max(0,n-80))<rsiAt(highPairs[0].index+Math.max(0,n-80));
 const rsiBuy=bullishDiv&&r<55&&last.close>prev.high,rsiSell=bearishDiv&&r>45&&last.close<prev.low;
 add('RSI_DIVERGENCE','RSI divergence + price confirmation',rsiBuy,rsiSell,'واگرایی RSI با تأیید شکست کندل قبلی؛ RSI فعلی '+Number(r).toFixed(1),1.1);
 // 6) Supply / demand zones: fresh origin impulse and first revisit.
 const zones=[];
 for(let i=Math.max(5,n-80);i<n-3;i++){
  const base=bars[i],next=bars[i+1],impulse=Math.abs(next.close-next.open);
  if(impulse>vol*.8&&Math.abs(base.close-base.open)<vol*.45){
   if(next.close>base.high)zones.push({type:'DEMAND',low:base.low,high:base.high,index:i});
   if(next.close<base.low)zones.push({type:'SUPPLY',low:base.low,high:base.high,index:i});
  }
 }
 const demand=zones.filter(z=>z.type==='DEMAND'&&z.index<n-1).at(-1),supply=zones.filter(z=>z.type==='SUPPLY'&&z.index<n-1).at(-1);
 const demandFresh=demand&&!bars.slice(demand.index+2,-1).some(x=>x.low<=demand.high&&x.high>=demand.low);
 const supplyFresh=supply&&!bars.slice(supply.index+2,-1).some(x=>x.high>=supply.low&&x.low<=supply.high);
 const demandReaction=demandFresh&&last.low<=demand.high&&last.close>demand.high&&last.close>last.open;
 const supplyReaction=supplyFresh&&last.high>=supply.low&&last.close<supply.low&&last.close<last.open;
 add('SUPPLY_DEMAND','Fresh zone retest and reaction',demandReaction,supplyReaction,'واکنش به ناحیه تازه عرضه/تقاضا',1.15);

 const strategyNames=['PRICE_ACTION','BREAKOUT_RETEST','LIQUIDITY_SMC','EMA','RSI_DIVERGENCE','SUPPLY_DEMAND'];
 const strategies=strategyNames.map(name=>{const v=votes.find(x=>x.strategy===name);return {name,direction:v.direction,detail:v.detail,weight:v.weight};});
 const buy=strategies.filter(x=>x.direction==='BUY').length,sell=strategies.filter(x=>x.direction==='SELL').length;
 const buyWeight=strategies.filter(x=>x.direction==='BUY').reduce((s,x)=>s+x.weight,0),sellWeight=strategies.filter(x=>x.direction==='SELL').reduce((s,x)=>s+x.weight,0);
 const emaRegime=emaTrendBuy?'BUY':emaTrendSell?'SELL':'NEUTRAL';
 const hardTrendOk=(buyWeight>sellWeight&&emaRegime==='BUY')||(sellWeight>buyWeight&&emaRegime==='SELL');
 const atrRatio=vol/price,tradable=Number.isFinite(vol)&&vol>0&&atrRatio>=.00015&&atrRatio<=.025&&range<=vol*2.5;
 const side=tradable&&hardTrendOk&&Math.max(buy,sell)>=3&&Math.abs(buy-sell)>=2?(buy>sell?'BUY':'SELL'):'WAIT';
 const alignWeight=side==='BUY'?buyWeight:side==='SELL'?sellWeight:Math.max(buyWeight,sellWeight);
 const score=side==='WAIT'?Math.round(50+Math.abs(buyWeight-sellWeight)*4):clamp(Math.round(45+alignWeight*7));
 const risk=Math.max(vol*1.5,price*.0005),entry=price;
 const stopLoss=side==='BUY'?entry-risk:side==='SELL'?entry+risk:null;
 const takeProfits=side==='WAIT'?[]:[1,2,3].map(mult=>side==='BUY'?entry+risk*mult:entry-risk*mult);
 return {symbol:market.symbol,provider:market.provider,marketType:market.marketType,interval:market.interval||'10m',price,side,score,confidence:score,
  entry,stopLoss,takeProfits,riskReward:side==='WAIT'?[]:[1,2,3],strategyCount:6,agreementCount:side==='BUY'?buy:side==='SELL'?sell:Math.max(buy,sell),confirmationCount:side==='BUY'?buy:side==='SELL'?sell:Math.max(buy,sell),confirmationRequired:3,
  strategies,indicatorChecks:votes.map(x=>({name:x.name,strategy:x.strategy,direction:x.direction})),ema20:e20,ema50:e50,ema200:e200,rsi:r,macd:m,atr:vol,supportResistance:sr,fibonacci:fibonacci(bars),
  regime:emaRegime,volumeConfirmed:volumeAvailable?last.volume>=volAvg*1.25:null,trendConflict:!hardTrendOk,
  reasons:side==='WAIT'?['عدم تأیید هم‌جهت حداقل سه استراتژی و روند EMA20/50/200؛ سیگنال صادر نشد']:strategies.filter(x=>x.direction===side).map(x=>x.name+': '+x.detail),
  invalidation:side==='BUY'?'بسته‌شدن کندل زیر ناحیه تقاضا یا حد ضرر':side==='SELL'?'بسته‌شدن کندل بالای ناحیه عرضه یا حد ضرر':'تا زمان تکمیل تأییدها ورود ممنوع',
  mode:'SIX_STRATEGY_CONFLUENCE_PAPER_ONLY',notice:'امتیاز اطمینان فقط امتیاز هم‌جهتی استراتژی‌هاست، نه احتمال برد؛ این سیستم باید پیش از هر استفاده واقعی بک‌تست و فورواردتست شود.'};
}
module.exports={analyze};

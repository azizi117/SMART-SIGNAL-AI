const {market}=require('./market');
const {analyze}=require('../../engine/analyzer');
const {trainAndPredict}=require('./ml');

const FRAMES=[{interval:'15m',weight:0.2},{interval:'1h',weight:0.5},{interval:'4h',weight:0.3}];
function direction(a){return a.side==='BUY'?1:a.side==='SELL'?-1:0;}

async function analyzeMulti(symbol,marketType='spot'){
 const frames=await Promise.all(FRAMES.map(async f=>{
  const data=await market(symbol,f.interval,f.interval==='1h'?500:160,marketType);
  return {...analyze(data),weight:f.weight,candles:data.candles};
 }));
 const weighted=frames.reduce((sum,f)=>sum+direction(f)*f.weight,0);
 const weightedSide=weighted>=0.35?'BUY':weighted<=-0.35?'SELL':'WAIT';
 const consensus=Math.round(Math.abs(weighted)*100);
 const base=frames.find(f=>f.interval==='1h');
 const ml=trainAndPredict(base.candles);
 const side=ml.ready&&ml.side===weightedSide?weightedSide:'WAIT';
 const sideValue=weightedSide==='BUY'?1:weightedSide==='SELL'?-1:0;
 const aligned=frames.filter(f=>direction(f)===sideValue&&weightedSide!=='WAIT').length;
 const reasons=[
  'هم‌جهتی تایم‌فریم‌ها: '+aligned+' از 3',
  'فیلتر یادگیری ماشین: '+ml.reason,
  ...frames.map(f=>f.interval+' · '+f.side+' · امتیاز '+f.score)
 ];
 return {
  symbol,marketType,side,consensus,score:side==='WAIT'?Math.min(59,Math.round((base.score*0.55)+(consensus*0.45))):Math.round((base.score*0.35)+(consensus*0.25)+(ml.confidence*0.4)),
  entry:base.price,stopLoss:side==='BUY'?base.price-Math.max(base.atr||0,base.price*.008,Math.abs(base.price-(base.ema21||base.price))*.8):side==='SELL'?base.price+Math.max(base.atr||0,base.price*.008,Math.abs(base.price-(base.ema21||base.price))*.8):null,
  takeProfits:side==='WAIT'?[]:[1,2,3,4,5].map(n=>side==='BUY'?base.price+Math.max(base.atr||0,base.price*.008,Math.abs(base.price-(base.ema21||base.price))*.8)*n:base.price-Math.max(base.atr||0,base.price*.008,Math.abs(base.price-(base.ema21||base.price))*.8)*n),
  riskReward:side==='WAIT'?null:[1,2,3,4,5],price:base.price,frames:frames.map(f=>({
   interval:f.interval,side:f.side,score:f.score,rsi:f.rsi,weight:f.weight
  })),reasons,ai:ml,createdAt:new Date().toISOString(),mode:'MULTI_TIMEFRAME_ML_GATED_PAPER_ONLY',
  notice:'صدور سیگنال PRO نیازمند توافق تایم‌فریم‌ها و مدل یادگیری ماشین است؛ فقط آزمایشی و بدون تضمین سود.'
 };
}

function simulateBacktest(candles,market){
 const trades=[];let equityR=0,peak=0,maxDrawdownR=0;
 let i=80;
 while(i<candles.length-2&&trades.length<300){
  const prefix=candles.slice(0,i+1);
  const signal=analyze({...market,candles:prefix,last:prefix.at(-1).close});
  if(signal.side==='WAIT'||signal.score<60&&signal.score>40){i++;continue;}
  let outcome='TIME',r=0,exitIndex=Math.min(candles.length-1,i+48);
  for(let j=i+1;j<=exitIndex;j++){
   const bar=candles[j];
   const stopHit=signal.side==='BUY'?bar.low<=signal.stopLoss:bar.high>=signal.stopLoss;
   const target=signal.takeProfits[0];
   const targetHit=signal.side==='BUY'?bar.high>=target:bar.low<=target;
   // Conservative ordering: if both levels trade in one candle, count the stop first.
   if(stopHit){outcome='LOSS';r=-1;exitIndex=j;break;}
   if(targetHit){outcome='WIN';r=1;exitIndex=j;break;}
  }
  trades.push({side:signal.side,score:signal.score,outcome,r,entryTime:candles[i].time,exitTime:candles[exitIndex].time});
  equityR+=r;peak=Math.max(peak,equityR);maxDrawdownR=Math.max(maxDrawdownR,peak-equityR);
  i=Math.max(i+1,exitIndex+1);
 }
 const wins=trades.filter(t=>t.outcome==='WIN').length;
 const losses=trades.filter(t=>t.outcome==='LOSS').length;
 const timed=trades.length-wins-losses;
 return {
  symbol:market.symbol,interval:market.interval,marketType:market.marketType,
  candleCount:candles.length,tradeCount:trades.length,wins,losses,timed,
  winRate:trades.length?Number((wins/trades.length*100).toFixed(2)):0,
  netR:Number(equityR.toFixed(2)),maxDrawdownR:Number(maxDrawdownR.toFixed(2)),
  averageR:trades.length?Number((equityR/trades.length).toFixed(3)):0,
  method:'Historical candle simulation; one open position at a time; stop is prioritized when stop and TP1 occur in the same candle.',
  trades:trades.slice(-30),mode:'BACKTEST_PAPER_ONLY'
 };
}

async function backtest(symbol,interval='1h',marketType='spot'){
 const data=await market(symbol,interval,500,marketType);
 return simulateBacktest(data.candles,data);
}
module.exports={analyzeMulti,backtest};

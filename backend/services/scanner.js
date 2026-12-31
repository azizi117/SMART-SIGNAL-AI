const crypto=require('crypto');
const {market,exchangeInfo,ticker24h}=require('./market');
const {analyze}=require('../../engine/analyzer');
const telegram=require('./telegram');
const {analyzeMulti,backtest}=require('./pro');
const forex=require('./forex');

const jobs=new Map();
let activeJobId=null;
const JOB_TTL=30*60*1000;

function snapshot(job){
 return {
  id:job.id,status:job.status,marketType:job.marketType,interval:job.interval||'10m',
  scanned:job.completed,total:job.total,successful:job.results.length,selectedCount:Array.isArray(job.selectedSignals)?job.selectedSignals.length:0,selectedSignals:job.selectedSignals||[],failed:job.failed,
  percent:job.total?Math.round(job.completed/job.total*100):0,
  results:job.status==='completed'?job.results.sort((a,b)=>b.score-a.score).slice(0,100):[],
  errors:job.errors.slice(0,30),createdAt:job.createdAt,updatedAt:job.updatedAt,
  mode:'PAPER_ONLY',error:job.error||null
 };
}

async function runJob(job,selected){
 try{
  job.status='running';job.updatedAt=new Date().toISOString();
  const types=[...new Set(selected.map(x=>x.marketType))];
  const tickerResults=await Promise.all(types.map(async type=>{
   try{return [type,await ticker24h(type)];}
   catch(e){job.errors.push({marketType:type,error:'دریافت تغییر ۲۴ ساعته ناموفق بود'});return [type,[]];}
  }));
  const tickerMaps=new Map(tickerResults.map(([type,rows])=>[type,new Map(rows.map(x=>[x.symbol,x.change24h]))]));
  let index=0;
  async function worker(){
   while(true){
    const current=index++;
    if(current>=selected.length)return;
    const item=selected[current];
    try{
     const data=await market(item.symbol,'10m',250,item.marketType);
     const signal=analyze(data);
     const enriched={...signal,marketType:item.marketType,change24h:tickerMaps.get(item.marketType)?.get(item.symbol)??null};
     enriched.signalCandleTime=data.candles.at(-1).time;
     job.results.push(enriched);
    }catch(e){
     job.failed++;
     if(job.errors.length<200)job.errors.push({symbol:item.symbol,marketType:item.marketType,error:String(e.message||'Market data error').slice(0,160)});
    }finally{
     job.completed++;
     job.updatedAt=new Date().toISOString();
    }
   }
  }
  await Promise.all(Array.from({length:5},worker));
  job.results.sort((a,b)=>b.score-a.score);
  const shortlist=job.results.filter(x=>x.side==='BUY'||x.side==='SELL')
   .map(x=>({...x,baseConfidence:Number(x.confidence??x.score)}))
   .filter(x=>x.baseConfidence>=70).sort((a,b)=>b.baseConfidence-a.baseConfidence).slice(0,4);
  const evaluated=[];
  let cursor=0;
  async function evaluateWorker(){
   while(cursor<shortlist.length){
    const candidate=shortlist[cursor++];
    try{
     const [multi,historical]=await Promise.all([
      analyzeMulti(candidate.symbol,candidate.marketType),
      backtest(candidate.symbol,'10m',candidate.marketType)
     ]);
     if(multi.side!==candidate.side||multi.consensus<35||historical.tradeCount<10||historical.netR<=0)continue;
     const rank=historical.winRate*0.6+multi.consensus*0.25+candidate.baseConfidence*0.15;
     evaluated.push({...candidate,score:candidate.score,confidence:Math.round(candidate.baseConfidence),rankScore:Number(rank.toFixed(2)),
      historicalWinRate:historical.winRate,historicalTrades:historical.tradeCount,
      historicalNetR:historical.netR,consensus:multi.consensus,interval:'10m'});
    }catch(error){console.warn('Candidate validation failed:',candidate.symbol,String(error.message||error).slice(0,120));}
   }
  }
  await Promise.all(Array.from({length:3},evaluateWorker));
  evaluated.sort((a,b)=>b.rankScore-a.rankScore);
  const selectedSignals=evaluated.slice(0,2);
  if(telegram.status().enabled&&telegram.marketIsEnabled('futures')){
   for(const signal of selectedSignals){
    try{
     const outboundSignal={...signal,signalCreatedAt:new Date().toISOString()};
     const result=await telegram.publishSignal(outboundSignal);
     if(result.sent&&result.messageId)telegram.trackSignal(outboundSignal,result.messageId);
     console.log('Telegram selected signal:',signal.symbol,signal.side,'historical win rate',signal.historicalWinRate,'sent',!!result.sent);
    }catch(error){console.warn('Telegram signal delivery failed:',signal.symbol,String(error.message||error).slice(0,160));}
   }
  }
  job.selectedSignals=selectedSignals.map(x=>({symbol:x.symbol,side:x.side,rankScore:x.rankScore,backtestWinRate:x.historicalWinRate,backtestTrades:x.historicalTrades,consensus:x.consensus}));
  job.status='completed';job.updatedAt=new Date().toISOString();
 }catch(e){
  job.status='failed';job.error='اسکن بازار ناموفق شد؛ منبع داده را بررسی کنید.';job.updatedAt=new Date().toISOString();
 }finally{
  if(activeJobId===job.id)activeJobId=null;
 }
}

async function startScan(marketType='both'){
 if(!['spot','futures','both'].includes(marketType))throw new Error('نوع بازار نامعتبر است');
 for(const [id,job] of jobs){if(Date.now()-new Date(job.createdAt).getTime()>JOB_TTL)jobs.delete(id);}
 if(activeJobId){
  const current=jobs.get(activeJobId);
  if(current&&['queued','running'].includes(current.status)){
   if(current.marketType===marketType)return snapshot(current);
   throw new Error('یک اسکن دیگر در حال اجراست؛ ابتدا منتظر پایان آن بمانید.');
  }
 }
 const info=await exchangeInfo();
 const spot=marketType==='futures'?[]:(Array.isArray(info.symbols)?info.symbols:[])
  .filter(x=>x.status==='TRADING'&&x.quoteAsset==='USDT')
  .map(x=>({symbol:x.symbol,marketType:'spot'}));
 const futures=marketType==='spot'?[]:(Array.isArray(info.contracts)?info.contracts:[])
  .filter(x=>x.status==='TRADING'&&x.quoteAsset==='USDT'&&x.inverse===false)
  .map(x=>({symbol:x.symbol,marketType:'futures'}));
 const selected=[...spot,...futures].slice(0,30); // Bound each scan to keep the free instance responsive.
 if(!selected.length)throw new Error('هیچ نماد فعال USDT در توبیت پیدا نشد');
 const job={id:crypto.randomUUID(),status:'queued',marketType,total:selected.length,completed:0,failed:0,results:[],errors:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),error:null};
 jobs.set(job.id,job);activeJobId=job.id;
 setImmediate(()=>runJob(job,selected));
 return snapshot(job);
}


async function runForexJob(job){
 try{
  job.status='running';job.updatedAt=new Date().toISOString();
  const results=[];
  const enabledIntervals=[];
  if(telegram.marketIsEnabled('forex1m'))enabledIntervals.push('1m');
  if(telegram.marketIsEnabled('forex'))enabledIntervals.push('10m');
  const work=forex.PAIRS.flatMap(symbol=>enabledIntervals.map(interval=>({symbol,interval})));
  job.total=work.length;
  let index=0;
  async function worker(){
   while(index<work.length){
    const item=work[index++];
    try{
     const data=await forex.market(item.symbol,item.interval,250);
     const signal=analyze(data);
     const confidence=Number(signal.confidence??signal.score);
     results.push({...signal,symbol:item.symbol,marketType:'forex',assetClass:'FOREX',provider:'Twelve Data',
      interval:item.interval,confidence,signalCandleTime:data.candles.at(-1).time});
     console.log('FOREX EMA diagnostic:',item.symbol,item.interval,signal.side,'regime',signal.filterStatus?.emaRegime,'volatilityValid',signal.filterStatus?.volatilityValid,'candleRangeValid',signal.filterStatus?.candleRangeValid,'confidence',confidence);
    }catch(error){
     job.failed++;
     const reason=String(error.message||error).slice(0,160);
     if(job.errors.length<40)job.errors.push({symbol:item.symbol,interval:item.interval,error:reason});
     console.warn('FOREX market/analyzer rejected:',item.symbol,item.interval,reason);
    }finally{job.completed++;job.updatedAt=new Date().toISOString();}
   }
  }
  await Promise.all(Array.from({length:3},worker));
  job.results=results.sort((a,b)=>b.confidence-a.confidence);
  const directionCounts={BUY:job.results.filter(x=>x.side==='BUY').length,SELL:job.results.filter(x=>x.side==='SELL').length,WAIT:job.results.filter(x=>x.side==='WAIT').length};
  console.log('FOREX analysis summary:',JSON.stringify({scanned:job.completed,failed:job.failed,usable:job.results.length,directions:directionCounts,errors:job.errors.slice(0,10)}));
  const selectedSignals=enabledIntervals.flatMap(interval=>
   job.results.filter(x=>x.interval===interval&&['BUY','SELL'].includes(x.side)&&x.confidence>=75).slice(0,2)
  );
  if(telegram.status().enabled){
   for(const signal of selectedSignals){
    try{
     const outbound={...signal,signalCreatedAt:new Date().toISOString()};
     const result=await telegram.publishSignal(outbound);
     if(result.sent&&result.messageId)telegram.trackSignal(outbound,result.messageId);
     console.log('Telegram FOREX '+signal.interval+' selected signal:',signal.symbol,signal.side,'confidence',signal.confidence,'sent',!!result.sent);
    }catch(error){console.warn('Telegram FOREX delivery failed:',signal.symbol,signal.interval,String(error.message||error).slice(0,150));}
   }
  }
  job.selectedSignals=selectedSignals.map(x=>({symbol:x.symbol,side:x.side,interval:x.interval,confidence:x.confidence}));
  console.log('FOREX Telegram dispatch summary:',JSON.stringify({selected:selectedSignals.length,telegramEnabled:telegram.status().enabled,forex1m:telegram.marketIsEnabled('forex1m'),forex10m:telegram.marketIsEnabled('forex')}));
  job.status='completed';job.updatedAt=new Date().toISOString();
  console.log('FOREX scan completed:',job.id,'pairs',forex.PAIRS.length,'timeframes',enabledIntervals.join('/'),'signals',selectedSignals.length);
 }catch(error){
  job.status='failed';job.error='اسکن فارکس ناموفق شد؛ کلید و سهمیه Twelve Data را بررسی کنید.';job.updatedAt=new Date().toISOString();
  console.warn('FOREX scan failed:',String(error.message||error).slice(0,180));
 }finally{if(activeJobId===job.id)activeJobId=null;}
}
async function startForexScan(){
 for(const [id,job] of jobs){if(Date.now()-new Date(job.createdAt).getTime()>JOB_TTL)jobs.delete(id);}
 if(activeJobId){
  const current=jobs.get(activeJobId);
  if(current&&['queued','running'].includes(current.status))throw new Error('یک اسکن دیگر در حال اجراست؛ ابتدا منتظر پایان آن بمانید.');
 }
 if(!process.env.TWELVE_DATA_API_KEY)throw new Error('کلید Twelve Data در Render تنظیم نشده است.');
 const job={id:crypto.randomUUID(),status:'queued',marketType:'forex',total:forex.PAIRS.length*2,completed:0,failed:0,results:[],errors:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),error:null};
 jobs.set(job.id,job);activeJobId=job.id;
 setImmediate(()=>runForexJob(job));
 return snapshot(job);
}

function getScanJob(id){const job=jobs.get(id);return job?snapshot(job):null;}
function getActiveScan(){
 if(!activeJobId)return null;
 const job=jobs.get(activeJobId);
 if(!job||['completed','failed'].includes(job.status)){activeJobId=null;return null;}
 return snapshot(job);
}
module.exports={startScan,startForexScan,getScanJob,getActiveScan};

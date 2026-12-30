const crypto=require('crypto');
const {market,exchangeInfo,ticker24h}=require('./market');
const {analyze}=require('../../engine/analyzer');
const {analyzeWithML}=require('./ml');
const {publishSignal}=require('./telegram');

const jobs=new Map();
let activeJobId=null;
const JOB_TTL=30*60*1000;

function snapshot(job){
 return {
  id:job.id,status:job.status,marketType:job.marketType,interval:'1h',
  scanned:job.completed,total:job.total,successful:job.results.length,failed:job.failed,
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
     const data=await market(item.symbol,'1h',500,item.marketType);
     const ruleSignal=analyze(data);
     const signal=analyzeWithML(ruleSignal,data.candles);
     const enriched={...signal,marketType:item.marketType,change24h:tickerMaps.get(item.marketType)?.get(item.symbol)??null};
     job.results.push(enriched);
     publishSignal(enriched).catch(e=>console.warn('Telegram signal delivery failed:',e.message));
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
 const selected=[...spot,...futures];
 if(!selected.length)throw new Error('هیچ نماد فعال USDT در توبیت پیدا نشد');
 const job={id:crypto.randomUUID(),status:'queued',marketType,total:selected.length,completed:0,failed:0,results:[],errors:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),error:null};
 jobs.set(job.id,job);activeJobId=job.id;
 setImmediate(()=>runJob(job,selected));
 return snapshot(job);
}

function getScanJob(id){const job=jobs.get(id);return job?snapshot(job):null;}
module.exports={startScan,getScanJob};

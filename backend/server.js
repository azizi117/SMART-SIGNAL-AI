require('dotenv').config();
const express=require('express');
const helmet=require('helmet');
const path=require('path');
const crypto=require('crypto');
const {market}=require('./services/market');
const {startScan,startForexScan,getScanJob,getActiveScan}=require('./services/scanner');
const {analyze}=require('../engine/analyzer');
const {analyzeMulti,backtest}=require('./services/pro');
const telegram=require('./services/telegram');
const pocketOption=require('./services/pocketoption');
const app=express();
app.set('trust proxy',1);
app.disable('x-powered-by');
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'32kb'}));
app.use(express.static(path.join(__dirname,'../frontend')));

// Per-IP throttling with bounded memory and periodic cleanup.
const rateBuckets=new Map();
const cleanupTimer=setInterval(()=>{
 const cutoff=Date.now()-60000;
 for(const [key,bucket] of rateBuckets){if(bucket.startedAt<cutoff)rateBuckets.delete(key);}
},60000);
cleanupTimer.unref?.();
app.use('/api',(req,res,next)=>{
 res.set('Cache-Control','no-store');
 const now=Date.now(),key=req.ip||req.socket.remoteAddress||'unknown';
 let bucket=rateBuckets.get(key);
 if(!bucket||now-bucket.startedAt>=60000){bucket={startedAt:now,count:0};rateBuckets.set(key,bucket);}
 bucket.count++;
 if(rateBuckets.size>5000){
  const cutoff=now-60000;
  for(const [k,v] of rateBuckets){if(v.startedAt<cutoff)rateBuckets.delete(k);}
  while(rateBuckets.size>5000)rateBuckets.delete(rateBuckets.keys().next().value);
 }
 if(bucket.count>120){res.set('Retry-After','60');return res.status(429).json({error:'تعداد درخواست‌ها زیاد است؛ یک دقیقه دیگر تلاش کنید.'});}
 next();
});

// Personal single-user access gate. Secrets are configured only in Render env vars.
const ACCESS_COOKIE='ssai_personal_session';
const SESSION_TTL=7*24*60*60*1000;
function cookieValue(req,name){
 const raw=req.headers.cookie||'';
 for(const part of raw.split(';')){const i=part.indexOf('=');if(i>0&&part.slice(0,i).trim()===name)return decodeURIComponent(part.slice(i+1).trim());}
 return '';
}
function safeEqual(a,b){const aa=Buffer.from(String(a)),bb=Buffer.from(String(b));return aa.length===bb.length&&aa.length>0&&crypto.timingSafeEqual(aa,bb);}
function signExpiry(exp){return crypto.createHmac('sha256',process.env.PERSONAL_SESSION_SECRET||'').update(String(exp)).digest('hex');}
function validSession(req){if(!process.env.PERSONAL_SESSION_SECRET)return false;const parts=cookieValue(req,ACCESS_COOKIE).split('.');if(parts.length!==2)return false;const exp=Number(parts[0]);return Number.isSafeInteger(exp)&&exp>Date.now()&&safeEqual(parts[1],signExpiry(exp));}

async function personalTradesRpc(payload){
 const base=process.env.SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY,secret=process.env.PAPER_TRADES_API_SECRET;
 if(!base||!key||!secret)throw new Error('ذخیره‌سازی دیتابیس هنوز پیکربندی نشده است.');
 const payloadJson=JSON.stringify(payload);
 const signature=crypto.createHmac('sha256',secret).update(payloadJson).digest('hex');
 const response=await fetch((base.endsWith('/')?base.slice(0,-1):base)+'/rest/v1/rpc/personal_trades_api',{
  method:'POST',headers:{apikey:key,'content-type':'application/json'},
  body:JSON.stringify({payload_json:payloadJson,signature}),signal:AbortSignal.timeout(12000)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw new Error('عملیات دیتابیس ناموفق بود؛ تنظیمات اتصال را بررسی کنید.');
 return data;
}
function serializeTrade(t){
 return {id:t.id,symbol:t.symbol,side:t.side,entry:Number(t.entry),stopLoss:Number(t.stop_loss),
  takeProfits:Array.isArray(t.take_profits)?t.take_profits.map(Number):[],status:t.status,
  exitPrice:t.exit_price==null?null:Number(t.exit_price),pnlPct:t.pnl_pct==null?null:Number(t.pnl_pct),
  createdAt:t.created_at,closedAt:t.closed_at};
}
const loginAttempts=new Map();
app.post('/api/access/login',(req,res)=>{
 const ip=req.ip||'unknown',now=Date.now(),attempt=loginAttempts.get(ip);
 if(attempt&&now-attempt.startedAt<60000&&attempt.count>=10)return res.status(429).json({error:'تلاش‌های ورود زیاد است؛ یک دقیقه دیگر دوباره امتحان کنید.'});
 if(!attempt||now-attempt.startedAt>=60000)loginAttempts.set(ip,{startedAt:now,count:1});else attempt.count++;
 const expected=process.env.PERSONAL_ACCESS_CODE,secret=process.env.PERSONAL_SESSION_SECRET;
 if(!expected||!secret)return res.status(503).json({error:'ورود خصوصی هنوز در سرور پیکربندی نشده است.'});
 if(!safeEqual(String(req.body?.code||''),expected))return res.status(401).json({error:'رمز ورود اشتباه است.'});
 const exp=Date.now()+SESSION_TTL,token=exp+'.'+signExpiry(exp);
 res.cookie(ACCESS_COOKIE,token,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:SESSION_TTL});
 res.json({ok:true,expiresAt:exp});
});
app.get('/api/access/session',(req,res)=>res.json({authenticated:validSession(req)}));
app.post('/api/access/logout',(req,res)=>{res.clearCookie(ACCESS_COOKIE,{httpOnly:true,secure:true,sameSite:'lax',path:'/'});res.json({ok:true});});
app.use('/api',(req,res,next)=>{
 if(['/access/login','/access/session','/access/logout','/health'].includes(req.path))return next();
 if(!validSession(req))return res.status(401).json({error:'برای ادامه، رمز ورود شخصی را وارد کنید.'});
 next();
});
app.get('/api/telegram/status',(req,res)=>res.json(telegram.status()));
app.get('/api/pocket-option/status',(req,res)=>res.json(pocketOption.status()));
app.post('/api/telegram/toggle',(req,res)=>{try{res.json(telegram.setEnabled(req.body?.enabled));}catch(e){res.status(400).json({error:e.message||'تغییر وضعیت تلگرام ناموفق بود.'});}});
app.post('/api/telegram/test',async(req,res)=>{try{const result=await telegram.sendTest();res.json(result);}catch(e){res.status(502).json({error:e.message||'ارسال پیام آزمایشی تلگرام ناموفق بود.'});}});
app.get('/api/health',(req,res)=>{
 const now=Date.now();
 res.status(200).json({ok:true,service:'SMART SIGNAL AI',mode:'PAPER_ONLY',storage:'supabase-postgres',
  uptimeSeconds:Math.floor(process.uptime()),telegram:telegram.status(),pocketOption:pocketOption.status(),
  watchdog:{active:true,lastAutomaticScanAt:runtimeHealth.lastAutoScanAttemptAt?new Date(runtimeHealth.lastAutoScanAttemptAt).toISOString():null,
   lastAutomaticScanCompletedAt:runtimeHealth.lastAutoScanCompletedAt?new Date(runtimeHealth.lastAutoScanCompletedAt).toISOString():null,
   lastResultCheckAt:runtimeHealth.lastResultCheckAt?new Date(runtimeHealth.lastResultCheckAt).toISOString():null,
   lastError:runtimeHealth.lastError||null,
   resultCheckRunning,scanStarting:autoScanStarting,
   scanHeartbeatAgeSeconds:runtimeHealth.lastAutoScanAttemptAt?Math.floor((now-runtimeHealth.lastAutoScanAttemptAt)/1000):null},
  time:new Date().toISOString()});
});
app.get('/api/market/:symbol',async(req,res)=>{try{res.json(await market(req.params.symbol.toUpperCase(),req.query.interval||'10m',200,req.query.marketType||'spot'));}catch(e){const bad=/نامعتبر|پشتیبانی نمی‌شود|کندل/.test(e.message);res.status(bad?400:502).json({error:bad?e.message:'دریافت داده بازار ناموفق بود'});}});
app.get('/api/analyze/:symbol',async(req,res)=>{try{const data=await market(req.params.symbol.toUpperCase(),req.query.interval||'1h',200,req.query.marketType||'spot');res.json(analyze(data));}catch(e){const bad=/نامعتبر|پشتیبانی نمی‌شود|حداقل ۳۰ کندل/.test(e.message);res.status(bad?400:502).json({error:bad?e.message:'تحلیل انجام نشد؛ منبع داده بازار را بررسی کنید.'});}});
app.get('/api/pro/analyze/:symbol',async(req,res)=>{try{
 const symbol=req.params.symbol.toUpperCase(),type=req.query.marketType||'spot';
 if(!/^[A-Z0-9-]{5,40}$/.test(symbol))return res.status(400).json({error:'نماد نامعتبر است.'});
 res.json(await analyzeMulti(symbol,type));
}catch(e){res.status(502).json({error:'تحلیل چندتایم‌فریمی ناموفق بود؛ داده توبیت را بررسی کنید.'});}});
app.get('/api/pro/backtest/:symbol',async(req,res)=>{try{
 const symbol=req.params.symbol.toUpperCase(),type=req.query.marketType||'spot',interval=req.query.interval||'1h';
 if(!/^[A-Z0-9-]{5,40}$/.test(symbol))return res.status(400).json({error:'نماد نامعتبر است.'});
 if(!['5m','10m','15m','1h','4h','1d'].includes(interval))return res.status(400).json({error:'تایم‌فریم نامعتبر است.'});
 res.json(await backtest(symbol,interval,type));
}catch(e){res.status(502).json({error:'بک‌تست انجام نشد؛ داده تاریخی توبیت را بررسی کنید.'});}});
app.post('/api/risk/calc',(req,res)=>{
 const equity=Number(req.body?.equity),riskPct=Number(req.body?.riskPct),entry=Number(req.body?.entry),stopLoss=Number(req.body?.stopLoss);
 if(![equity,riskPct,entry,stopLoss].every(Number.isFinite)||equity<=0||riskPct<=0||riskPct>5||entry<=0||stopLoss<=0||entry===stopLoss)
  return res.status(400).json({error:'مقادیر نامعتبر است؛ ریسک باید بین ۰ تا ۵ درصد باشد.'});
 const riskAmount=equity*riskPct/100,distance=Math.abs(entry-stopLoss),quantity=riskAmount/distance;
 res.json({equity,riskPct,riskAmount,entry,stopLoss,quantity,notional:quantity*entry,lossAtStop:riskAmount,mode:'PAPER_ONLY'});
});
app.post('/api/scan',async(req,res)=>{try{res.status(202).json(await startScan(req.body?.marketType||'both'));}catch(e){res.status(409).json({error:e.message||'شروع اسکن بازار ناموفق بود.'});}});
app.get('/api/scan/:jobId',(req,res)=>{const job=getScanJob(req.params.jobId);if(!job)return res.status(404).json({error:'شناسه اسکن پیدا نشد یا منقضی شده است.'});res.json(job);});
app.get('/api/paper',async(req,res)=>{try{const data=await personalTradesRpc({action:'list'});res.json({trades:(data.trades||[]).map(serializeTrade)});}catch(e){res.status(502).json({error:e.message||'دریافت تاریخچه معاملات ناموفق بود.'});}});
app.post('/api/paper',async(req,res)=>{try{
 const t=req.body||{};
 if(typeof t.symbol!=='string'||!/^[A-Z0-9-]{5,40}$/.test(t.symbol)||!['BUY','SELL'].includes(t.side)||
    !Number.isFinite(Number(t.entry))||Number(t.entry)<=0||!Number.isFinite(Number(t.stopLoss))||Number(t.stopLoss)<=0||
    !Array.isArray(t.takeProfits)||t.takeProfits.length!==5||t.takeProfits.some(x=>!Number.isFinite(Number(x))||Number(x)<=0))
  return res.status(400).json({error:'اطلاعات معامله معتبر نیست.'});
 const data=await personalTradesRpc({action:'create',symbol:t.symbol,side:t.side,entry:Number(t.entry),stopLoss:Number(t.stopLoss),takeProfits:t.takeProfits.map(Number)});
 res.status(201).json({trade:serializeTrade(data.trade)});
}catch(e){res.status(502).json({error:e.message||'ثبت معامله در دیتابیس ناموفق بود.'});}});
app.patch('/api/paper/:id/close',async(req,res)=>{try{
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id))
  return res.status(400).json({error:'شناسه معامله معتبر نیست.'});
 const exitPrice=Number(req.body?.exitPrice),pnlPct=Number(req.body?.pnlPct);
 if(!Number.isFinite(exitPrice)||exitPrice<=0||!Number.isFinite(pnlPct))return res.status(400).json({error:'قیمت خروج معتبر نیست.'});
 const data=await personalTradesRpc({action:'close',id:req.params.id,exitPrice,pnlPct});
 res.json({trade:serializeTrade(data.trade)});
}catch(e){res.status(502).json({error:e.message||'بستن معامله ناموفق بود.'});}});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'../frontend/index.html')));
app.use((err,req,res,next)=>{
 if(res.headersSent)return next(err);
 const status=Number.isInteger(err.status)&&err.status>=400&&err.status<500?err.status:500;
 res.status(status).json({error:status===400?'درخواست نامعتبر است':'خطای داخلی سرویس'});
});
const port=Number(process.env.PORT)||3000;
// Sequential automatic scheduler: never launch a second scan while one is active.
const runtimeHealth={lastAutoScanAttemptAt:0,lastAutoScanCompletedAt:0,lastResultCheckAt:Date.now(),lastError:null,lastWatchdogActionAt:0};
let resultCheckRunning=false;
let watchdogRunning=false;
const AUTO_SCAN_INTERVAL_MS=60*1000;
const RESULT_CHECK_INTERVAL_MS=15*1000;
let autoScanStarting=false;
let nextAutomaticMarket='forex';
let autoScanTimer=null;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitForScan(jobId){
 const deadline=Date.now()+15*60*1000;
 while(Date.now()<deadline){
  const job=getScanJob(jobId);
  if(!job||['completed','failed'].includes(job.status))return job;
  await sleep(2500);
 }
 console.warn('Automatic scan wait timed out:',jobId);
 return null;
}
async function runAutomaticScan(){
 if(autoScanStarting)return;
 autoScanStarting=true;
 runtimeHealth.lastAutoScanAttemptAt=Date.now();
 let nextDelay=AUTO_SCAN_INTERVAL_MS;
 try{
  const state=telegram.status();
  const forexOn=state.forexEnabled===true;
  const forex1mOn=state.forex1mEnabled===true;
  const futuresOn=state.futuresEnabled===true;
  const anyForexOn=forexOn||forex1mOn;
  if(!anyForexOn&&!futuresOn){
   console.log('Automatic scans paused: all signal controls are disabled.');
  }else{
   const activeScan=getActiveScan();
   if(activeScan){
    console.log('Automatic scan deferred; another scan is active:',activeScan.id,activeScan.marketType,activeScan.status);
    nextDelay=5000;
   }else{
   let job,marketName;
   if(anyForexOn&&futuresOn){
    marketName=nextAutomaticMarket;
    nextAutomaticMarket=nextAutomaticMarket==='forex'?'futures':'forex';
   }else marketName=anyForexOn?'forex':'futures';
   job=marketName==='forex'?await startForexScan():await startScan('futures');
   console.log('Automatic '+marketName.toUpperCase()+' scan started:',job.id,job.status);
   const finished=await waitForScan(job.id);
   if(finished){
    console.log('Automatic '+marketName.toUpperCase()+' scan finished:',job.id,finished.status,'signals',finished.successful);
    if(finished.status==='failed'){
     runtimeHealth.lastError=finished.error||'Automatic scan failed';
     await telegram.notifyAdmin('اسکن خودکار '+marketName.toUpperCase()+' ناموفق شد: '+runtimeHealth.lastError,'scan-'+marketName);
    }
   }else{
    nextDelay=5000;
    runtimeHealth.lastError='Automatic scan wait timed out: '+job.id;
    await telegram.notifyAdmin(runtimeHealth.lastError,'scan-timeout');
   }
   }
  }
 }catch(error){
  runtimeHealth.lastError=String(error.message||error).slice(0,180);
  if(runtimeHealth.lastError.includes('یک اسکن دیگر در حال اجراست')){
   console.log('Automatic scan deferred because another scan became active.');
   nextDelay=5000;
  }else{
   console.warn('Automatic market scan could not start:',runtimeHealth.lastError);
   await telegram.notifyAdmin('شروع اسکن خودکار ناموفق شد: '+runtimeHealth.lastError,'scan-start');
   nextDelay=15000;
  }
 }finally{
  runtimeHealth.lastAutoScanCompletedAt=Date.now();
  autoScanStarting=false;
  autoScanTimer=setTimeout(runAutomaticScan,nextDelay);
  autoScanTimer.unref?.();
 }
}
const autoScanWarmup=setTimeout(runAutomaticScan,20000);
autoScanWarmup.unref?.();
async function runScheduledResultChecks(){
 if(resultCheckRunning)return;
 resultCheckRunning=true;
 runtimeHealth.lastResultCheckAt=Date.now();
 try{
  try{
   const result=await telegram.checkTrackedSignals('other');
   if(result.closed)console.log('Individual Forex/Futures result replies sent:',result.closed);
  }catch(error){
   const message=String(error.message||error).slice(0,160);
   runtimeHealth.lastError='Forex/Futures result check: '+message;
   console.warn('Scheduled Forex/Toobit result check failed:',message);
   await telegram.notifyAdmin('بررسی نتیجه فارکس/فیوچرز ناموفق شد: '+message,'result-check-main');
  }
 }finally{resultCheckRunning=false;}
}
const resultCheckTimer=setInterval(()=>{void runScheduledResultChecks();},RESULT_CHECK_INTERVAL_MS);
resultCheckTimer.unref?.();


// Forex 1-minute signals expire at the next completed 1m candle.
// Check this queue frequently and independently from the 10-minute result batch.
let forexOneMinuteResultCheckRunning=false;
const FOREX_1M_RESULT_CHECK_INTERVAL_MS=5000;
async function runForexOneMinuteResultChecks(){
 if(forexOneMinuteResultCheckRunning)return;
 forexOneMinuteResultCheckRunning=true;
 try{
  const result=await telegram.checkTrackedSignals('1m');
  if(result.closed)console.log('Individual Forex 1m result replies sent:',result.closed);
 }catch(error){
  const message=String(error.message||error).slice(0,160);
  runtimeHealth.lastError='Forex 1m result check: '+message;
  console.warn('Forex 1m result check failed:',message);
  await telegram.notifyAdmin('بررسی نتیجه فارکس یک‌دقیقه‌ای ناموفق شد: '+message,'result-check-forex-1m');
 }finally{forexOneMinuteResultCheckRunning=false;}
}
const forexOneMinuteResultTimer=setInterval(()=>{void runForexOneMinuteResultChecks();},FOREX_1M_RESULT_CHECK_INTERVAL_MS);
forexOneMinuteResultTimer.unref?.();
const forexOneMinuteResultWarmup=setTimeout(()=>{void runForexOneMinuteResultChecks();},3000);
forexOneMinuteResultWarmup.unref?.();

// Pocket Option has a 60-second expiry: check its due outcomes independently
// instead of waiting for the Forex/Toobit 10-minute result batch.
let pocketResultCheckRunning=false;
const POCKET_RESULT_CHECK_INTERVAL_MS=5000;
async function runPocketResultChecks(){
 if(pocketResultCheckRunning)return;
 pocketResultCheckRunning=true;
 try{
  const result=await pocketOption.checkResults();
  if(result.closed)console.log('Individual Pocket Option 1m result replies sent:',result.closed);
 }catch(error){
  const message=String(error.message||error).slice(0,160);
  runtimeHealth.lastError='Pocket Option result check: '+message;
  console.warn('Pocket Option 1m result check failed:',message);
  await telegram.notifyAdmin('بررسی نتیجه یک‌دقیقه‌ای پاکت آپشن ناموفق شد: '+message,'result-check-pocket');
 }finally{
  pocketResultCheckRunning=false;
 }
}
const pocketResultCheckTimer=setInterval(()=>{void runPocketResultChecks();},POCKET_RESULT_CHECK_INTERVAL_MS);
pocketResultCheckTimer.unref?.();
const pocketResultWarmup=setTimeout(()=>{void runPocketResultChecks();},3000);
pocketResultWarmup.unref?.();

const watchdogTimer=setInterval(async()=>{
 if(watchdogRunning)return;
 watchdogRunning=true;
 try{
  const now=Date.now();
  if(!autoScanStarting&&now-runtimeHealth.lastAutoScanAttemptAt>4*60*1000){
   runtimeHealth.lastWatchdogActionAt=now;
   console.warn('Watchdog recovery: automatic scan scheduler heartbeat is stale.');
   await telegram.notifyAdmin('محافظ ربات متوجه توقف زمان‌بندی اسکن شد؛ اجرای زمان‌بند دوباره آغاز می‌شود.','watchdog-scan');
   if(autoScanTimer)clearTimeout(autoScanTimer);
   void runAutomaticScan();
  }
  if(!resultCheckRunning&&now-runtimeHealth.lastResultCheckAt>RESULT_CHECK_INTERVAL_MS+2*60*1000){
   runtimeHealth.lastWatchdogActionAt=now;
   console.warn('Watchdog recovery: result-check heartbeat is stale.');
   await telegram.notifyAdmin('محافظ ربات متوجه تأخیر بررسی نتایج شد؛ بررسی نتایج دوباره اجرا می‌شود.','watchdog-results');
   void runScheduledResultChecks();
  }
 }catch(error){
  console.warn('Watchdog failed:',String(error.message||error).slice(0,160));
 }finally{watchdogRunning=false;}
},60*1000);
watchdogTimer.unref?.();

process.on('unhandledRejection',reason=>{
 const message=String(reason?.stack||reason?.message||reason).slice(0,500);
 runtimeHealth.lastError='Unhandled rejection: '+message;
 console.error('Unhandled promise rejection:',message);
 void telegram.notifyAdmin('خطای کنترل‌نشده Promise: '+message,'unhandled-rejection');
});
process.on('uncaughtException',error=>{
 const message=String(error?.stack||error?.message||error).slice(0,700);
 runtimeHealth.lastError='Uncaught exception: '+message;
 console.error('Uncaught exception; exiting for Render restart:',message);
 void telegram.notifyAdmin('خطای بحرانی برنامه؛ سرویس برای راه‌اندازی مجدد امن خارج می‌شود: '+message,'uncaught-exception')
  .finally(()=>setTimeout(()=>process.exit(1),1500).unref());
});
app.listen(port,()=>{console.log('SMART SIGNAL AI listening on '+port+'; sequential market scans; next scan 60 seconds after completion; checking Forex/Toobit results every 15 seconds');telegram.startControlBot();pocketOption.start();});

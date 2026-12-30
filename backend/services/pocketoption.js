const BASE='https://otcfeed.com';
const PAID_PLANS=new Set(['starter','pro','business']);
const pending=new Map();
let symbolsCache=[];
let symbolsCacheAt=0;
let running=false;
let timer=null;
let blocked=false;
const seen=new Map();
const SYMBOL_CACHE_MS=6*60*60*1000;
const MINUTE=60000;

function plan(){return String(process.env.OTCFEED_PLAN||'free').trim().toLowerCase();}
function status(){
 const configured=!!process.env.OTCFEED_API_KEY;
 const tier=plan();
 return {configured,plan:tier,enabled:configured&&PAID_PLANS.has(tier)&&!blocked,blocked,marketEnabled:require('./telegram').marketIsEnabled('pocketoption'),
  symbols:symbolsCache.length,pending:pending.size,mode:'PAPER_ONLY',
  message:!configured?'کلید OTCFeed در Render تنظیم نشده است.':blocked?'OTCFeed محدودیت پلن یا سهمیه را گزارش کرده؛ اسکن خودکار متوقف شده است.':!PAID_PLANS.has(tier)?'برای اسکن پیوسته یک‌دقیقه‌ای، پلن Starter یا بالاتر لازم است.':'اتصال داده آماده است؛ روشن‌کردن بازار از تلگرام انجام می‌شود.'};
}
async function request(path,params={}){
 const key=process.env.OTCFEED_API_KEY;
 if(!key)throw new Error('OTCFEED_API_KEY is missing');
 const url=BASE+path+(Object.keys(params).length?'?'+new URLSearchParams(params):'');
 const response=await fetch(url,{headers:{Authorization:'Bearer '+key,accept:'application/json'},signal:AbortSignal.timeout(12000)});
 const body=await response.json().catch(()=>({}));
 if(!response.ok||body.ok===false){
  const code=body.code||'http_'+response.status;
  if(code==='daily_quota_exceeded'){blocked=true;throw new Error('سهمیه روزانه OTCFeed تمام شده؛ تا ساعت ۰۰:۰۰ UTC درخواست جدید ارسال نمی‌شود.');}
  if(response.status===403){blocked=true;throw new Error('پلن OTCFeed اجازه دریافت این نماد یا endpoint را نمی‌دهد؛ اسکن برای جلوگیری از درخواست تکراری متوقف شد.');}
  throw new Error('OTCFeed '+response.status+' '+code+': '+String(body.error||'request failed').slice(0,120));
 }
 return body;
}
async function getSymbols(force=false){
 if(!force&&symbolsCache.length&&Date.now()-symbolsCacheAt<SYMBOL_CACHE_MS)return symbolsCache;
 const data=await request('/v1/brokers/pocketoption/symbols',{category:'currency'});
 const rows=Array.isArray(data.symbols)?data.symbols:[];
 const available=rows.filter(x=>typeof x.symbol==='string'&&x.symbol.startsWith('po.')&&
  (x.status==='LIVE'||x.live===true)&&x.payout?.active!==false);
 const otc=available.filter(x=>x.symbol.toLowerCase().endsWith('_otc'));
 const regular=available.filter(x=>!x.symbol.toLowerCase().endsWith('_otc'));
 const byPayout=(a,b)=>(Number(b.payout?.value)||0)-(Number(a.payout?.value)||0);
 const configured=String(process.env.POCKET_OPTION_SYMBOLS||'').split(',').map(x=>x.trim()).filter(Boolean);
 if(configured.length){
  const allow=new Set(available.map(x=>x.symbol));
  const invalid=configured.filter(x=>!allow.has(x));
  if(invalid.length)console.warn('Pocket Option ignored unavailable configured symbols:',invalid.join(','));
  symbolsCache=configured.filter(x=>allow.has(x)).slice(0,10);
 }else{
  symbolsCache=[...otc.sort(byPayout).slice(0,5),...regular.sort(byPayout).slice(0,5)].map(x=>x.symbol);
  if(symbolsCache.length<10){
   for(const item of [...available].sort(byPayout)){
    if(symbolsCache.length>=10)break;
    if(!symbolsCache.includes(item.symbol))symbolsCache.push(item.symbol);
   }
  }
 }
 symbolsCacheAt=Date.now();
 if(!symbolsCache.length)throw new Error('هیچ جفت‌ارز زنده Pocket Option در فهرست OTCFeed پیدا نشد.');
 console.log('Pocket Option currency symbols loaded:',symbolsCache.length);
 return symbolsCache;
}
function ema(values,period){
 const k=2/(period+1);let value=values.slice(0,period).reduce((a,b)=>a+b,0)/period;
 for(let i=period;i<values.length;i++)value=values[i]*k+value*(1-k);
 return value;
}
function rsi(values,period=7){
 let gains=0,losses=0;
 for(let i=values.length-period;i<values.length;i++){
  const change=values[i]-values[i-1];
  if(change>0)gains+=change;else losses+=Math.abs(change);
 }
 const avgGain=gains/period,avgLoss=losses/period;
 if(avgLoss===0)return 100;
 const rs=avgGain/avgLoss;
 return 100-(100/(1+rs));
}
function analyze(candles,symbol){
 const bars=candles.filter(x=>x.complete===true).sort((a,b)=>a.time-b.time);
 if(bars.length<30) return null;
 const recent=bars.slice(-30);
 if(Date.now()/1000-recent.at(-1).time>100)return null;
 for(let i=1;i<recent.length;i++)if(recent[i].time-recent[i-1].time!==60)return null;
 const closes=recent.map(x=>Number(x.close));
 if(closes.some(x=>!Number.isFinite(x)||x<=0))return null;
 const fast=ema(closes,5),slow=ema(closes,13),strength=rsi(closes,7);
 const last=closes.at(-1),momentum=(closes.at(-1)-closes.at(-4))/closes.at(-4)*100;
 const spread=(fast-slow)/last*100;
 let direction=null,score=55;
 if(spread>0&&momentum>0&&strength>=52&&strength<=70)direction='CALL';
 if(spread<0&&momentum<0&&strength>=30&&strength<=48)direction='PUT';
 if(!direction)return null;
 score+=Math.min(18,Math.abs(spread)*1800);
 score+=Math.min(12,Math.abs(momentum)*900);
 if((direction==='CALL'&&strength>=55&&strength<=65)||(direction==='PUT'&&strength>=35&&strength<=45))score+=5;
 score=Math.min(90,Math.round(score));
 if(score<70)return null;
 return {symbol,direction,score,referencePrice:last,rsi:Number(strength.toFixed(1)),emaFast:fast,emaSlow:slow,signalCandleTime:recent.at(-1).time};
}
function scheduleNext(){
 if(timer)clearTimeout(timer);
 const now=Date.now(),minute=Math.floor(now/MINUTE)*MINUTE;
 // Scan at the minute boundary, then publish at entryTime minus 30 seconds.
 const next=minute+MINUTE;
 timer=setTimeout(async()=>{
  try{await scanMinute();}catch(error){console.warn('Pocket Option scheduled scan failed:',String(error.message||error).slice(0,180));}
  finally{scheduleNext();}
 },Math.max(1000,next-now));
 timer.unref?.();
}
async function scanMinute(){
 if(running||!status().enabled||!require('./telegram').marketIsEnabled('pocketoption'))return;
 running=true;
 try{
  const started=Date.now();
  const entryTime=Math.floor(started/MINUTE)*MINUTE+MINUTE;
  const symbols=await getSymbols();
  const results=await Promise.all(symbols.map(async symbol=>{
   try{
    const data=await request('/v1/candles',{symbol,tf:'1m',limit:'40',broker:'pocketoption'});
    if(data.symbol&&data.symbol!==symbol)return null;
    if(data.payout?.active===false)return null;
    return analyze(Array.isArray(data.candles)?data.candles:[],symbol);
   }catch(error){console.warn('Pocket Option symbol scan failed:',symbol,String(error.message||error).slice(0,120));return null;}
  }));
  const selected=results.filter(Boolean).sort((a,b)=>b.score-a.score).slice(0,2);
  if(!selected.length)return;
  // Hold completed analysis until exactly 30 seconds before the scheduled entry.
  const sendAt=entryTime-30000;
  const waitMs=sendAt-Date.now();
  if(waitMs>0)await new Promise(resolve=>setTimeout(resolve,waitMs));
  if(Date.now()>sendAt+5000||entryTime-Date.now()<25000){
   console.log('Pocket Option scan skipped: unable to publish close to the 30-second entry lead.');
   return;
  }
  const telegram=require('./telegram');
  const deliveries=await Promise.all(selected.map(async signal=>{
   const key=signal.symbol+'|'+entryTime;
   if(seen.has(key))return null;
   const outbound={...signal,entryTime,expiryTime:entryTime+MINUTE,market:'POCKET_OPTION',signalCreatedAt:Date.now()};
   const sent=await telegram.publishPocketSignal(outbound);
   return sent.sent?{key,outbound,sent}:null;
  }));
  for(const item of deliveries.filter(Boolean)){
   seen.set(item.key,Date.now());
   pending.set(item.key,{...item.outbound,messageId:item.sent.messageId});
   console.log('Pocket Option signal sent:',item.outbound.symbol,item.outbound.direction,'entry',new Date(entryTime).toISOString(),'leadMs',entryTime-Date.now());
  }
  for(const [key,at] of seen)if(Date.now()-at>6*60*60*1000)seen.delete(key);
 }finally{running=false;}
}
async function checkResults(){
 if(!pending.size||!status().enabled)return {checked:0,closed:0};
 const now=Date.now(),due=[...pending.entries()].filter(([,s])=>now>=s.expiryTime+15000);
 if(!due.length)return {checked:0,closed:0};
 const grouped=new Map();
 for(const [id,s] of due){if(!grouped.has(s.symbol))grouped.set(s.symbol,[]);grouped.get(s.symbol).push([id,s]);}
 const outcomes=[];
 for(const [symbol,items] of grouped){
  try{
   const data=await request('/v1/candles',{symbol,tf:'1m',limit:'8',broker:'pocketoption'});
   const bars=(data.candles||[]).filter(x=>x.complete===true);
   for(const [id,s] of items){
    const bar=bars.find(x=>Number(x.time)*1000===s.entryTime);
    if(!bar)continue;
    const open=Number(bar.open),close=Number(bar.close);
    if(!Number.isFinite(open)||!Number.isFinite(close)||open<=0||close<=0)continue;
    const outcome=close===open?'DRAW':((s.direction==='CALL'&&close>open)||(s.direction==='PUT'&&close<open))?'WIN':'LOSS';
    outcomes.push({id,symbol,direction:s.direction,outcome,entry:open,exit:close,entryTime:s.entryTime,expiryTime:s.expiryTime,score:s.score,messageId:s.messageId});
   }
  }catch(error){console.warn('Pocket Option result check failed:',symbol,String(error.message||error).slice(0,120));}
 }
 if(outcomes.length){
  const telegram=require('./telegram');
  for(const item of outcomes){
   const label=item.outcome==='WIN'?'🏆 <b>نتیجه پاکت آپشن: سود | WIN</b>':item.outcome==='DRAW'?'➖ <b>نتیجه پاکت آپشن: مساوی | DRAW</b>':'🛑 <b>نتیجه پاکت آپشن: ضرر | LOSS</b>';
   const reply=[
    label,
    '💎 <b>'+item.symbol+'</b> · '+(item.direction==='CALL'?'🟢 CALL':'🔴 PUT'),
    '📥 ورود: <code>'+item.entry+'</code>  |  📤 پایان: <code>'+item.exit+'</code>',
    '⭐ امتیاز سیگنال: <b>'+item.score+'٪</b>',
    '🕰️ زمان نتیجه: <code>'+new Date(item.expiryTime).toISOString()+'</code>',
    '⚠️ نتیجه بر اساس کندل یک‌دقیقه‌ای OTCFeed است و ممکن است با قیمت اجرای واقعی متفاوت باشد.'
   ].join('\n');
   try{
    await telegram.sendReply(item.messageId,reply);
    pending.delete(item.id);
   }catch(error){
    console.warn('Pocket Option individual result reply failed:',item.symbol,String(error.message||error).slice(0,140));
   }
  }
 }
 return {checked:due.length,closed:outcomes.length};
}
function start(){
 if(!status().enabled){console.log('Pocket Option auto-scan not started:',status().message);return false;}
 console.log('Pocket Option 1m scanner ready; analysis starts at minute boundary and signals publish 30 seconds before entry.');
 scheduleNext();
 return true;
}
module.exports={start,status,scanMinute,checkResults};

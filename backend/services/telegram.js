const {market}=require('./market');
const {market:forexMarket}=require('./forex');
async function signalMarket(s,limit){return s.assetClass==='FOREX'||s.marketType==='forex'?forexMarket(s.symbol,s.interval||'10m',limit):market(s.symbol,s.interval||'10m',limit,s.marketType||'spot');}
const sent=new Map();
const pending=new Map();
let queue=Promise.resolve();
let runtimeEnabled=null;
let windowStarted=Date.now(),sentInWindow=0;
const WINDOW_MS=30*60*1000,MAX_PER_WINDOW=10,DEDUP_MS=6*60*60*1000;

function config(){
 return {token:process.env.TELEGRAM_BOT_TOKEN||'',chatId:process.env.TELEGRAM_CHAT_ID||'',
  enabled:runtimeEnabled===null?process.env.TELEGRAM_ENABLED==='true':runtimeEnabled,
  minScore:Math.max(50,Math.min(100,Number(process.env.TELEGRAM_MIN_SCORE)||75))};
}
function setEnabled(value){
 if(typeof value!=='boolean')throw new Error('وضعیت روشن/خاموش نامعتبر است.');
 runtimeEnabled=value;
 return status();
}
function status(){
 const c=config();
 return {configured:!!(c.token&&c.chatId),enabled:c.enabled&&!!(c.token&&c.chatId),
  minScore:c.minScore,channelConfigured:!!c.chatId,botConfigured:!!c.token};
}
function escapeHtml(value){
 return String(value??'').replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
}
function iranTime(timestamp){
 const date=timestamp?new Date(timestamp):new Date();
 const parts=new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-arabext',{
  timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h12'
 }).formatToParts(date);
 const part=type=>parts.find(x=>x.type===type)?.value||'';
 const period=part('dayPeriod');
 return part('year')+'/'+part('month')+'/'+part('day')+' - '+part('hour')+':'+part('minute')+':'+part('second')+(period?' '+period:'');
}
function price(value){
 const n=Number(value);
 if(!Number.isFinite(n))return escapeHtml(value);
 return new Intl.NumberFormat('en-US',{maximumSignificantDigits:10}).format(n);
}
function faNumber(value){
 return new Intl.NumberFormat('fa-IR-u-nu-arabext',{maximumFractionDigits:1}).format(Number(value)||0);
}
function formatSignal(s){
 const buy=s.side==='BUY';
 const probability=s.ai?.probabilityUp;
 const risk=s.riskLevel||s.risk||'متوسط';
 const targets=Array.isArray(s.takeProfits)?s.takeProfits.slice(0,3):[];
 const lines=[
  '🤖 <b>SMART SIGNAL AI</b>',
  s.assetClass==='FOREX'||s.marketType==='forex'?'💱 <b>FOREX</b>': '🚀 <b>TOOBIT</b>',
  '',
  buy?'🟢 <b>BUY | خرید</b>':'🔴 <b>SELL | فروش</b>',
  '',
  '💎 <b>'+escapeHtml(s.symbol)+'</b>',
  '',
  '📊 '+(s.assetClass==='FOREX'||s.marketType==='forex'?'بازار فارکس':(s.marketType==='futures'?'فیوچرز USDT-M':'اسپات'))+' · ⏱ تایم‌فریم '+escapeHtml(s.interval||'۱۰ دقیقه‌ای'),
  '',
  '💰 <b>مدیریت معامله</b>',
  '',
  '🎯 ورود: <code>'+price(s.entry)+'</code>',
  '',
  '🛑 حد ضرر: <code>'+price(s.stopLoss)+'</code>',
  '',
  ...(targets[0]!==undefined?['🥇 هدف اول: <code>'+price(targets[0])+'</code>','']:[]),
  ...(targets[1]!==undefined?['🥈 هدف دوم: <code>'+price(targets[1])+'</code>','']:[]),
  ...(targets[2]!==undefined?['🥉 هدف سوم: <code>'+price(targets[2])+'</code>','']:[]),
  '🧠 <b>تحلیل هوشمند</b>',
  '',
  '⭐ قدرت سیگنال: <b>'+faNumber(s.side==='SELL'?100-Number(s.score):Number(s.score))+'٪</b>',
  '',
  '📈 احتمال رشد: <b>'+(probability!==undefined?faNumber(probability):'نامشخص')+'٪</b>',
  '',
  '🛡️ ریسک: <b>'+escapeHtml(risk)+'</b>',
  '',
  '🕰️ زمان ایران 🇮🇷 <code>'+iranTime(s.signalCreatedAt)+'</code>'
 ];
 return lines.join('\n');
}
function chartConfig(signal,candles){
 const rows=Array.isArray(candles)?candles.slice(-60):[];
 if(rows.length<20)throw new Error('Not enough real market candles to build the signal chart.');
 const data=rows.map(k=>({x:Number(k.time),o:Number(k.open),h:Number(k.high),l:Number(k.low),c:Number(k.close)}));
 if(data.some(k=>![k.x,k.o,k.h,k.l,k.c].every(Number.isFinite)||k.o<=0||k.h<=0||k.l<=0||k.c<=0))throw new Error('Invalid real candle data.');
 const annotations={};
 const addLevel=(key,label,value,color)=>{
  const n=Number(value);
  if(Number.isFinite(n)&&n>0)annotations[key]={type:'line',yMin:n,yMax:n,borderColor:color,borderWidth:2,borderDash:[6,4],label:{display:true,content:label,position:'end',color:'#f8fafc',backgroundColor:color,font:{size:11,weight:'bold'}}};
 };
 addLevel('entry','ENTRY',signal.entry,'#38bdf8');
 addLevel('stop','STOP LOSS',signal.stopLoss,'#fb7185');
 (Array.isArray(signal.takeProfits)?signal.takeProfits.slice(0,3):[]).forEach((v,i)=>addLevel('tp'+(i+1),'TP '+(i+1),v,'#34d399'));
 return {
  type:'candlestick',
  data:{datasets:[{label:String(signal.symbol||'')+' • '+String(signal.interval||'1h'),data, color:{up:'#22c55e',down:'#ef4444',unchanged:'#94a3b8'},borderColor:{up:'#22c55e',down:'#ef4444',unchanged:'#94a3b8'}}]},
  options:{
   responsive:false,
   plugins:{
    legend:{display:false},
    title:{display:true,text:(signal.side==='BUY'?'BUY':'SELL')+'  •  '+String(signal.symbol||''),color:'#f8fafc',font:{size:22,weight:'bold'},padding:{top:18,bottom:8}},
    subtitle:{display:true,text:(signal.assetClass==='FOREX'||signal.marketType==='forex'?'FOREX MARKET CANDLES':'TOOBIT MARKET CANDLES')+'  |  '+String(signal.interval||'10m')+'  |  '+(signal.marketType==='forex'?'FOREX':(signal.marketType==='futures'?'USDT-M FUTURES':'SPOT')),color:'#cbd5e1',font:{size:12},padding:{bottom:14}},
    annotation:{annotations}
   },
   scales:{
    x:{type:'timeseries',time:{tooltipFormat:'yyyy-MM-dd HH:mm'},ticks:{color:'#cbd5e1',maxTicksLimit:7},grid:{color:'rgba(148,163,184,0.12)'}},
    y:{position:'right',ticks:{color:'#cbd5e1',maxTicksLimit:8},grid:{color:'rgba(148,163,184,0.12)'}}
   }
  }
 };
}
async function createSignalImage(signal){
 const source=await signalMarket(signal,80);
 const config=chartConfig(signal,source.candles);
 const response=await fetch('https://quickchart.io/chart',{
  method:'POST',
  headers:{'content-type':'application/json',accept:'image/png'},
  body:JSON.stringify({chart:config,width:1100,height:650,format:'png',version:'4',backgroundColor:'#101827',devicePixelRatio:2}),
  signal:AbortSignal.timeout(20000)
 });
 if(!response.ok)throw new Error('Candlestick image generation failed.');
 const bytes=await response.arrayBuffer();
 if(!bytes.byteLength||bytes.byteLength>8*1024*1024)throw new Error('Signal chart image size is invalid.');
 return new Blob([bytes],{type:'image/png'});
}
async function sendPhoto(photo,caption){
 const c=config();
 if(!c.token||!c.chatId)throw new Error('Telegram bot token یا channel ID تنظیم نشده است.');
 const form=new FormData();
 form.append('chat_id',c.chatId);
 form.append('photo',photo,'smart-signal.png');
 form.append('caption',caption.slice(0,1024));
 form.append('parse_mode','HTML');
 const response=await fetch('https://api.telegram.org/bot'+c.token+'/sendPhoto',{
  method:'POST',body:form,signal:AbortSignal.timeout(20000)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data?.ok)throw new Error('ارسال تصویر تلگرام ناموفق بود؛ دسترسی ربات به کانال را بررسی کنید.');
 return {ok:true,messageId:data.result?.message_id||null,photoSent:true};
}
async function sendSignal(signal){
 const caption=formatSignal(signal);
 try{
  const photo=await createSignalImage(signal);
  return await sendPhoto(photo,caption);
 }catch(error){
  console.warn('Telegram photo delivery failed; sending text fallback:',String(error.message||error).slice(0,160));
  const result=await sendText(caption);
  return {...result,photoSent:false};
 }
}
async function sendText(text,{force=false}={}){
 const c=config();
 if(!c.token||!c.chatId)throw new Error('Telegram bot token یا channel ID تنظیم نشده است.');
 const response=await fetch('https://api.telegram.org/bot'+c.token+'/sendMessage',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({chat_id:c.chatId,text,parse_mode:'HTML',disable_web_page_preview:true}),
  signal:AbortSignal.timeout(12000)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data?.ok)throw new Error('ارسال تلگرام ناموفق بود؛ دسترسی ربات به کانال و شناسه کانال را بررسی کنید.');
 return {ok:true,messageId:data.result?.message_id||null};
}
function publishSignal(signal){
 const c=config();
 const confidence=signal?.side==='SELL'?100-Number(signal.score):Number(signal?.score);
 if(!c.enabled||!c.token||!c.chatId||!signal||!['BUY','SELL'].includes(signal.side)||!Number.isFinite(confidence)||confidence<c.minScore)return Promise.resolve({sent:false,reason:'filtered'});
 const key=signal.symbol+'|'+signal.marketType+'|'+signal.side;
 const now=Date.now();
 for(const [k,t] of sent)if(now-t>DEDUP_MS)sent.delete(k);
 if(sent.has(key)&&now-sent.get(key)<DEDUP_MS)return Promise.resolve({sent:false,reason:'duplicate'});
 if(now-windowStarted>=WINDOW_MS){windowStarted=now;sentInWindow=0;}
 if(sentInWindow>=MAX_PER_WINDOW)return Promise.resolve({sent:false,reason:'rate-limit'});
 sent.set(key,now);sentInWindow++;
 const task=queue.then(()=>sendSignal(signal));
 queue=task.catch(()=>{});
 return task.then(result=>({sent:true,...result})).catch(error=>{
  sent.delete(key);sentInWindow=Math.max(0,sentInWindow-1);throw error;
 });
}
async function sendReply(messageId,text){
 const c=config();
 if(!c.token||!c.chatId||!messageId)return;
 const response=await fetch('https://api.telegram.org/bot'+c.token+'/sendMessage',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({chat_id:c.chatId,text,parse_mode:'HTML',reply_to_message_id:messageId,allow_sending_without_reply:true}),
  signal:AbortSignal.timeout(12000)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data?.ok)throw new Error('Telegram result reply failed');
}
function trackSignal(signal,messageId){
 if(!messageId)return false;
 const id=signal.symbol+'|'+signal.marketType+'|'+signal.side+'|'+signal.createdAt;
 pending.set(id,{...signal,messageId,lastCandleTime:Number(signal.signalCandleTime)||Date.now(),createdAtMs:Date.now()});
 return true;
}
async function checkTrackedSignals(){
 if(!pending.size)return {checked:0,closed:0};
 let checked=0,closed=0;
 for(const [id,s] of [...pending]){
  try{
   const data=await signalMarket(s,80);
   const fresh=data.candles.filter(k=>k.time>s.lastCandleTime);
   if(!fresh.length)continue;
   checked++;
   let outcome=null,exitPrice=null,exitTime=null;
   for(const bar of fresh){
    const stopHit=s.side==='BUY'?bar.low<=s.stopLoss:bar.high>=s.stopLoss;
    const target=Number(s.takeProfits?.[0]);
    const targetHit=s.side==='BUY'?bar.high>=target:bar.low<=target;
    if(stopHit){outcome='LOSS';exitPrice=Number(s.stopLoss);exitTime=bar.time;break;}
    if(targetHit){outcome='WIN';exitPrice=target;exitTime=bar.time;break;}
   }
   if(outcome){
    const pnlPct=(exitPrice-Number(s.entry))/Number(s.entry)*100*(s.side==='BUY'?1:-1);
    const text='📊 <b>نتیجه سیگنال SMART SIGNAL AI</b>\n\n'+
     '💎 <b>'+escapeHtml(s.symbol)+'</b> · '+(s.side==='BUY'?'🟢 BUY':'🔴 SELL')+'\n'+
     (outcome==='WIN'?'🏆 <b>هدف اول لمس شد</b>':'🛑 <b>حد ضرر لمس شد</b>')+'\n'+
     '🎯 ورود: <code>'+price(s.entry)+'</code>\n'+
     '📍 خروج: <code>'+price(exitPrice)+'</code>\n'+
     '📈 نتیجه قیمت: <b>'+faNumber(pnlPct)+'٪</b>\n'+
     '🕰️ زمان بررسی: <code>'+iranTime()+'</code>\n'+
     '⚠️ محاسبه بر اساس لمس قیمت در کندل؛ کارمزد و لغزش لحاظ نشده است.';
    await sendReply(s.messageId,text);
    pending.delete(id);closed++;
   }else{
    pending.set(id,{...s,lastCandleTime:fresh.at(-1).time});
   }
  }catch(error){console.warn('Signal outcome check failed:',s.symbol,String(error.message||error).slice(0,120));}
 }
 return {checked,closed};
}
async function sendTest(){
 return sendText('✅ <b>SMART SIGNAL AI</b>\nاتصال ربات به کانال با موفقیت آزمایش شد.\nاین پیام فقط تست اتصال است؛ هیچ سفارش واقعی ارسال نمی‌شود.');
}
module.exports={status,setEnabled,publishSignal,trackSignal,checkTrackedSignals,sendTest};

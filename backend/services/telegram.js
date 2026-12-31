const {market}=require('./market');
const {market:forexMarket}=require('./forex');
async function signalMarket(s,limit){return s.assetClass==='FOREX'||s.marketType==='forex'?forexMarket(s.symbol,s.interval||'10m',limit):market(s.symbol,s.interval||'10m',limit,s.marketType||'spot');}
const sent=new Map();
const pending=new Map();
// Throttle 1m outcome lookups per symbol to stay within Twelve Data API credits.
const forexOneMinuteResultAttempts=new Map();
// Throttle Toobit 1m candles used to detect 10m futures stop/target hits promptly.
const toobitFuturesResultAttempts=new Map();
let queue=Promise.resolve();
let runtimeEnabled=null;
const marketEnabled={forex:true,futures:true,forex1m:true};
let controlOffset=0,controlPolling=false;
function controlKeyboard(){
 const state=status();
 const toggle=(name,label,icon)=>({text:icon+' '+label+' '+(marketEnabled[name]?'🟢':'🔴'),callback_data:'market:toggle:'+name});
 return {inline_keyboard:[
  [toggle('forex1m','فارکس ۱ دقیقه‌ای','📈'),toggle('forex','فارکس ۱۰ دقیقه‌ای','💱'),toggle('futures','فیوچرز توبیت','🚀')],
  [{text:'📄 مدیریت استراتژی‌ها',callback_data:'admin:strategies'},{text:'📊 آمار و گزارش‌ها',callback_data:'admin:stats'}],
  [{text:'⚙️ تنظیمات پیشرفته',callback_data:'admin:advanced'},{text:'🛡️ وضعیت سرویس',callback_data:'admin:service'}],
  [{text:state.enabled?'⏻ خاموش کردن ربات':'▶️ روشن کردن ربات',callback_data:'panel:toggle'},{text:'🔄 بروزرسانی سیستم',callback_data:'panel:refresh'}],
  [{text:'⬅️ بازگشت به منوی اصلی',callback_data:'panel:back'}]
 ]};
}
function renderAdminPanelSvg(lastScanAt){
 const s=status();
 const esc=v=>String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const now=lastScanAt?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit',hour12:true}).format(new Date(lastScanAt)):'در انتظار';
 const marketCard=(x,y,w,title,icon,on)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="140" rx="24" fill="#0b1425" stroke="#263b59" stroke-width="3"/><text x="'+(x+w-30)+'" y="'+(y+55)+'" text-anchor="end" font-size="31" fill="#f3f6ff">'+esc(title)+'</text><text x="'+(x+45)+'" y="'+(y+65)+'" font-size="48" fill="#facc15">'+icon+'</text><circle cx="'+(x+w/2)+'" cy="'+(y+105)+'" r="15" fill="'+(on?'#16d34b':'#ef4444')+'"/><text x="'+(x+w/2+30)+'" y="'+(y+120)+'" font-size="31" font-weight="bold" fill="'+(on?'#16d34b':'#ef4444')+'">'+(on?'روشن':'خاموش')+'</text>';
 const infoCard=(x,y,w,icon,title,value,color)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="145" rx="24" fill="#0b1425" stroke="#263b59" stroke-width="3"/><text x="'+(x+w-28)+'" y="'+(y+55)+'" text-anchor="end" font-size="30" fill="#dbe7ff">'+esc(title)+'</text><text x="'+(x+38)+'" y="'+(y+65)+'" font-size="44" fill="'+color+'">'+icon+'</text><text x="'+(x+w/2)+'" y="'+(y+112)+'" text-anchor="middle" font-size="32" font-weight="bold" fill="'+color+'">'+esc(value)+'</text>';
 const action=(x,y,w,label,icon,color)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="110" rx="22" fill="#172337" stroke="#405a7b" stroke-width="3"/><text x="'+(x+w-25)+'" y="'+(y+68)+'" text-anchor="end" font-size="30" fill="#f3f6ff">'+esc(label)+'</text><text x="'+(x+35)+'" y="'+(y+70)+'" font-size="43" fill="'+color+'">'+icon+'</text>';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1228" viewBox="0 0 1200 1228"><defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="#050d1c"/><stop offset="1" stop-color="#101c31"/></linearGradient><linearGradient id="panel" x2="0" y2="1"><stop stop-color="#071a31"/><stop offset="1" stop-color="#07101f"/></linearGradient><filter id="glow"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><rect width="1200" height="1228" rx="35" fill="url(#bg)"/><rect x="28" y="28" width="1144" height="210" rx="35" fill="#151e30" stroke="#31415c" stroke-width="3"/><text x="1090" y="100" text-anchor="end" font-size="54" font-weight="bold" fill="#f5f7ff">SMART SIGNAL AI 💎</text><text x="1090" y="165" text-anchor="end" font-size="43" fill="#f5f7ff">پنل مدیریتی ربات ⚙️</text><text x="1090" y="215" text-anchor="end" font-size="27" fill="#cbd5e1">مدیریت کامل بازارها و تنظیمات از این بخش قابل انجام است.</text><text x="120" y="155" font-size="90" fill="#22d3ee">🤖</text><rect x="28" y="265" width="1144" height="405" rx="42" fill="url(#panel)" stroke="#0878ef" stroke-width="5" filter="url(#glow)"/><text x="600" y="325" text-anchor="middle" font-size="44" font-weight="bold" fill="#22d3ee">📊 وضعیت سیستم</text>'+marketCard(45,350,360,'فیوچرز توبیت','ϟ',s.futuresEnabled)+marketCard(420,350,360,'فارکس ۱۰ دقیقه‌ای','$',s.forexEnabled)+marketCard(795,350,360,'فارکس ۱ دقیقه‌ای','€',s.forex1mEnabled)+infoCard(45,510,360,'🎯','استراتژی فعال','EMA 20/50/200','#f5f7ff')+infoCard(420,510,360,'◷','آخرین اسکن',now,'#22d3ee')+infoCard(795,510,360,'✓','وضعیت ربات',s.configured?'آنلاین':'بررسی اتصال',s.configured?'#16d34b':'#ef4444')+action(45,700,360,'فیوچرز توبیت','🚀','#22d3ee')+action(420,700,360,'فارکس ۱۰ دقیقه‌ای','📈','#16d34b')+action(795,700,360,'فارکس ۱ دقیقه‌ای','📈','#60a5fa')+action(45,830,360,'تنظیمات پیشرفته','⚙️','#e2e8f0')+action(420,830,360,'آمار و گزارش‌ها','📊','#22d3ee')+action(795,830,360,'مدیریت استراتژی‌ها','📄','#e2e8f0')+action(45,960,360,'بروزرسانی سیستم','🔄','#38bdf8')+action(420,960,360,'وضعیت سرویس','🛡️','#16d34b')+action(795,960,360,s.enabled?'خاموش کردن ربات':'روشن کردن ربات','⏻','#ef4444')+'<rect x="45" y="1090" width="1110" height="105" rx="25" fill="#151f31" stroke="#405a7b" stroke-width="3"/><text x="600" y="1155" text-anchor="middle" font-size="35" fill="#f5f7ff">⬅️ بازگشت به منوی اصلی</text></svg>';
}
function panelPhotoUrl(){
 const base=(process.env.PUBLIC_APP_URL||'https://smart-signal-ai-z4vz.onrender.com').replace(/\/$/,'');
 const svg=base+'/api/telegram/admin-panel.svg?v='+Date.now();
 return 'https://images.weserv.nl/?url='+encodeURIComponent(svg)+'&output=png&w=1200';
}
let windowStarted=Date.now(),sentInWindow=0;
const WINDOW_MS=10*60*1000,MAX_PER_WINDOW=10,DEDUP_MS=6*60*60*1000;

function config(){
 return {token:process.env.TELEGRAM_BOT_TOKEN||'',chatId:process.env.TELEGRAM_CHAT_ID||'',
  enabled:runtimeEnabled===null?process.env.TELEGRAM_ENABLED==='true':runtimeEnabled,
  minScore:Math.max(50,Math.min(100,Number(process.env.TELEGRAM_MIN_SCORE)||75))};
}
function setMarketEnabled(name,value){
 if(!Object.prototype.hasOwnProperty.call(marketEnabled,name)||typeof value!=='boolean')throw new Error('تنظیم بازار نامعتبر است.');
 marketEnabled[name]=value;
 return status();
}
function marketIsEnabled(name){return marketEnabled[name]===true;}
function setEnabled(value){
 if(typeof value!=='boolean')throw new Error('وضعیت روشن/خاموش نامعتبر است.');
 runtimeEnabled=value;
 return status();
}
function status(){
 const c=config();
 return {configured:!!(c.token&&c.chatId),enabled:c.enabled&&!!(c.token&&c.chatId),
  forexEnabled:marketEnabled.forex,forex1mEnabled:marketEnabled.forex1m,futuresEnabled:marketEnabled.futures,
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
function signedPercent(value){
 const n=Number(value)||0;
 const sign=n>0?'+':n<0?'−':'';
 return sign+new Intl.NumberFormat('fa-IR-u-nu-arabext',{minimumFractionDigits:2,maximumFractionDigits:4}).format(Math.abs(n))+'٪';
}
function formatSignal(s){
 const buy=s.side==='BUY';
 const confidence=Number(s.confidence??s.score??0);
 const strategyNames=(Array.isArray(s.strategies)?s.strategies.filter(x=>x&&x.direction===s.side).map(x=>x.name):[]);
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
  '⭐ امتیاز هم‌جهتی: <b>'+faNumber(confidence)+' از ۱۰۰</b>',
  '🧩 تأییدیه‌ها: <b>'+faNumber(s.agreementCount||strategyNames.length)+' از ۱</b>',
  '🔎 استراتژی‌ها: <b>'+escapeHtml(strategyNames.join('، ')||'—')+'</b>',
  '📈 احتمال موفقیت: <b>هنوز با بک‌تست معتبر تعیین نشده</b>',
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
 const confidence=Number(signal?.confidence??signal?.score);
 const isForex=signal?.marketType==='forex'||signal?.assetClass==='FOREX';
 const enabled=isForex?marketIsEnabled((signal?.interval||'10m')==='1m'?'forex1m':'forex'):marketIsEnabled('futures');
 if(!c.enabled||!c.token||!c.chatId||!enabled||!signal||!['BUY','SELL'].includes(signal.side)||!Number.isFinite(confidence)||confidence<c.minScore)return Promise.resolve({sent:false,reason:'filtered'});
 const candleKey=Number(signal.signalCandleTime)||Number(signal.signalCreatedAt)||Date.now();
 const key=signal.symbol+'|'+signal.marketType+'|'+(signal.interval||'10m')+'|'+signal.side+'|'+candleKey;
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
 const now=Date.now();
 for(const [key,item] of pending){
  if(now-(Number(item.createdAtMs)||now)>6*60*60*1000)pending.delete(key);
 }
 const candleTime=Number(signal.signalCandleTime)||now;
 const id=[signal.symbol,signal.marketType,signal.interval||'10m',signal.side,candleTime,messageId].join('|');
 if(pending.size>=1000)pending.delete(pending.keys().next().value);
 pending.set(id,{...signal,messageId,lastCandleTime:candleTime,createdAtMs:now});
 return true;
}
async function checkTrackedSignals(intervalFilter='all'){
 if(!pending.size)return {checked:0,closed:0};
 let checked=0,closed=0;
 const outcomes=[];
 const oneMinuteDataBySymbol=new Map();
 const toobitDataBySymbol=new Map();
 for(const [id,s] of [...pending]){
  const isForexOneMinute=(s.marketType==='forex'||s.assetClass==='FOREX')&&s.interval==='1m';
  if(intervalFilter==='1m'&&!isForexOneMinute)continue;
  if(intervalFilter==='other'&&isForexOneMinute)continue;
  try{
   let data;
   const isToobitFutures10m=s.marketType==='futures'&&s.interval==='10m';
   if(isForexOneMinute){
    // Wait until the first post-signal 1m candle has had time to close and publish.
    if(Date.now()<s.lastCandleTime+65000)continue;
    if(oneMinuteDataBySymbol.has(s.symbol)){
     data=await oneMinuteDataBySymbol.get(s.symbol);
    }else{
     const lastAttempt=forexOneMinuteResultAttempts.get(s.symbol)||0;
     if(Date.now()-lastAttempt<45000)continue;
     forexOneMinuteResultAttempts.set(s.symbol,Date.now());
     const request=signalMarket(s,80);
     oneMinuteDataBySymbol.set(s.symbol,request);
     data=await request;
    }
   }else if(isToobitFutures10m){
    // Use closed 1m Toobit futures candles so a 10m signal's SL/TP is not missed between 10m checks.
    if(toobitDataBySymbol.has(s.symbol)){
     data=await toobitDataBySymbol.get(s.symbol);
    }else{
     const lastAttempt=toobitFuturesResultAttempts.get(s.symbol)||0;
     if(Date.now()-lastAttempt<20000)continue;
     toobitFuturesResultAttempts.set(s.symbol,Date.now());
     const request=market(s.symbol,'1m',120,'futures');
     toobitDataBySymbol.set(s.symbol,request);
     data=await request;
    }
   }else{
    data=await signalMarket(s,80);
   }
   const futuresSignalAt=Date.parse(s.signalCreatedAt)||0;
   const futuresExitAt=isToobitFutures10m&&futuresSignalAt?futuresSignalAt+5*60*1000:0;
   const firstFullMinuteAt=isToobitFutures10m&&futuresSignalAt?Math.ceil(futuresSignalAt/60000)*60000:0;
   const fresh=data.candles.filter(k=>k.time>s.lastCandleTime&&
    (!isToobitFutures10m||!futuresSignalAt||k.time>=firstFullMinuteAt)&&
    k.time+60000<=Date.now()-1500);
   if(!fresh.length)continue;
   checked++;
   let outcome=null,exitPrice=null,exitTime=null;
   if(isForexOneMinute){
    // Settle at the close of the first fully completed candle after the signal candle.
    const bar=fresh[0];
    exitPrice=Number(bar.close);
    exitTime=bar.time+60000;
    const pnl=(exitPrice-Number(s.entry))*(s.side==='BUY'?1:-1);
    outcome=Math.abs(pnl)<1e-12?'DRAW':pnl>0?'WIN':'LOSS';
   }else{
    for(const bar of fresh){
     const stopHit=s.side==='BUY'?bar.low<=s.stopLoss:bar.high>=s.stopLoss;
     const target=Number(s.takeProfits?.[0]);
     const targetHit=Number.isFinite(target)&&(s.side==='BUY'?bar.high>=target:bar.low<=target);
     if(stopHit){outcome='LOSS';exitPrice=Number(s.stopLoss);exitTime=bar.time+60000;break;}
     if(targetHit){outcome='WIN';exitPrice=target;exitTime=bar.time+60000;break;}
     // Toobit 10m signals expire five minutes after the signal was published.
     // If neither SL nor TP was hit, settle at the first fully closed 1m candle
     // whose close reaches the five-minute deadline.
     if(isToobitFutures10m&&futuresExitAt&&bar.time+60000>=futuresExitAt){
      exitPrice=Number(bar.close);
      exitTime=bar.time+60000;
      const pnl=(exitPrice-Number(s.entry))*(s.side==='BUY'?1:-1);
      outcome=Math.abs(pnl)<1e-12?'DRAW':pnl>0?'WIN':'LOSS';
      break;
     }
    }
   }
   if(outcome){
    const pnlPct=(exitPrice-Number(s.entry))/Number(s.entry)*100*(s.side==='BUY'?1:-1);
    outcomes.push({id,s,outcome,exitPrice,exitTime,pnlPct});
   }else{
    pending.set(id,{...s,lastCandleTime:fresh.at(-1).time});
   }
  }catch(error){console.warn('Signal outcome check failed:',s.symbol,String(error.message||error).slice(0,120));}
 }
 if(outcomes.length){
  for(const item of outcomes){
   const {id,s,outcome,exitPrice,exitTime,pnlPct}=item;
   const isForexOneMinute=(s.marketType==='forex'||s.assetClass==='FOREX')&&s.interval==='1m';
   const label=outcome==='WIN'?'🏆 <b>نتیجه معامله | سود</b>':outcome==='DRAW'?'➖ <b>نتیجه معامله | مساوی</b>':'🛑 <b>نتیجه معامله | ضرر</b>';
   const reply=[
    '🤖 <b>SMART SIGNAL AI</b>',
    '',
    label,
    '',
    '💎 <b>'+escapeHtml(s.symbol)+'</b> · '+(s.side==='BUY'?'🟢 <b>BUY | خرید</b>':'🔴 <b>SELL | فروش</b>'),
    '',
    '━━━━━━━━━━━━━━',
    '📥 قیمت ورود',
    '<pre>'+price(s.entry)+'</pre>',
    '📤 قیمت خروج',
    '<pre>'+price(exitPrice)+'</pre>',
    '📊 تغییر معامله',
    '<b>'+signedPercent(pnlPct)+'</b>',
    '',
    '━━━━━━━━━━━━━━',
    '🕰️ زمان ثبت نتیجه',
    '<pre>'+iranTime(exitTime)+'</pre>'
   ].join('\n');
   try{
    await sendReply(s.messageId,reply);
    pending.delete(id);
    closed++;
   }catch(error){
    console.warn('Telegram individual result reply failed:',s.symbol,String(error.message||error).slice(0,140));
   }
  }
 }
 return {checked,closed,batchSize:outcomes.length};
}
async function telegramCall(method,payload){
 const c=config();
 if(!c.token)throw new Error('Telegram token is missing');
 const response=await fetch('https://api.telegram.org/bot'+c.token+'/'+method,{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),
  signal:AbortSignal.timeout(method==='getUpdates'?20000:12000)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data?.ok){
  const code=data?.error_code||response.status;
  const description=String(data?.description||'Telegram API request failed').replace(/[\r\n]/g,' ').slice(0,180);
  throw new Error('Telegram '+method+' failed ('+code+'): '+description);
 }
 return data.result;
}
function controlText(){
 const state=status();
 const line=(name,enabled)=>name+': '+(enabled?'🟢 روشن':'🔴 خاموش');
 return [
  '🤖 <b>SMART SIGNAL AI 💎</b>',
  '⚙️ <b>پنل مدیریتی ربات</b>',
  '━━━━━━━━━━━━━━━━━━',
  '📊 <b>وضعیت سیستم</b>',
  '',
  line('💱 فارکس ۱۰ دقیقه‌ای',marketEnabled.forex),
  line('🚀 فیوچرز توبیت ۱۰ دقیقه‌ای',marketEnabled.futures),
  line('📈 فارکس ۱ دقیقه‌ای',marketEnabled.forex1m),
  '',
  '🧠 استراتژی فعال: <b>EMA 20/50/200 (حالت آزمایشی تک‌استراتژی)</b>',
  '🛡️ وضعیت ارسال سیگنال: '+(state.enabled?'🟢 <b>فعال</b>':'🔴 <b>متوقف</b>'),
  '📡 اتصال ربات: '+(state.configured?'🟢 <b>پیکربندی شده</b>':'🔴 <b>نیازمند بررسی تنظیمات</b>'),
  '━━━━━━━━━━━━━━━━━━',
  'از دکمه‌های زیر برای مدیریت جداگانه بازارها استفاده کن.'
 ].join('\n');
}
async function sendControlMenu(chatId){
 await telegramCall('sendPhoto',{chat_id:chatId,photo:panelPhotoUrl(),caption:'🤖 <b>SMART SIGNAL AI</b>\nبرای اعمال تغییرات از دکمه‌های مدیریتی زیر استفاده کن.',parse_mode:'HTML',reply_markup:controlKeyboard()});
}
async function handleControlUpdate(update){
 const message=update.message,callback=update.callback_query;
 const user=message?.from||callback?.from,chat=message?.chat||callback?.message?.chat;
 if(!user||!chat||chat.type!=='private')return;
 const owner=String(process.env.TELEGRAM_ADMIN_ID||'');
 if(message?.text&&/^\/(id|start|menu)(?:\s|$)/.test(message.text)){
  if(message.text.startsWith('/id')){
   await telegramCall('sendMessage',{chat_id:chat.id,text:'شناسه عددی تلگرام شما: '+user.id+'\nاین عدد را فقط در تنظیمات خصوصی سرور به‌عنوان TELEGRAM_ADMIN_ID ثبت کن.'});
   return;
  }
  if(!owner||String(user.id)!==owner){
   await telegramCall('sendMessage',{chat_id:chat.id,text:owner?'⛔ دسترسی مدیریت برای این حساب فعال نیست.':'برای فعال‌سازی کنترل خصوصی، دستور /id را بفرست و شناسه را در متغیر TELEGRAM_ADMIN_ID سرور ثبت کن.'});
   return;
  }
  await sendControlMenu(chat.id);
  return;
 }
 if(callback){
  if(!owner||String(user.id)!==owner||String(chat.id)!==String(user.id)){
   await telegramCall('answerCallbackQuery',{callback_query_id:callback.id,text:'دسترسی غیرمجاز',show_alert:true});
   return;
  }
  const data=String(callback.data||'');
  let note='پنل به‌روزرسانی شد';
  if(data==='panel:toggle')setEnabled(!config().enabled);
  else if(data==='panel:refresh'||data==='panel:back'){}
  else if(data==='admin:strategies'){
   note='استراتژی فعال EMA 20/50/200';
   await telegramCall('sendMessage',{chat_id:chat.id,text:'🧠 <b>استراتژی‌های فعال</b>\n1. EMA 20/50/200 — تشخیص روند\n\nفیلتر ارسال: حالت آزمایشی تک‌استراتژی EMA؛ فیلتر روند و نوسان حفظ شده است.',parse_mode:'HTML'});
  }else if(data==='admin:stats'){
   const s=status();
   await telegramCall('sendMessage',{chat_id:chat.id,text:'📊 <b>وضعیت بازارها</b>\nفارکس ۱۰ دقیقه‌ای: '+(s.forexEnabled?'روشن':'خاموش')+'\nفیوچرز توبیت: '+(s.futuresEnabled?'روشن':'خاموش')+'\nفارکس ۱ دقیقه‌ای: '+(s.forex1mEnabled?'روشن':'خاموش')+'\nارسال کلی: '+(s.enabled?'فعال':'متوقف')+'\n\nآمار تاریخی در این پنل هنوز به دیتابیس گزارش‌ها متصل نیست.',parse_mode:'HTML'});
  }else if(data==='admin:advanced'){
   await telegramCall('sendMessage',{chat_id:chat.id,text:'⚙️ <b>تنظیمات فعلی</b>\nحداقل امتیاز ارسال: '+config().minScore+'/100\nحالت اجرا: PAPER ONLY\nتغییر پارامترهای ریسک و امتیاز از این پنل هنوز فعال نشده است.',parse_mode:'HTML'});
  }else if(data==='admin:service'){
   const s=status();
   await telegramCall('sendMessage',{chat_id:chat.id,text:'🛡️ <b>وضعیت سرویس</b>\nاتصال توکن: '+(s.botConfigured?'🟢':'🔴')+'\nشناسه کانال: '+(s.channelConfigured?'🟢':'🔴')+'\nارسال سیگنال: '+(s.enabled?'🟢 فعال':'🔴 متوقف'),parse_mode:'HTML'});
  }else{
   const match=/^market:toggle:(forex|futures|forex1m)$/.exec(data);
   if(!match){await telegramCall('answerCallbackQuery',{callback_query_id:callback.id,text:'دکمه نامعتبر'});return;}
   setMarketEnabled(match[1],!marketEnabled[match[1]]);
  }
  await telegramCall('answerCallbackQuery',{callback_query_id:callback.id,text:note});
  if(callback.message?.message_id){
   await telegramCall('editMessageMedia',{
    chat_id:chat.id,message_id:callback.message.message_id,
    media:{type:'photo',media:panelPhotoUrl(),caption:'🤖 <b>SMART SIGNAL AI</b>\nبرای اعمال تغییرات از دکمه‌های مدیریتی زیر استفاده کن.',parse_mode:'HTML'},
    reply_markup:controlKeyboard()
   });
  }else await sendControlMenu(chat.id);
 }
}
async function startControlBot(){
 if(controlPolling||!process.env.TELEGRAM_BOT_TOKEN)return;
 controlPolling=true;
 let retryDelay=5000;
 // Give the previous Render instance time to shut down during rolling deploys.
 await new Promise(resolve=>setTimeout(resolve,12000));
 while(controlPolling){
  try{
   const updates=await telegramCall('getUpdates',{offset:controlOffset,timeout:10,allowed_updates:['message','callback_query']});
   retryDelay=5000;
   for(const update of updates||[]){
    controlOffset=Math.max(controlOffset,update.update_id+1);
    try{await handleControlUpdate(update);}catch(error){console.warn('Telegram private control update failed:',String(error.message||error).slice(0,160));}
   }
  }catch(error){
   const cause=error?.cause;const detail=cause?.code?String(cause.code)+' '+String(cause.message||''):String(error.message||error);const message=detail.replace(/[\\r\\n]/g,' ').slice(0,220);
   console.warn('Telegram private control polling failed:',message);
   // Telegram 409 means another process currently owns getUpdates. Back off
   // long enough for a rolling deploy to finish instead of hammering the API.
   if(message.includes('(409)')||message.includes('terminated by other getUpdates')){
    retryDelay=60000;
   }
   await new Promise(resolve=>setTimeout(resolve,retryDelay));
   retryDelay=Math.min(60000,retryDelay*2);
  }
 }
}

const adminAlertTimes=new Map();
async function notifyAdmin(message,key='general'){
 const adminId=process.env.TELEGRAM_ADMIN_ID;
 if(!adminId||!process.env.TELEGRAM_BOT_TOKEN)return false;
 const now=Date.now(),last=adminAlertTimes.get(key)||0;
 if(now-last<15*60*1000)return false;
 adminAlertTimes.set(key,now);
 if(adminAlertTimes.size>200){
  for(const [k,t] of adminAlertTimes)if(now-t>24*60*60*1000)adminAlertTimes.delete(k);
 }
 try{
  await telegramCall('sendMessage',{chat_id:adminId,text:'🚨 <b>هشدار محافظ ربات</b>\\n'+escapeHtml(String(message||'خطای نامشخص').slice(0,900)),parse_mode:'HTML'});
  return true;
 }catch(error){
  console.warn('Telegram admin alert failed:',String(error.message||error).slice(0,140));
  return false;
 }
}

async function sendTest(){
 return sendText('✅ <b>SMART SIGNAL AI</b>\nاتصال ربات به کانال با موفقیت آزمایش شد.\nاین پیام فقط تست اتصال است؛ هیچ سفارش واقعی ارسال نمی‌شود.');
}
module.exports={status,setEnabled,setMarketEnabled,marketIsEnabled,renderAdminPanelSvg,startControlBot,publishSignal,sendReply,notifyAdmin,trackSignal,checkTrackedSignals,sendTest};

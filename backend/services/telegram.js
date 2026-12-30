const sent=new Map();
let queue=Promise.resolve();
let windowStarted=Date.now(),sentInWindow=0;
const WINDOW_MS=30*60*1000,MAX_PER_WINDOW=10,DEDUP_MS=6*60*60*1000;

function config(){
 return {token:process.env.TELEGRAM_BOT_TOKEN||'',chatId:process.env.TELEGRAM_CHAT_ID||'',
  enabled:process.env.TELEGRAM_ENABLED==='true',
  minScore:Math.max(50,Math.min(100,Number(process.env.TELEGRAM_MIN_SCORE)||75))};
}
function status(){
 const c=config();
 return {configured:!!(c.token&&c.chatId),enabled:c.enabled&&!!(c.token&&c.chatId),
  minScore:c.minScore,channelConfigured:!!c.chatId,botConfigured:!!c.token};
}
function escapeHtml(value){
 return String(value??'').replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
}
function iranTime(){
 return new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn',{
  timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
 }).format(new Date());
}
function formatSignal(s){
 const buy=s.side==='BUY',emoji=buy?'🟢':'🔴';
 const lines=[
  '━━━━━━━━━━━━━━━━━━',
  '🤖 <b>SMART SIGNAL AI</b> <i>· PRO ALERT</i>',
  '━━━━━━━━━━━━━━━━━━',
  emoji+' <b>'+(buy?'BUY | سیگنال خرید':'SELL | سیگنال فروش')+'</b>',
  '💎 نماد: <code>'+escapeHtml(s.symbol)+'</code>',
  '📊 بازار: '+(s.marketType==='futures'?'فیوچرز USDT-M':'اسپات')+'  |  ⏱ تایم‌فریم: '+escapeHtml(s.interval||'1h'),
  '',
  '💰 <b>مدیریت معامله</b>',
  '▫️ ورود: <code>'+escapeHtml(s.entry)+'</code>',
  '🛑 حد ضرر: <code>'+escapeHtml(s.stopLoss)+'</code>',
  ...(Array.isArray(s.takeProfits)?s.takeProfits.map((x,i)=>'🎯 هدف '+(i+1)+': <code>'+escapeHtml(x)+'</code>'):[]),
  '',
  '🧠 <b>تحلیل هوشمند</b>',
  '⭐ امتیاز سیگنال: <b>'+Number(s.score||0)+'/100</b>',
  '📈 RSI: '+(Number.isFinite(Number(s.rsi))?Number(s.rsi).toFixed(2):'—'),
  ...(s.ai?.probabilityUp!==undefined?['🧪 احتمال رشد مدل: '+Number(s.ai.probabilityUp).toFixed(2)+'%']:[]),
  ...(s.ai?.quality?.balancedAccuracy!==undefined?['📋 دقت متوازن اعتبارسنجی: '+(Number(s.ai.quality.balancedAccuracy)*100).toFixed(1)+'%']:[]),
  '',
  '🕰 <b>زمان ایران 🇮🇷</b>',
  '<code>'+iranTime()+'</code>',
  '━━━━━━━━━━━━━━━━━━',
  '⚠️ <i>آزمایشی و صرفاً جهت اطلاع؛ بدون اجرای سفارش واقعی و بدون تضمین سود.</i>',
  '<b>SMART SIGNAL AI</b>'
 ];
 return lines.join('\n');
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
 if(!c.enabled||!c.token||!c.chatId||!signal||!['BUY','SELL'].includes(signal.side)||Number(signal.score)<c.minScore)return Promise.resolve({sent:false,reason:'filtered'});
 const key=signal.symbol+'|'+signal.marketType+'|'+signal.side;
 const now=Date.now();
 for(const [k,t] of sent)if(now-t>DEDUP_MS)sent.delete(k);
 if(sent.has(key)&&now-sent.get(key)<DEDUP_MS)return Promise.resolve({sent:false,reason:'duplicate'});
 if(now-windowStarted>=WINDOW_MS){windowStarted=now;sentInWindow=0;}
 if(sentInWindow>=MAX_PER_WINDOW)return Promise.resolve({sent:false,reason:'rate-limit'});
 sent.set(key,now);sentInWindow++;
 const task=queue.then(()=>sendText(formatSignal(signal)));
 queue=task.catch(()=>{});
 return task.then(result=>({sent:true,...result})).catch(error=>{
  sent.delete(key);sentInWindow=Math.max(0,sentInWindow-1);throw error;
 });
}
async function sendTest(){
 return sendText('✅ <b>SMART SIGNAL AI</b>\nاتصال ربات به کانال با موفقیت آزمایش شد.\nاین پیام فقط تست اتصال است؛ هیچ سفارش واقعی ارسال نمی‌شود.');
}
module.exports={status,publishSignal,sendTest};

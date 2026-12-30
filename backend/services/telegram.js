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
 return new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-arabext',{
  timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
 }).format(new Date()).replace('،', ' -');
}
function price(value){
 const n=Number(value);
 if(!Number.isFinite(n))return escapeHtml(value);
 return new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(n);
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
  '🚀 <b>PRO</b>',
  '',
  buy?'🟢 <b>BUY | خرید</b>':'🔴 <b>SELL | فروش</b>',
  '',
  '💎 <b>'+escapeHtml(s.symbol)+'</b>',
  '',
  '📊 '+(s.marketType==='futures'?'فیوچرز USDT-M':'اسپات')+' · ⏱ تایم‌فریم '+escapeHtml(s.interval||'۱ ساعته'),
  '',
  '💰 <b>مدیریت معامله</b>',
  '',
  '🎯 ورود: <code>'+escapeHtml(s.entry)+'</code>',
  '',
  '🛑 حد ضرر: <code>'+escapeHtml(s.stopLoss)+'</code>',
  '',
  ...(targets[0]!==undefined?['🥇 هدف اول: <code>'+escapeHtml(targets[0])+'</code>','']:[]),
  ...(targets[1]!==undefined?['🥈 هدف دوم: <code>'+escapeHtml(targets[1])+'</code>','']:[]),
  ...(targets[2]!==undefined?['🥉 هدف سوم: <code>'+escapeHtml(targets[2])+'</code>','']:[]),
  '🧠 <b>تحلیل هوشمند</b>',
  '',
  '⭐ قدرت سیگنال: <b>'+faNumber(s.score)+'٪</b>',
  '',
  '📈 احتمال رشد: <b>'+(probability!==undefined?faNumber(probability):'—')+'٪</b>',
  '',
  '🛡️ ریسک: <b>'+escapeHtml(risk)+'</b>',
  '',
  '🕰️ زمان ایران 🇮🇷 <code>'+iranTime()+'</code>'
 ];
 return lines.join('\\n');
}
function chartConfig(signal){
 const values=[Number(signal.entry),Number(signal.stopLoss),...(Array.isArray(signal.takeProfits)?signal.takeProfits.slice(0,3).map(Number):[])];
 const labels=['ENTRY','STOP LOSS',...(Array.isArray(signal.takeProfits)?signal.takeProfits.slice(0,3).map((_,i)=>'TARGET '+(i+1)):[])];
 if(values.some(v=>!Number.isFinite(v)||v<=0))throw new Error('Invalid signal price levels for chart.');
 const buy=signal.side==='BUY';
 return {
  type:'bar',
  data:{labels,datasets:[{
   label:'Price level',
   data:values,
   backgroundColor:labels.map((label)=>label==='ENTRY'?'#38bdf8':label==='STOP LOSS'?'#fb7185':'#34d399'),
   borderRadius:8,
   borderSkipped:false,
   barThickness:24
  }]},
  options:{
   indexAxis:'y',responsive:false,
   plugins:{
    legend:{display:false},
    title:{display:true,text:(buy?'BUY':'SELL')+' SIGNAL  •  '+String(signal.symbol||''),color:'#f8fafc',font:{size:20,weight:'bold'},padding:{top:18,bottom:16}},
    subtitle:{display:true,text:(signal.marketType==='futures'?'USDT-M FUTURES':'SPOT')+'  |  '+String(signal.interval||'1h')+'  |  SCORE '+Number(signal.score||0)+'/100',color:'#cbd5e1',font:{size:12},padding:{bottom:12}},
    datalabels:{display:true,anchor:'end',align:'right',color:'#f8fafc',font:{weight:'bold',size:12},formatter:(v)=>Number(v).toLocaleString('en-US',{maximumFractionDigits:8})}
   },
   scales:{
    x:{display:false,grid:{display:false},beginAtZero:false},
    y:{ticks:{color:'#e2e8f0',font:{size:12,weight:'bold'}},grid:{display:false}}
   }
  }
 };
}
async function createSignalImage(signal){
 const chart=encodeURIComponent(JSON.stringify(chartConfig(signal)));
 const url='https://quickchart.io/chart?width=900&height=520&format=png&version=4&backgroundColor=%23101827&c='+chart;
 const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error('Signal chart image generation failed.');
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
 if(!c.enabled||!c.token||!c.chatId||!signal||!['BUY','SELL'].includes(signal.side)||Number(signal.score)<c.minScore)return Promise.resolve({sent:false,reason:'filtered'});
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
async function sendTest(){
 return sendText('✅ <b>SMART SIGNAL AI</b>\nاتصال ربات به کانال با موفقیت آزمایش شد.\nاین پیام فقط تست اتصال است؛ هیچ سفارش واقعی ارسال نمی‌شود.');
}
module.exports={status,publishSignal,sendTest};

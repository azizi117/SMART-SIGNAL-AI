let latest=null, isAuthenticated=false;
const $=id=>document.getElementById(id);
async function api(path,options={}){const r=await fetch('/api'+path,{headers:{'content-type':'application/json',...(options.headers||{})},...options});let j;try{j=await r.json()}catch{throw new Error('پاسخ نامعتبر از سرویس دریافت شد')}if(!r.ok)throw new Error(j.error||'خطای سرویس');return j}
function setStatus(t,ok=false){$('api').textContent=t;document.querySelector('.status-dot').style.background=ok?'var(--green)':'var(--red)'}
function money(v){return Number(v).toLocaleString('en-US',{maximumFractionDigits:6})}
function cell(label,value){const d=document.createElement('div'),s=document.createElement('small'),b=document.createElement('b');s.textContent=label;b.textContent=value;d.append(s,b);return d}
function showAnalysis(a){latest=a;$('price').textContent=money(a.price);$('side').textContent=a.side;$('score').textContent=a.score+'/100';$('rsi').textContent=Number.isFinite(a.rsi)?a.rsi.toFixed(2):'—';$('signal-title').textContent=a.side==='BUY'?'فرصت خرید':a.side==='SELL'?'فرصت فروش':'عدم صدور سیگنال';$('signal-title').style.color=a.side==='BUY'?'var(--green)':a.side==='SELL'?'var(--red)':'var(--gold2)';$('signal-description').textContent=a.symbol+' · '+($('interval').selectedOptions[0]?.textContent||'۱ ساعت')+' · نسبت ریسک به بازده '+(Array.isArray(a.riskReward)?a.riskReward.map(x=>x+'R').join(' / '):(a.riskReward??'—'));$('signal-score').textContent=a.score+'/100';$('levels').replaceChildren(cell('قیمت ورود',money(a.entry)),cell('حد ضرر',money(a.stopLoss)),...a.takeProfits.map((x,i)=>cell('هدف '+(i+1),money(x))),cell('ریسک / بازده',Array.isArray(a.riskReward)?a.riskReward.map(x=>x+'R').join('، '):String(a.riskReward??'—')));$('reasons').replaceChildren(...(a.reasons||[]).map(t=>{const li=document.createElement('li');li.textContent=t;return li}));$('time').textContent='زمان تحلیل: '+new Date(a.createdAt).toLocaleString('fa-IR');$('notice').textContent=a.notice||'فقط Paper Trading؛ سفارش واقعی ارسال نمی‌شود.';$('paper-open').disabled=a.side==='WAIT'||!isAuthenticated;}
async function scan(){const symbol=$('symbol').value.trim().toUpperCase();if(!/^[A-Z0-9-]{5,40}$/.test(symbol)){$('signal-description').textContent='نماد معتبر وارد کنید؛ مثال BTCUSDT';return}$('scan').disabled=true;$('scan').textContent='در حال تحلیل…';try{showAnalysis(await api('/analyze/'+encodeURIComponent(symbol)+'?interval='+encodeURIComponent($('interval').value)+'&marketType='+encodeURIComponent($('marketType').value)));setStatus('سرویس متصل است',true)}catch(e){$('signal-description').textContent=e.message;setStatus('خطا در دریافت داده')}finally{$('scan').disabled=false;$('scan').textContent='تحلیل نماد ↗'}}
async function scanMarkets(){
 const b=$('marketScan'),box=$('scanResults'),progress=$('scanProgress');
 b.disabled=true;b.textContent='در حال آماده‌سازی…';box.textContent='در حال دریافت فهرست بازارهای توبیت…';
 progress.hidden=false;$('scanProgressFill').style.width='0%';$('scanProgressPercent').textContent='۰٪';$('scanProgressText').textContent='در حال آماده‌سازی اسکن…';
 try{
  let data=await api('/scan',{method:'POST',body:JSON.stringify({marketType:$('scanMarketType').value})});
  for(let i=0;i<1800&&!['completed','failed'].includes(data.status);i++){
   $('scanProgressFill').style.width=(data.percent||0)+'%';
   $('scanProgressPercent').textContent=(data.percent||0).toLocaleString('fa-IR')+'٪';
   $('scanProgressText').textContent='بررسی '+Number(data.scanned||0).toLocaleString('fa-IR')+' از '+Number(data.total||0).toLocaleString('fa-IR')+' نماد · موفق '+Number(data.successful||0).toLocaleString('fa-IR')+' · خطا '+Number(data.failed||0).toLocaleString('fa-IR');
   b.textContent='در حال اسکن '+(data.percent||0)+'٪';
   await new Promise(resolve=>setTimeout(resolve,1000));
   data=await api('/scan/'+encodeURIComponent(data.id));
  }
  if(data.status==='failed')throw new Error(data.error||'اسکن بازار ناموفق بود.');
  if(data.status!=='completed')throw new Error('زمان اسکن بیش از حد طولانی شد؛ دوباره تلاش کنید.');
  $('scanProgressFill').style.width='100%';$('scanProgressPercent').textContent='۱۰۰٪';
  $('scanProgressText').textContent='پایان اسکن · '+Number(data.successful).toLocaleString('fa-IR')+' تحلیل موفق · '+Number(data.failed).toLocaleString('fa-IR')+' خطا';
  box.replaceChildren();
  for(const x of data.results||[]){
   const row=document.createElement('div');row.className='scan-row';
   const sym=document.createElement('b');sym.textContent=x.symbol;
   const side=document.createElement('span');side.textContent=x.side;side.className=x.side==='BUY'?'buy':x.side==='SELL'?'sell':'';
   const score=document.createElement('span');score.textContent='امتیاز '+x.score;
   const change=document.createElement('span');change.textContent=x.change24h==null?'—':(Number(x.change24h)>0?'+':'')+Number(x.change24h).toFixed(2)+'٪';
   row.append(sym,side,score,change);
   row.addEventListener('click',()=>{$('marketType').value=x.marketType;$('symbol').value=x.symbol;scan();$('analysis').scrollIntoView()});
   row.style.cursor='pointer';box.append(row);
  }
  if(!data.results?.length)box.textContent='نتیجه قابل تحلیلی دریافت نشد.';
  if(data.failed){const p=document.createElement('p');p.className='empty';p.textContent=data.failed+' نماد به‌دلیل خطای داده تحلیل نشد.';box.append(p)}
  setStatus('اسکن توبیت تکمیل شد · '+data.successful+'/'+data.total,true);
 }catch(e){box.textContent=e.message;setStatus('خطا در اسکن بازار')}
 finally{b.disabled=false;b.textContent='شروع اسکن'}
}
async function closeTrade(trade,input,button){
 const exitPrice=Number(input.value);
 if(!Number.isFinite(exitPrice)||exitPrice<=0){input.setCustomValidity('قیمت خروج معتبر وارد کنید');input.reportValidity();return}
 input.setCustomValidity('');button.disabled=true;button.textContent='در حال بستن…';
 try{
  const pnlPct=((exitPrice-trade.entry)/trade.entry*100)*(trade.side==='BUY'?1:-1);
  await api('/paper/'+encodeURIComponent(trade.id)+'/close',{method:'PATCH',body:JSON.stringify({exitPrice,pnlPct})});
  await history();
 }catch(e){button.disabled=false;button.textContent='بستن معامله';$('notice').textContent='بستن معامله ناموفق بود: '+(e.message||'خطای ذخیره‌سازی')}
}
async function history(){
 const box=$('trades');
 if(!isAuthenticated){box.textContent='برای مشاهده معاملات، ابتدا وارد شوید.';return}
 try{
  const data=await api('/paper'),rows=(data.trades||[]).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,100);
  box.replaceChildren();
  const closed=rows.filter(t=>t.status==='CLOSED'),open=rows.filter(t=>t.status==='OPEN'),realized=closed.reduce((sum,t)=>sum+Number(t.pnlPct||0),0);
  const summary=document.createElement('div');summary.className='trade-summary';
  for(const [label,value] of [['معاملات باز',String(open.length)],['معاملات بسته',String(closed.length)],['مجموع بازده درصدی تحقق‌یافته',realized.toFixed(2)+'٪']]){
   const item=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('b');
   small.textContent=label;strong.textContent=value;item.append(small,strong);summary.append(item);
  }
  box.append(summary);
  if(!rows.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='هنوز معامله‌ای ثبت نشده است.';box.append(empty);return}
  for(const t of rows){
   const row=document.createElement('div');row.className='trade-row';
   const info=document.createElement('div');info.className='trade-info';
   const symbol=document.createElement('b');symbol.textContent=t.symbol;
   const detail=document.createElement('small');detail.textContent=(t.side==='BUY'?'خرید':'فروش')+' · '+(t.status==='OPEN'?'باز':'بسته');
   info.append(symbol,detail);
   const metrics=document.createElement('div');metrics.className='trade-metrics';
   metrics.textContent='ورود: '+money(t.entry)+' · حد ضرر: '+money(t.stopLoss)+' · بازده: '+(t.pnlPct==null?'در انتظار بستن':Number(t.pnlPct).toFixed(2)+'٪');
   row.append(info,metrics);
   if(t.status==='OPEN'){
    const actions=document.createElement('div');actions.className='trade-actions';
    const input=document.createElement('input');input.type='number';input.min='0';input.step='any';input.placeholder='قیمت خروج';input.setAttribute('aria-label','قیمت خروج '+t.symbol);
    const button=document.createElement('button');button.className='ghost';button.textContent='بستن معامله';
    button.addEventListener('click',()=>closeTrade(t,input,button));actions.append(input,button);row.append(actions);
   }
   box.append(row);
  }
 }catch(e){box.textContent='بارگذاری تاریخچه معاملات ناموفق بود: '+(e.message||'خطای دیتابیس')}
}
function setAuthMessage(message,isError=false){$('auth-message').textContent=message;$('auth-message').classList.toggle('error-text',isError)}
function renderAuth(){document.body.classList.toggle('authenticated',isAuthenticated);$('auth-form').hidden=isAuthenticated;$('auth-user').hidden=!isAuthenticated;$('auth-state').textContent=isAuthenticated?'شخصی و امن':'قفل';$('auth-state').classList.toggle('auth-on',isAuthenticated);$('paper-open').disabled=!latest||latest.side==='WAIT'||!isAuthenticated;if(isAuthenticated){setAuthMessage('ورود موفق؛ این فضای شخصی روی همین مرورگر فعال است.');refreshTelegram()}history()}
async function authAction(){const code=$('auth-code').value;if(!code){setAuthMessage('رمز ورود را وارد کنید.',true);return}const button=$('access-login');button.disabled=true;button.textContent='در حال بررسی…';try{await api('/access/login',{method:'POST',body:JSON.stringify({code})});isAuthenticated=true;$('auth-code').value='';renderAuth();setAuthMessage('ورود موفق بود.');await scan()}catch(e){setAuthMessage(e.message||'ورود ناموفق بود.',true)}finally{button.disabled=false;button.textContent='ورود به پنل'}}
async function initAuth(){try{const s=await api('/access/session');isAuthenticated=!!s.authenticated;renderAuth();if(isAuthenticated)await scan()}catch(e){isAuthenticated=false;renderAuth();setAuthMessage(e.message||'بررسی وضعیت ورود ناموفق بود.',true)}}

async function runProAnalysis(){
 const symbol=$('symbol').value.trim().toUpperCase(),type=$('marketType').value,box=$('proResult'),button=$('proAnalyze');
 button.disabled=true;button.textContent='در حال تحلیل سه تایم‌فریم…';box.textContent='دریافت داده‌های ۱۵ دقیقه، ۱ ساعت و ۴ ساعت…';
 try{
  const data=await api('/pro/analyze/'+encodeURIComponent(symbol)+'?marketType='+encodeURIComponent(type));
  const grid=document.createElement('div');grid.className='pro-result-grid';
  for(const [label,value] of [['جهت نهایی',data.side],['امتیاز ترکیبی',data.score+'/100'],['هم‌گرایی',data.consensus+'٪']]){
   const item=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('b');
   small.textContent=label;strong.textContent=value;item.append(small,strong);grid.append(item);
  }
  const frames=document.createElement('div');frames.className='pro-frame-list';
  for(const f of data.frames||[]){const row=document.createElement('div');row.className='pro-frame';const left=document.createElement('span'),right=document.createElement('span');left.textContent=f.interval+' · '+f.side;right.textContent='امتیاز '+f.score;row.append(left,right);frames.append(row)}
  const note=document.createElement('p');note.className='notice';note.textContent=(data.reasons||[]).join(' | ');
  box.replaceChildren(grid,frames,note);
  if(data.side!=='WAIT'){$('riskEntry').value=data.entry;$('riskStop').value=data.stopLoss}
 }catch(e){box.textContent=e.message}
 finally{button.disabled=false;button.textContent='تحلیل چندتایم‌فریمی'}
}
async function runBacktest(){
 const symbol=$('symbol').value.trim().toUpperCase(),type=$('marketType').value,interval=$('interval').value,box=$('backtestResult'),button=$('runBacktest');
 button.disabled=true;button.textContent='در حال بک‌تست…';box.textContent='دریافت حداکثر ۵۰۰ کندل تاریخی و شبیه‌سازی معاملات…';
 try{
  const d=await api('/pro/backtest/'+encodeURIComponent(symbol)+'?marketType='+encodeURIComponent(type)+'&interval='+encodeURIComponent(interval));
  const grid=document.createElement('div');grid.className='pro-result-grid';
  for(const [label,value] of [['تعداد معاملات',d.tradeCount],['نرخ برد',d.winRate+'٪'],['بازده خالص',d.netR+'R'],['برد / باخت',d.wins+' / '+d.losses],['افت سرمایه برحسب R',d.maxDrawdownR+'R'],['میانگین هر معامله',d.averageR+'R']]){
   const item=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('b');small.textContent=label;strong.textContent=value;item.append(small,strong);grid.append(item);
  }
  const p=document.createElement('p');p.className='notice';p.textContent=d.method+' تعداد کندل: '+d.candleCount;
  box.replaceChildren(grid,p);
 }catch(e){box.textContent=e.message}
 finally{button.disabled=false;button.textContent='اجرای بک‌تست ۵۰۰ کندل'}
}
async function calculateRisk(){
 const box=$('riskResult'),button=$('calcRisk');button.disabled=true;
 try{
  const d=await api('/risk/calc',{method:'POST',body:JSON.stringify({
   equity:Number($('riskEquity').value),riskPct:Number($('riskPct').value),
   entry:Number($('riskEntry').value),stopLoss:Number($('riskStop').value)
  })});
  const grid=document.createElement('div');grid.className='pro-result-grid';
  for(const [label,value] of [['مقدار ریسک مجاز',money(d.riskAmount)+' USDT'],['حجم دارایی',d.quantity.toPrecision(6)],['ارزش تقریبی پوزیشن',money(d.notional)+' USDT']]){
   const item=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('b');small.textContent=label;strong.textContent=value;item.append(small,strong);grid.append(item);
  }
  box.replaceChildren(grid);
 }catch(e){box.textContent=e.message}
 finally{button.disabled=false}
}


async function refreshTelegram(){
 if(!isAuthenticated){$('telegramState').textContent='پس از ورود بررسی می‌شود';$('telegramMessage').textContent='برای مشاهده وضعیت اتصال تلگرام وارد پنل شخصی شوید.';return}
 const state=$('telegramState'),bot=$('telegramBotStatus'),channel=$('telegramChannelStatus'),score=$('telegramMinScore'),message=$('telegramMessage');
 try{
  const d=await api('/telegram/status');
  bot.textContent=d.botConfigured?'توکن ثبت شده':'نیازمند توکن';
  channel.textContent=d.channelConfigured?'شناسه ثبت شده':'نیازمند شناسه کانال';
  score.textContent=d.minScore+'/100';
  state.textContent=d.enabled?'ارسال خودکار فعال':d.configured?'تنظیم شده ولی غیرفعال':'نیازمند تنظیمات';
  state.classList.toggle('auth-on',d.enabled);
  const toggle=$('telegramToggle');toggle.textContent=d.enabled?'خاموش کردن دریافت سیگنال':'روشن کردن دریافت سیگنال';toggle.className=d.enabled?'ghost':'primary';toggle.disabled=!d.configured;
  message.textContent=d.enabled?'دریافت سیگنال روشن است؛ اسکن بازار مستقل ادامه دارد.':'دریافت سیگنال خاموش است؛ اسکن بازار ادامه دارد و با روشن‌کردن دوباره، ارسال سیگنال‌ها از سر گرفته می‌شود.';
 }catch(e){state.textContent='خطا';message.textContent=e.message}
}
async function toggleTelegram(){
 const button=$('telegramToggle'),message=$('telegramMessage');
 button.disabled=true;
 try{
  const current=await api('/telegram/status');
  const next=await api('/telegram/toggle',{method:'POST',body:JSON.stringify({enabled:!current.enabled})});
  message.textContent=next.enabled?'دریافت سیگنال روشن شد؛ اسکن بازار ادامه دارد.':'دریافت سیگنال خاموش شد؛ اسکن بازار همچنان ادامه دارد.';
  await refreshTelegram();
 }catch(e){message.textContent=e.message}
 finally{button.disabled=false}
}
async function testTelegram(){
 const button=$('telegramTest'),message=$('telegramMessage');button.disabled=true;button.textContent='در حال ارسال…';
 try{await api('/telegram/test',{method:'POST'});message.textContent='پیام آزمایشی با موفقیت به کانال ارسال شد.'}
 catch(e){message.textContent=e.message}
 finally{button.disabled=false;button.textContent='ارسال پیام آزمایشی'}
}

$('telegramRefresh').addEventListener('click',refreshTelegram);$('telegramTest').addEventListener('click',testTelegram);$('telegramToggle').addEventListener('click',toggleTelegram);
$('proAnalyze').addEventListener('click',runProAnalysis);$('runBacktest').addEventListener('click',runBacktest);$('calcRisk').addEventListener('click',calculateRisk);
$('access-login').addEventListener('click',authAction);$('auth-code').addEventListener('keydown',e=>{if(e.key==='Enter')authAction()});
$('sign-out').addEventListener('click',async()=>{try{await api('/access/logout',{method:'POST'})}finally{isAuthenticated=false;renderAuth();setAuthMessage('از پنل خارج شدید.')}});
$('scan').addEventListener('click',scan);$('marketScan').addEventListener('click',scanMarkets);$('refresh').addEventListener('click',()=>{health();scan();history()});$('symbol').addEventListener('keydown',e=>{if(e.key==='Enter')scan()});$('paper-open').addEventListener('click',async()=>{if(!latest||latest.side==='WAIT'||!isAuthenticated)return;const b=$('paper-open');b.disabled=true;try{await api('/paper',{method:'POST',body:JSON.stringify({symbol:latest.symbol,side:latest.side,entry:latest.entry,stopLoss:latest.stopLoss,takeProfits:latest.takeProfits})});await history();b.textContent='معامله ذخیره شد'}catch(e){$('notice').textContent='ثبت معامله ناموفق بود: '+(e.message||'خطای ذخیره‌سازی');b.disabled=false}});
async function health(){try{const h=await api('/health');setStatus('API متصل · '+h.mode+' · '+h.storage,true)}catch{setStatus('API در دسترس نیست')}}
$('marketType').addEventListener('change',()=>{const symbol=$('symbol').value.trim().toUpperCase();if($('marketType').value==='futures'&&!symbol.includes('-SWAP-')&&/^[A-Z0-9]+USDT$/.test(symbol))$('symbol').value=symbol.replace(/USDT$/,'-SWAP-USDT');else if($('marketType').value==='spot')$('symbol').value=symbol.replace(/-SWAP-USDT$/,'USDT')});
health();initAuth();refreshTelegram();

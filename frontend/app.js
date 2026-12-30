let latest=null;const $=id=>document.getElementById(id);
async function api(path,options={}){const r=await fetch('/api'+path,{headers:{'content-type':'application/json',...(options.headers||{})},...options});let j;try{j=await r.json()}catch{throw new Error('پاسخ نامعتبر از سرویس دریافت شد')}if(!r.ok)throw new Error(j.error||'خطای سرویس');return j}
function setStatus(t,ok=false){$('api').textContent=t;document.querySelector('.status-dot').style.background=ok?'var(--green)':'var(--red)'}
function money(v){return Number(v).toLocaleString('en-US',{maximumFractionDigits:6})}
function cell(label,value){const d=document.createElement('div'),s=document.createElement('small'),b=document.createElement('b');s.textContent=label;b.textContent=value;d.append(s,b);return d}
function showAnalysis(a){latest=a;$('price').textContent=money(a.price);$('side').textContent=a.side;$('score').textContent=a.score+'/100';$('rsi').textContent=Number.isFinite(a.rsi)?a.rsi.toFixed(2):'—';$('signal-title').textContent=a.side==='BUY'?'فرصت خرید':a.side==='SELL'?'فرصت فروش':'عدم صدور سیگنال';$('signal-title').style.color=a.side==='BUY'?'var(--green)':a.side==='SELL'?'var(--red)':'var(--gold2)';$('signal-description').textContent=a.symbol+' · '+($('interval').selectedOptions[0]?.textContent||'۱ ساعت')+' · نسبت ریسک به بازده '+(Array.isArray(a.riskReward)?a.riskReward.map(x=>x+'R').join(' / '):(a.riskReward??'—'));$('signal-score').textContent=a.score+'/100';$('levels').replaceChildren(cell('قیمت ورود',money(a.entry)),cell('حد ضرر',money(a.stopLoss)),...a.takeProfits.map((x,i)=>cell('هدف '+(i+1),money(x))),cell('ریسک / بازده',Array.isArray(a.riskReward)?a.riskReward.map(x=>x+'R').join('، '):String(a.riskReward??'—')));$('reasons').replaceChildren(...(a.reasons||[]).map(t=>{const li=document.createElement('li');li.textContent=t;return li}));$('time').textContent='زمان تحلیل: '+new Date(a.createdAt).toLocaleString('fa-IR');$('notice').textContent=a.notice||'فقط Paper Trading؛ سفارش واقعی ارسال نمی‌شود.';$('paper-open').disabled=a.side==='WAIT';}
async function scan(){const symbol=$('symbol').value.trim().toUpperCase();if(!/^[A-Z0-9]{5,20}$/.test(symbol)){$('signal-description').textContent='نماد معتبر وارد کنید؛ مثال BTCUSDT';return}$('scan').disabled=true;$('scan').textContent='در حال تحلیل…';try{showAnalysis(await api('/analyze/'+encodeURIComponent(symbol)+'?interval='+encodeURIComponent($('interval').value)));setStatus('سرویس متصل است',true)}catch(e){$('signal-description').textContent=e.message;setStatus('خطا در دریافت داده')}finally{$('scan').disabled=false;$('scan').textContent='تحلیل نماد ↗'}}
async function scanMarkets(){const b=$('marketScan');b.disabled=true;b.textContent='در حال اسکن…';$('scanResults').textContent='در حال دریافت و تحلیل بازارها…';try{const data=await api('/scan?limit=10');const body=$('scanResults');body.replaceChildren();for(const x of data.results||[]){const row=document.createElement('div');row.className='scan-row';const sym=document.createElement('b');sym.textContent=x.symbol;const side=document.createElement('span');side.textContent=x.side;side.className=x.side==='BUY'?'buy':x.side==='SELL'?'sell':'';const score=document.createElement('span');score.textContent='امتیاز '+x.score;const change=document.createElement('span');change.textContent='تغییر ۲۴ساعته '+Number(x.change24h).toFixed(2)+'٪';row.append(sym,side,score,change);row.addEventListener('click',()=>{$('symbol').value=x.symbol;scan();$('analysis').scrollIntoView()});row.style.cursor='pointer';body.append(row)}if(!data.results?.length)body.textContent='نتیجه قابل تحلیلی دریافت نشد.';if(data.errors?.length){const p=document.createElement('p');p.className='empty';p.textContent=data.errors.length+' نماد به‌دلیل خطای داده تحلیل نشد.';body.append(p)}setStatus('اسکن بازار تکمیل شد',true)}catch(e){$('scanResults').textContent=e.message;setStatus('خطا در اسکن بازار')}finally{b.disabled=false;b.textContent='شروع اسکن'}}
async function closeTrade(trade,input,button){
 const exitPrice=Number(input.value);
 if(!Number.isFinite(exitPrice)||exitPrice<=0){input.setCustomValidity('قیمت خروج معتبر وارد کنید');input.reportValidity();return}
 input.setCustomValidity('');button.disabled=true;button.textContent='در حال بستن…';
 try{await api('/paper/'+encodeURIComponent(trade.id)+'/close',{method:'POST',body:JSON.stringify({exitPrice})});await history()}
 catch(e){button.disabled=false;button.textContent='بستن معامله';$('notice').textContent=e.message}
}
async function history(){
 try{
  const rows=await api('/paper'),box=$('trades');box.replaceChildren();
  const closed=rows.filter(t=>t.status==='CLOSED'),open=rows.filter(t=>t.status==='OPEN');
  const realized=closed.reduce((sum,t)=>sum+Number(t.pnlPct||0),0);
  const summary=document.createElement('div');summary.className='trade-summary';
  for(const [label,value] of [['معاملات باز',String(open.length)],['معاملات بسته',String(closed.length)],['مجموع بازده درصدی تحقق‌یافته',realized.toFixed(2)+'٪']]){const item=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('b');small.textContent=label;strong.textContent=value;item.append(small,strong);summary.append(item)}
  box.append(summary);
  if(!rows.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='هنوز معامله‌ای ثبت نشده است.';box.append(empty);return}
  for(const t of rows){
   const row=document.createElement('div');row.className='trade-row';
   const info=document.createElement('div');info.className='trade-info';
   const symbol=document.createElement('b');symbol.textContent=t.symbol;
   const detail=document.createElement('small');detail.textContent=(t.side==='BUY'?'خرید':'فروش')+' · '+(t.status==='OPEN'?'باز':'بسته');
   info.append(symbol,detail);
   const metrics=document.createElement('div');metrics.className='trade-metrics';
   const pnl=t.pnlPct==null?'در انتظار بستن':Number(t.pnlPct).toFixed(2)+'٪';
   metrics.textContent='ورود: '+money(t.entry)+' · حد ضرر: '+money(t.stopLoss)+' · بازده: '+pnl;
   row.append(info,metrics);
   if(t.status==='OPEN'){
    const actions=document.createElement('div');actions.className='trade-actions';
    const input=document.createElement('input');input.type='number';input.min='0';input.step='any';input.placeholder='قیمت خروج';input.setAttribute('aria-label','قیمت خروج '+t.symbol);
    const button=document.createElement('button');button.className='ghost';button.textContent='بستن معامله';
    button.addEventListener('click',()=>closeTrade(t,input,button));actions.append(input,button);row.append(actions);
   }
   box.append(row);
  }
 }catch(e){$('trades').textContent=e.message}
}
async function health(){try{const h=await api('/health');setStatus('API متصل · '+h.mode+' · '+h.storage,true)}catch{setStatus('API در دسترس نیست')}}
$('scan').addEventListener('click',scan);$('marketScan').addEventListener('click',scanMarkets);$('refresh').addEventListener('click',()=>{health();scan();history()});$('symbol').addEventListener('keydown',e=>{if(e.key==='Enter')scan()});$('paper-open').addEventListener('click',async()=>{if(!latest||latest.side==='WAIT')return;const b=$('paper-open');b.disabled=true;try{await api('/paper',{method:'POST',body:JSON.stringify({symbol:latest.symbol,side:latest.side,entry:latest.entry,stopLoss:latest.stopLoss,takeProfits:latest.takeProfits})});await history();b.textContent='معامله ثبت شد'}catch(e){$('notice').textContent=e.message;b.disabled=false}});
health();scan();history();

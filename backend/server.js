require('dotenv').config();
const express=require('express');
const helmet=require('helmet');
const path=require('path');
const crypto=require('crypto');
const {market}=require('./services/market');
const {scanMarkets}=require('./services/scanner');
const {analyze}=require('../engine/analyzer');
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
app.get('/api/health',(req,res)=>{
 const url=process.env.SUPABASE_URL;
 const key=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY;
 if(!url||!key)return res.status(503).json({error:'تنظیمات اتصال حساب کاربری هنوز کامل نشده است.'});
 res.set('Cache-Control','no-store').json({supabaseUrl:url,supabaseKey:key});
});
app.get('/api/health',(req,res)=>res.json({ok:true,service:'SMART SIGNAL AI',mode:'PAPER_ONLY',storage:'browser-local',uptimeSeconds:Math.floor(process.uptime()),time:new Date().toISOString()}));
app.get('/api/market/:symbol',async(req,res)=>{try{res.json(await market(req.params.symbol.toUpperCase(),req.query.interval||'1h'));}catch(e){const bad=/نامعتبر|پشتیبانی نمی‌شود|کندل/.test(e.message);res.status(bad?400:502).json({error:bad?e.message:'دریافت داده بازار ناموفق بود'});}});
app.get('/api/analyze/:symbol',async(req,res)=>{try{const data=await market(req.params.symbol.toUpperCase(),req.query.interval||'1h');res.json(analyze(data));}catch(e){const bad=/نامعتبر|پشتیبانی نمی‌شود|حداقل ۳۰ کندل/.test(e.message);res.status(bad?400:502).json({error:bad?e.message:'تحلیل انجام نشد؛ منبع داده بازار را بررسی کنید.'});}});
app.get('/api/scan',async(req,res)=>{try{res.json(await scanMarkets(req.query.limit||10));}catch(e){res.status(502).json({error:'اسکن بازار ناموفق بود؛ منبع داده بازار را بررسی کنید.'});}});
// Legacy in-memory trade endpoints are intentionally disabled. Trades use Supabase Auth + RLS in the browser.
app.all('/api/paper*',(req,res)=>res.status(410).json({error:'ذخیره معاملات به حساب کاربری منتقل شده است؛ وارد حساب شوید.'}));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'../frontend/index.html')));
app.use((err,req,res,next)=>{
 if(res.headersSent)return next(err);
 const status=Number.isInteger(err.status)&&err.status>=400&&err.status<500?err.status:500;
 res.status(status).json({error:status===400?'درخواست نامعتبر است':'خطای داخلی سرویس'});
});
const port=Number(process.env.PORT)||3000;
app.listen(port,()=>console.log('SMART SIGNAL AI listening on '+port));

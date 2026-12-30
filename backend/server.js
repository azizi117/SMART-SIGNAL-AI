require('dotenv').config();
const express=require('express');
const helmet=require('helmet');
const path=require('path');
const {market}=require('./services/market');
const {scanMarkets}=require('./services/scanner');
const {analyze}=require('../engine/analyzer');
const {store}=require('./services/store');
const app=express();
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'32kb'}));
app.use(express.static(path.join(__dirname,'../frontend')));

// Lightweight per-process API throttling to limit accidental or abusive request bursts.
const rateBuckets=new Map();
app.use('/api',(req,res,next)=>{
 const now=Date.now(),key=req.ip||req.socket.remoteAddress||'unknown';
 let bucket=rateBuckets.get(key);
 if(!bucket||now-bucket.startedAt>=60000){bucket={startedAt:now,count:0};rateBuckets.set(key,bucket);}
 bucket.count++;
 if(rateBuckets.size>5000){for(const [k,v] of rateBuckets){if(now-v.startedAt>=60000)rateBuckets.delete(k);}}
 if(bucket.count>120){res.set('Retry-After','60');return res.status(429).json({error:'تعداد درخواست‌ها زیاد است؛ یک دقیقه دیگر تلاش کنید.'});}
 next();
});
app.get('/api/health',(req,res)=>res.json({ok:true,service:'SMART SIGNAL AI',mode:'PAPER_ONLY',storage:store.mode,time:new Date().toISOString()}));
app.get('/api/market/:symbol',async(req,res)=>{try{res.json(await market(req.params.symbol.toUpperCase(),req.query.interval||'1h'));}catch(e){const bad=/نامعتبر|پشتیبانی نمی‌شود/.test(e.message);res.status(bad?400:502).json({error:bad?e.message:'دریافت داده بازار ناموفق بود'});}});
app.get('/api/analyze/:symbol',async(req,res)=>{try{const data=await market(req.params.symbol.toUpperCase(),req.query.interval||'1h');res.json(analyze(data));}catch(e){const bad=/نامعتبر|پشتیبانی نمی‌شود|حداقل ۳۰ کندل/.test(e.message);res.status(bad?400:502).json({error:bad?e.message:'تحلیل انجام نشد؛ منبع داده بازار را بررسی کنید.'});}});
app.get('/api/scan',async(req,res)=>{try{res.json(await scanMarkets(req.query.limit||10));}catch(e){res.status(502).json({error:'اسکن بازار ناموفق بود؛ منبع داده بازار را بررسی کنید.'});}});
app.get('/api/paper',(req,res)=>res.json(store.list()));
app.post('/api/paper',(req,res)=>{try{res.status(201).json(store.open(req.body));}catch(e){res.status(400).json({error:e.message});}});
app.post('/api/paper/:id/close',(req,res)=>{try{res.json(store.close(req.params.id,req.body?.exitPrice));}catch(e){res.status(400).json({error:e.message});}});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'../frontend/index.html')));
const port=Number(process.env.PORT)||3000;
app.listen(port,()=>console.log('SMART SIGNAL AI listening on '+port));

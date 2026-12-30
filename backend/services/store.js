const {randomUUID}=require('crypto');
const rows=[];
const finitePositive=value=>Number.isFinite(Number(value))&&Number(value)>0;
const store={
 mode:'in-memory (Supabase not configured)',
 list(){return rows.slice().reverse();},
 open(input){
  const {symbol,side,entry,stopLoss,takeProfits}=input||{};
  if(typeof symbol!=='string'||!/^[A-Z0-9]{5,20}$/.test(symbol)) throw new Error('نماد نامعتبر است');
  if(!['BUY','SELL'].includes(side)) throw new Error('جهت نامعتبر است');
  const e=Number(entry),sl=Number(stopLoss),tps=Array.isArray(takeProfits)?takeProfits.map(Number):[];
  if(!finitePositive(e)||!finitePositive(sl)||tps.length!==5||tps.some(x=>!finitePositive(x))) throw new Error('Entry، حد ضرر و پنج هدف معتبر الزامی است');
  if(side==='BUY' ? sl>=e||tps.some(x=>x<=e) : sl<=e||tps.some(x=>x>=e)) throw new Error('سطوح با جهت معامله سازگار نیستند');
  const row={id:randomUUID(),symbol,side,entry:e,stopLoss:sl,takeProfits:tps,status:'OPEN',createdAt:new Date().toISOString()};
  rows.push(row);return row;
 },
 close(id,exitPrice){
  const row=rows.find(x=>x.id===id&&x.status==='OPEN');
  const exit=Number(exitPrice);
  if(!row||!finitePositive(exit)) throw new Error('معامله باز یافت نشد یا قیمت خروج نامعتبر است');
  row.exitPrice=exit;row.pnlPct=((exit-row.entry)/row.entry*100)*(row.side==='BUY'?1:-1);
  row.status='CLOSED';row.closedAt=new Date().toISOString();return row;
 }
};
module.exports={store};

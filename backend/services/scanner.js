const {market,exchangeInfo}=require('./market');
const {analyze}=require('../../engine/analyzer');
async function scanMarkets(marketType='both',limit=0){
 if(!['spot','futures','both'].includes(marketType))throw new Error('نوع بازار نامعتبر است');
 const info=await exchangeInfo();
 const spot=marketType==='futures'?[]:(info.symbols||[]).filter(x=>x.status==='TRADING'&&x.quoteAsset==='USDT').map(x=>({symbol:x.symbol,marketType:'spot'}));
 const futures=marketType==='spot'?[]:(info.contracts||[]).filter(x=>x.status==='TRADING'&&x.quoteAsset==='USDT'&&x.inverse===false).map(x=>({symbol:x.symbol,marketType:'futures'}));
 const selected=[...spot,...futures];
 if(!selected.length)throw new Error('هیچ نماد فعال USDT در توبیت پیدا نشد');
 const results=[],errors=[];let index=0;
 async function worker(){while(index<selected.length){const item=selected[index++];try{const data=await market(item.symbol,'1h',100,item.marketType);const signal=analyze(data);results.push({...signal,marketType:item.marketType,change24h:null});}catch(e){errors.push({symbol:item.symbol,marketType:item.marketType,error:e.message});}}}
 await Promise.all(Array.from({length:5},worker));
 results.sort((a,b)=>b.score-a.score);
 return {provider:'Toobit',marketType,interval:'1h',scanned:selected.length,successful:results.length,failed:errors.length,errors:errors.slice(0,30),results,createdAt:new Date().toISOString(),mode:'PAPER_ONLY'};
}
module.exports={scanMarkets};

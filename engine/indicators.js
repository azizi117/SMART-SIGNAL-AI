function ema(values,period){if(!Array.isArray(values)||values.length<period||period<1)return null;const k=2/(period+1);let v=values.slice(0,period).reduce((a,b)=>a+b,0)/period;for(const x of values.slice(period))v=x*k+v*(1-k);return v;}
function sma(values,period){if(!Array.isArray(values)||values.length<period||period<1)return null;const s=values.slice(-period);return s.reduce((a,b)=>a+b,0)/period;}
// Wilder's RSI: initial simple averages followed by Wilder smoothing.
function rsi(values,period=14){
 if(!Array.isArray(values)||!Number.isInteger(period)||period<1||values.length<=period)return null;
 let gains=0,losses=0;
 for(let i=1;i<=period;i++){const d=values[i]-values[i-1];if(d>0)gains+=d;else losses-=d;}
 let avgGain=gains/period,avgLoss=losses/period;
 for(let i=period+1;i<values.length;i++){
  const d=values[i]-values[i-1],gain=Math.max(d,0),loss=Math.max(-d,0);
  avgGain=((avgGain*(period-1))+gain)/period;
  avgLoss=((avgLoss*(period-1))+loss)/period;
 }
 if(avgGain===0&&avgLoss===0)return 50;
 if(avgLoss===0)return 100;
 if(avgGain===0)return 0;
 return 100-100/(1+avgGain/avgLoss);
}
function macd(values){const line=ema(values,12)-ema(values,26);if(!Number.isFinite(line))return null;const series=[];for(let i=25;i<values.length;i++){const v=ema(values.slice(0,i+1),12)-ema(values.slice(0,i+1),26);if(Number.isFinite(v))series.push(v);}const signal=ema(series,9);return {line,signal,histogram:signal==null?null:line-signal};}
function bands(values,p=20){if(!Array.isArray(values)||values.length<p)return null;const m=sma(values,p),s=values.slice(-p),sd=Math.sqrt(s.reduce((a,b)=>a+(b-m)**2,0)/p);return {middle:m,upper:m+2*sd,lower:m-2*sd};}
function atr(candles,period=14){if(!Array.isArray(candles)||candles.length<=period)return null;const tr=[];for(let i=1;i<candles.length;i++){const c=candles[i],prev=candles[i-1].close;tr.push(Math.max(c.high-c.low,Math.abs(c.high-prev),Math.abs(c.low-prev)));}return sma(tr,period);}
function supportResistance(candles,lookback=30){if(!Array.isArray(candles)||candles.length<2)return null;const s=candles.slice(-lookback);return {support:Math.min(...s.map(x=>x.low)),resistance:Math.max(...s.map(x=>x.high))};}
function fibonacci(candles,lookback=60){if(!Array.isArray(candles)||candles.length<2)return null;const s=candles.slice(-lookback),high=Math.max(...s.map(x=>x.high)),low=Math.min(...s.map(x=>x.low)),d=high-low;return {high,low,levels:{'0.236':high-d*.236,'0.382':high-d*.382,'0.5':high-d*.5,'0.618':high-d*.618,'0.786':high-d*.786}};}
module.exports={ema,sma,rsi,macd,bands,atr,supportResistance,fibonacci};

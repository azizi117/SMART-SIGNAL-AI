function ema(values,period){if(values.length<period)return null;const k=2/(period+1);let v=values.slice(0,period).reduce((a,b)=>a+b,0)/period;for(const x of values.slice(period))v=x*k+v*(1-k);return v;}
function rsi(values,period=14){if(values.length<=period)return null;let g=0,l=0;for(let i=values.length-period;i<values.length;i++){const d=values[i]-values[i-1];if(d>0)g+=d;else l-=d;}if(l===0)return 100;return 100-100/(1+g/l);}
function macd(values){const a=ema(values,12),b=ema(values,26);return a==null||b==null?null:a-b;}
function bands(values,p=20){if(values.length<p)return null;const s=values.slice(-p),m=s.reduce((a,b)=>a+b,0)/p,sd=Math.sqrt(s.reduce((a,b)=>a+(b-m)**2,0)/p);return {middle:m,upper:m+2*sd,lower:m-2*sd};}
module.exports={ema,rsi,macd,bands};

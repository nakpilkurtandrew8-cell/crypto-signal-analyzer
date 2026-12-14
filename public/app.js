const $ = id => document.getElementById(id);
const state = { symbol:"BTCUSDT", tf:"15m", candles:[], ticker:null, provider:"—", fx:null, analysis:null, timer:null, lastError:null };
const API = "";
const fmt = (n, digits=2) => Number.isFinite(n) ? n.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits}) : "—";
const priceFmt = n => Number.isFinite(n) ? (n>=1000 ? fmt(n,2) : n>=1 ? fmt(n,3) : fmt(n,6)) : "—";
const money = n => Number.isFinite(n) ? "₱"+fmt(n,2) : "—";
const intervals = {"1m":60,"5m":300,"15m":900,"1h":3600,"4h":14400,"1d":86400};

async function api(path) {
  const r = await fetch(API+path,{cache:"no-store"});
  const data = await r.json();
  if(!r.ok) throw new Error(data.error || `Server error ${r.status}`);
  return data;
}
function setConnection(ok,msg) {
  $("connection").className = "connection "+(ok?"ok":"bad");
  $("connection").lastChild.textContent = " "+msg;
  $("footerStatus").textContent = msg;
}
async function loadFx() {
  try {
    const r=await fetch("https://open.er-api.com/v6/latest/USD",{cache:"no-store"});
    const d=await r.json();
    if(d.result!=="success" || !d.rates?.PHP) throw new Error("FX feed unavailable");
    state.fx=d.rates.PHP; $("fx-rate").textContent="₱"+fmt(state.fx,2); $("fx-status").textContent="USD/PHP reference rate · "+new Date(d.time_last_update_utc).toLocaleDateString();
    recalc();
  } catch(e) { $("fx-rate").textContent="Unavailable"; $("fx-status").textContent="Could not load a current FX reference"; }
}
async function loadMarket() {
  try {
    const [t,c]=await Promise.all([
      api(`/api/ticker?symbol=${state.symbol}`),
      api(`/api/klines?symbol=${state.symbol}&interval=${state.tf}&limit=500`)
    ]);
    if(!Array.isArray(c.candles)||c.candles.length<60) throw new Error("Not enough historical candles for reliable indicator calculation.");
    state.ticker=t; state.candles=c.candles; state.provider=`${t.provider}${c.provider!==t.provider?" / "+c.provider:""}`;
    state.lastError=null;
    renderTicker(t); analyze(); drawChart(); setConnection(true,`Connected · ${state.provider}`);
    $("providerLabel").textContent=state.provider;
    $("updatedAt").textContent="Updated "+new Date().toLocaleTimeString();
    $("chartStatus").textContent=`${c.candles.length} candles · ${c.provider}`;
  } catch(e) {
    state.lastError=e.message; setConnection(false,"Market data unavailable · "+e.message);
    $("chartStatus").textContent="No verified candle data"; $("signalBadge").className="signal-badge wait";
    $("signalBadge").innerHTML="<strong>WAIT</strong><small>Market data unavailable</small>";
    $("reasons").innerHTML=`<li>${escapeHtml(e.message)}</li><li>No signal is generated without verified data.</li>`;
    $("setupNotice").textContent="No setup: verified market data is unavailable.";
  }
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function loadAllTickers(){
  for(const sym of ["BTCUSDT","ETHUSDT"]){
    try{const t=await api(`/api/ticker?symbol=${sym}`);renderTicker(t);}
    catch(e){$(sym==="BTCUSDT"?"BTC-change":sym==="ETHUSDT"?"ETH-change":"EUR-change").textContent="Market data unavailable";}
  }
}
function renderTicker(t){
  const key=t.symbol==="BTCUSDT"?"BTC":t.symbol==="ETHUSDT"?"ETH":"EUR";
  $(key+"-price").textContent=t.price?priceFmt(t.price)+(t.symbol==="EURUSD"?" USD":" USDT"):"—";
  const change=$(key+"-change"); change.textContent=Number.isFinite(t.change24h)?`${t.change24h>=0?"+":""}${fmt(t.change24h,2)}% · 24h`:"24h change unavailable";
  change.className="ticker-change "+(t.change24h>=0?"positive":t.change24h<0?"negative":"");
}
function ema(values,period){
  const out=Array(values.length).fill(null); if(values.length<period)return out;
  const k=2/(period+1); let prev=values.slice(0,period).reduce((a,b)=>a+b,0)/period; out[period-1]=prev;
  for(let i=period;i<values.length;i++){prev=values[i]*k+prev*(1-k);out[i]=prev;} return out;
}
function rsi(values,period=14){
  const out=Array(values.length).fill(null); if(values.length<=period)return out;
  let gain=0,loss=0; for(let i=1;i<=period;i++){const d=values[i]-values[i-1];gain+=Math.max(d,0);loss+=Math.max(-d,0);}
  let ag=gain/period,al=loss/period; out[period]=al===0?100:100-100/(1+ag/al);
  for(let i=period+1;i<values.length;i++){const d=values[i]-values[i-1];ag=(ag*(period-1)+Math.max(d,0))/period;al=(al*(period-1)+Math.max(-d,0))/period;out[i]=al===0?100:100-100/(1+ag/al);} return out;
}
function calcIndicators(c){
  const close=c.map(x=>x.close), e9=ema(close,9),e21=ema(close,21),e50=ema(close,50),r=rsi(close);
  const e12=ema(close,12),e26=ema(close,26),macd=close.map((_,i)=>e12[i]!==null&&e26[i]!==null?e12[i]-e26[i]:null);
  const validMacd=macd.map((v,i)=>v===null?0:v); const sig=ema(validMacd,9);
  const hist=macd.map((v,i)=>v===null||sig[i]===null?null:v-sig[i]);
  const tr=c.map((x,i)=>i===0?x.high-x.low:Math.max(x.high-x.low,Math.abs(x.high-c[i-1].close),Math.abs(x.low-c[i-1].close)));
  const atr=Array(c.length).fill(null); if(c.length>14){let a=tr.slice(1,15).reduce((s,v)=>s+v,0)/14;atr[14]=a;for(let i=15;i<c.length;i++){a=(a*13+tr[i])/14;atr[i]=a;}}
  return {e9,e21,e50,r,macd,sig,hist,atr};
}
function evaluate(c,ind,i){
  const x=c[i], prev=i-1; if(i<55||!ind.atr[i]||ind.r[i]===null||ind.hist[i]===null)return {signal:"WAIT",score:0,reasons:["Insufficient indicator history."],trend:"Unavailable"};
  const bullish=[],bearish=[];
  if(ind.e9[i]>ind.e21[i]&&ind.e21[i]>ind.e50[i])bullish.push("EMA 9 > EMA 21 > EMA 50: bullish alignment"); else if(ind.e9[i]<ind.e21[i]&&ind.e21[i]<ind.e50[i])bearish.push("EMA 9 < EMA 21 < EMA 50: bearish alignment"); else bullish.push("EMAs are mixed: trend is not fully aligned");
  if(ind.r[i]>=50&&ind.r[i]<=70)bullish.push(`RSI ${fmt(ind.r[i],1)} supports positive momentum`); else if(ind.r[i]<45)bearish.push(`RSI ${fmt(ind.r[i],1)} shows weak momentum`); else if(ind.r[i]>70)bearish.push(`RSI ${fmt(ind.r[i],1)} is elevated; avoid chasing`);
  if(ind.macd[i]>ind.sig[i]&&ind.hist[i]>0)bullish.push("MACD is above signal line with positive histogram"); else if(ind.macd[i]<ind.sig[i]&&ind.hist[i]<0)bearish.push("MACD is below signal line with negative histogram");
  if(x.close>x.open)bullish.push("Latest candle closed above its open"); else bearish.push("Latest candle closed below its open");
  const avgVol=c.slice(Math.max(0,i-20),i).reduce((s,v)=>s+v.volume,0)/Math.min(20,i);
  if(avgVol>0&&x.volume>avgVol) (x.close>=x.open?bullish:bearish).push("Volume is above its recent average");
  const b=bullish.length-(bullish.some(x=>x.startsWith("EMAs are mixed"))?1:0), s=bearish.length;
  let signal="WAIT";
  if(b>=3&&b>s+1&&ind.r[i]<70&&ind.e9[i]>ind.e21[i])signal="BUY";
  if(s>=3&&s>b+1&&ind.r[i]>30&&ind.e9[i]<ind.e21[i])signal="SELL";
  const reasons=[...bullish,...bearish];
  if(signal==="WAIT")reasons.push("Conditions are mixed or do not meet the minimum rule threshold.");
  return {signal,score:Math.round(Math.max(b,s)/5*100),reasons,trend:ind.e9[i]>ind.e21[i]?"Bullish":ind.e9[i]<ind.e21[i]?"Bearish":"Mixed",atr:ind.atr[i],entry:x.close};
}
function analyze(){
  const previousSignal=state.currentSignal?.signal || "WAIT";
  const c=state.candles,ind=calcIndicators(c); state.analysis=ind;
  const i=c.length-2; // use last fully closed candle only
  const a=evaluate(c,ind,i),x=c[i]; state.currentSignal=a;
  if(a.signal!=="WAIT" && a.signal!==previousSignal) notifySignal(a.signal);
  const fmtMetric=(id,v,d=2)=>$(id).textContent=Number.isFinite(v)?priceFmt(v):"—";
  $("rsi").textContent=fmt(ind.r[i],1); $("rsi-note").textContent=ind.r[i]>70?"Elevated momentum":ind.r[i]<30?"Low momentum":"Middle range";
  $("macd").textContent=fmt(ind.macd[i],4); $("macd-note").textContent=ind.hist[i]>=0?"Histogram positive":"Histogram negative";
  fmtMetric("ema9",ind.e9[i]);fmtMetric("ema21",ind.e21[i]);fmtMetric("ema50",ind.e50[i]);fmtMetric("atr",ind.atr[i]);
  const recent=c.slice(Math.max(0,i-49),i+1),sup=Math.min(...recent.map(v=>v.low)),res=Math.max(...recent.map(v=>v.high));
  fmtMetric("support",sup);fmtMetric("resistance",res);$("volume").textContent=fmt(x.volume,3);$("volume-note").textContent="Base-asset volume";
  $("signalBadge").className="signal-badge "+(a.signal==="BUY"?"buy":a.signal==="SELL"?"sell":"wait");
  $("signalBadge").innerHTML=`<strong>${a.signal}</strong><small>${a.signal==="WAIT"?"No clear setup — stay patient":"Rule conditions met · confirm manually"}</small>`;
  $("confidence").textContent=a.signal==="WAIT"?"Not rated":`${a.score}% rule alignment`;
  $("trendBias").textContent=a.trend;
  $("reasons").innerHTML=a.reasons.map(v=>`<li>${escapeHtml(v)}</li>`).join("");
  const entry=x.close,atr=ind.atr[i];
  if(a.signal!=="WAIT"&&Number.isFinite(atr)&&atr>0){
    const dir=a.signal==="BUY"?1:-1, sl=entry-dir*1.5*atr,tp1=entry+dir*2*atr,tp2=entry+dir*3*atr;
    state.setup={entry,sl,tp1,tp2,rr:(2/1.5),dir};
    $("setupNotice").textContent=`Illustrative ${a.signal} setup based on the last closed candle (${new Date(x.time*1000).toLocaleString()}).`;
    $("entry").textContent=priceFmt(entry);$("sl").textContent=priceFmt(sl);$("tp1").textContent=priceFmt(tp1);$("tp2").textContent=priceFmt(tp2);$("rr").textContent="1 : 1.33";
    $("pnl").textContent=`Risk / reward per unit: ${priceFmt(Math.abs(entry-sl))} / ${priceFmt(Math.abs(tp1-entry))}`;
    $("calcEntry").value=entry;$("calcStop").value=sl;
  } else {
    state.setup=null;$("setupNotice").textContent="No trade setup: WAIT signal or ATR unavailable. No entry, stop, or targets are suggested.";
    ["entry","sl","tp1","tp2","rr","pnl"].forEach(id=>$(id).textContent="—");
  }
  recalc();
}
function recalc(){
  const balance=Number($("balance").value),risk=Number($("risk").value),desired=Number($("desired").value),entry=Number($("calcEntry").value),stop=Number($("calcStop").value);
  if(!(state.fx>0)){ $("calcWarning").textContent="PHP/USD exchange rate unavailable. Position size is withheld until a verified FX rate loads.";return; }
  if(!(balance>0&&risk>0&&entry>0&&stop>0&&entry!==stop)){["positionPhp","positionUsd","quantity","targetPrice","targetUsd"].forEach(id=>$(id).textContent="—");$("calcWarning").textContent="Enter positive account, risk, entry, and stop values. Entry and stop must differ.";return;}
  if(risk>balance){$("calcWarning").textContent="Risk amount cannot exceed account balance.";return;}
  const riskUsd=risk/state.fx,dist=Math.abs(entry-stop),qty=riskUsd/dist,notional=qty*entry,positionPhp=notional*state.fx;
  const targetMove=desired/state.fx/qty, target=entry+(entry>stop?targetMove:-targetMove);
  $("positionPhp").textContent=money(positionPhp);$("positionUsd").textContent="$"+fmt(notional,2);
  $("quantity").textContent=fmt(qty,8);$("targetPrice").textContent=priceFmt(target)+ (state.symbol==="EURUSD"?" USD":" USDT");$("targetUsd").textContent="Desired gross profit: $"+fmt(desired/state.fx,2);
  $("calcWarning").textContent=`Risk-based size before fees: ${money(risk)} (${ "$"+fmt(riskUsd,2) }). Position value is ${money(positionPhp)}. Spot orders may require the full position value; this does not model leverage.`;
}
function drawChart(){
  const canvas=$("chart"),ctx=canvas.getContext("2d"),rect=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
  canvas.width=Math.max(1,Math.floor(rect.width*dpr));canvas.height=Math.floor(340*dpr);ctx.scale(dpr,dpr);
  const w=rect.width,h=340,c=state.candles.slice(-90);ctx.clearRect(0,0,w,h);if(!c.length)return;
  const left=8,right=65,top=12,bottom=38,plotH=245,volH=40,plotW=w-left-right;
  const min=Math.min(...c.map(x=>x.low)),max=Math.max(...c.map(x=>x.high)),pad=(max-min)*.07||1,lo=min-pad,hi=max+pad;
  const y=v=>top+(hi-v)/(hi-lo)*plotH;
  ctx.font="10px system-ui";ctx.fillStyle="#7f91ad";ctx.strokeStyle="#233149";ctx.lineWidth=1;
  for(let j=0;j<=4;j++){const yy=top+j*plotH/4;ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(w-right+3,yy);ctx.stroke();ctx.fillText(priceFmt(hi-j*(hi-lo)/4),w-right+8,yy+3);}
  const step=plotW/c.length,cw=Math.max(2,step*.58),maxVol=Math.max(...c.map(x=>x.volume))||1;
  c.forEach((x,i)=>{const xx=left+i*step+step/2,up=x.close>=x.open,col=up?"#22c993":"#ff647c";ctx.strokeStyle=col;ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(xx,y(x.high));ctx.lineTo(xx,y(x.low));ctx.stroke();const yy=Math.min(y(x.open),y(x.close)),bh=Math.max(1,Math.abs(y(x.open)-y(x.close)));ctx.fillRect(xx-cw/2,yy,cw,bh);ctx.globalAlpha=.45;ctx.fillRect(xx-cw/2,top+plotH+10+volH*(1-x.volume/maxVol),cw,volH*x.volume/maxVol);ctx.globalAlpha=1;});
  ctx.fillStyle="#7f91ad";[0,.25,.5,.75,1].forEach(p=>{const idx=Math.min(c.length-1,Math.floor(p*(c.length-1)));ctx.fillText(new Date(c[idx].time*1000).toLocaleTimeString([],{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}),left+p*plotW-20,h-8);});
}
async function runBacktest(){
  $("backtestState").textContent="Downloading verified historical candles and simulating…";
  try{
    const limit=Number($("backtestLimit").value);
    const d=await api(`/api/klines?symbol=${state.symbol}&interval=${state.tf}&limit=${limit}`);
    const c=d.candles;if(c.length<100)throw new Error("At least 100 candles are required.");
    const ind=calcIndicators(c);let buys=0,sells=0,wins=0,losses=0,net=0,trades=0;
    const fee=.001,slip=.0005;
    for(let i=55;i<c.length-2;i++){
      const sig=evaluate(c,ind,i);if(sig.signal==="WAIT")continue;
      if(sig.signal==="BUY")buys++;else sells++;
      const entryBar=c[i+1],entry=entryBar.open*(sig.signal==="BUY"?1+slip:1-slip),atr=ind.atr[i],dir=sig.signal==="BUY"?1:-1;
      const sl=entry-dir*1.5*atr,tp=entry+dir*2*atr;
      let exit=null;
      for(let j=i+1;j<c.length;j++){
        const bar=c[j],hitSL=dir===1?bar.low<=sl:bar.high>=sl,hitTP=dir===1?bar.high>=tp:bar.low<=tp;
        if(hitSL){exit=sl*(dir===1?1-slip:1+slip);break;}
        if(hitTP){exit=tp*(dir===1?1-slip:1+slip);break;}
      }
      if(exit===null)continue;
      const gross=dir*(exit-entry),fees=(entry+exit)*fee,pl=gross-fees;net+=pl;trades++;
      if(pl>0)wins++;else losses++;
      i+=1; // one position at a time
    }
    $("btBuy").textContent=buys;$("btSell").textContent=sells;$("btWins").textContent=wins;$("btLosses").textContent=losses;
    $("btRate").textContent=trades?fmt(wins/trades*100,1)+"%":"N/A";
    $("btPnl").textContent=trades?`${net>=0?"+":""}${fmt(net,2)}`:"N/A";
    const first=c[0].time,last=c[c.length-1].time;
    $("backtestState").textContent=`${trades} closed trades from ${new Date(first*1000).toLocaleString()} to ${new Date(last*1000).toLocaleString()} · ${c.length} candles · ${d.provider}. Unclosed final trades excluded.`;
    $("backtestRange").textContent=`${c.length} candles · ${state.tf} · ${d.provider}`;
  }catch(e){$("backtestState").textContent="Backtest unavailable: "+e.message;["btBuy","btSell","btWins","btLosses","btRate","btPnl"].forEach(id=>$(id).textContent="—");}
}
function notifySignal(signal){
  const key=`${state.symbol}:${state.tf}:${signal}`;
  if(state.lastNotified===key)return;
  state.lastNotified=key;
  if("Notification" in window && Notification.permission==="granted") new Notification(`${state.symbol} ${signal} signal`,{body:`${state.tf} chart: new rule-based ${signal} setup. Check entry, stop loss and risk before deciding.`});
}
function bind(){
  const enable=$("enableAlerts");
  if(enable)enable.addEventListener("click",async()=>{
    if(!("Notification" in window)){enable.textContent="Browser alerts unavailable";return;}
    const permission=await Notification.requestPermission();
    enable.textContent=permission==="granted"?"Alerts enabled":"Alerts not enabled";
  });
  document.querySelectorAll(".ticker-card[data-symbol]").forEach(el=>el.addEventListener("click",()=>{
    state.symbol=el.dataset.symbol;document.querySelectorAll(".ticker-card[data-symbol]").forEach(x=>x.classList.toggle("selected",x===el));
    $("chartTitle").innerHTML=state.symbol==="EURUSD"?"EUR/USD <span>· Forex</span>":(state.symbol==="BTCUSDT"?"BTC":"ETH")+"/USDT <span>· Spot</span>";state.setup=null;state.currentSignal=null;loadMarket();
  }));
  $("timeframes").addEventListener("click",e=>{const b=e.target.closest("button[data-tf]");if(!b)return;state.tf=b.dataset.tf;document.querySelectorAll("#timeframes button").forEach(x=>x.classList.toggle("active",x===b));loadMarket();});
  $("refresh").addEventListener("click",()=>{loadAllTickers();loadMarket();loadFx();});
  $("runBacktest").addEventListener("click",runBacktest);
  ["balance","risk","desired","calcEntry","calcStop"].forEach(id=>$(id).addEventListener("input",recalc));
  window.addEventListener("resize",drawChart);
}
bind();
loadFx();loadAllTickers();loadMarket();
state.timer=setInterval(()=>{loadAllTickers();loadMarket();},15000);

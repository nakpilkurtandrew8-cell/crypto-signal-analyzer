const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3000);
const ROOT = path.join(__dirname, "public");
const SYMBOLS = { "BTCUSDT": "BTC-USDT", "ETHUSDT": "ETH-USDT" };
const INTERVALS = new Set(["1m", "5m", "15m", "1h", "4h", "1d"]);
const cache = new Map();

async function getJson(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "CryptoSignalAnalyzer/1.0" } });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}
async function withFallback(primary, secondary) {
  try { return await primary(); } catch (firstError) {
    try { const result = await secondary(); result.fallback = true; result.warning = `Primary provider unavailable: ${firstError.message}`; return result; }
    catch (secondError) { throw new Error(`All market-data providers failed. Binance: ${firstError.message}; OKX: ${secondError.message}`); }
  }
}
async function ticker(symbol) {
  const okxSymbol = SYMBOLS[symbol];
  return withFallback(async () => {
    const d = await getJson(`https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}`);
    return { symbol, price: Number(d.lastPrice), change24h: Number(d.priceChangePercent), high24h: Number(d.highPrice), low24h: Number(d.lowPrice), volume: Number(d.volume), provider: "Binance", timestamp: Date.now() };
  }, async () => {
    const d = await getJson(`https://www.okx.com/api/v5/market/ticker?instId=${okxSymbol}`);
    if (d.code !== "0" || !d.data?.[0]) throw new Error(d.msg || "No OKX ticker data");
    const x = d.data[0], open = Number(x.open24h), last = Number(x.last);
    return { symbol, price: last, change24h: open ? (last-open)/open*100 : null, high24h: Number(x.high24h), low24h: Number(x.low24h), volume: Number(x.vol24h), provider: "OKX", timestamp: Number(x.ts) };
  });
}
async function candles(symbol, interval, limit) {
  const okxSymbol = SYMBOLS[symbol];
  return withFallback(async () => {
    const d = await getJson(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
    if (!Array.isArray(d) || !d.length) throw new Error("No Binance candles returned");
    return { symbol, interval, provider: "Binance", candles: d.map(x => ({ time: Math.floor(x[0]/1000), open:+x[1], high:+x[2], low:+x[3], close:+x[4], volume:+x[5], closed: Date.now() >= x[6] })) };
  }, async () => {
    const bar = interval === "1d" ? "1D" : interval;
    const d = await getJson(`https://www.okx.com/api/v5/market/candles?instId=${okxSymbol}&bar=${bar}&limit=${limit}`);
    if (d.code !== "0" || !d.data?.length) throw new Error(d.msg || "No OKX candles returned");
    return { symbol, interval, provider: "OKX", candles: d.data.slice().reverse().map(x => ({ time: Math.floor(Number(x[0])/1000), open:+x[1], high:+x[2], low:+x[3], close:+x[4], volume:+x[5], closed:x[8] === "1" })) };
  });
}
function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store", "Access-Control-Allow-Origin":"*", "X-Content-Type-Options":"nosniff" });
  res.end(body);
}
const server = http.createServer(async (req,res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Methods":"GET,OPTIONS", "Access-Control-Allow-Headers":"Content-Type" }); return res.end(); }
  if (url.pathname === "/api/health") return send(res,200,{ ok:true, service:"Crypto Signal Analyzer", providers:["Binance","OKX"], time:new Date().toISOString() });
  if (url.pathname === "/api/ticker") {
    const symbol = url.searchParams.get("symbol") || "BTCUSDT";
    if (!SYMBOLS[symbol]) return send(res,400,{ error:"Unsupported symbol" });
    try { return send(res,200,await ticker(symbol)); } catch(e) { return send(res,503,{ error:e.message }); }
  }
  if (url.pathname === "/api/klines") {
    const symbol = url.searchParams.get("symbol") || "BTCUSDT";
    const interval = url.searchParams.get("interval") || "15m";
    const limit = Math.min(1000,Math.max(100,Number(url.searchParams.get("limit") || 500)));
    if (!SYMBOLS[symbol] || !INTERVALS.has(interval)) return send(res,400,{ error:"Unsupported symbol or timeframe" });
    const key = `${symbol}:${interval}:${limit}`;
    const cached = cache.get(key);
    if (cached && Date.now()-cached.at < 2500) return send(res,200,cached.value);
    try { const value = await candles(symbol,interval,limit); cache.set(key,{at:Date.now(),value}); return send(res,200,value); }
    catch(e) { return send(res,503,{ error:e.message }); }
  }
  let file = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  const full = path.resolve(ROOT,file);
  if (!full.startsWith(ROOT + path.sep) && full !== ROOT) return send(res,403,{error:"Forbidden"});
  fs.readFile(full,(err,data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    const ext = path.extname(full);
    const types = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".ico":"image/x-icon"};
    res.writeHead(200,{"Content-Type":types[ext] || "application/octet-stream","X-Content-Type-Options":"nosniff"});
    res.end(data);
  });
});
server.listen(PORT,()=>console.log(`Crypto Signal Analyzer running at http://localhost:${PORT}`));

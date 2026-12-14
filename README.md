# Crypto Signal Analyzer

Educational BTC/USDT and ETH/USDT dashboard. Node.js 18+; no API keys and no trading permissions.

## Run on Windows / laptop

1. Install Node.js 18 or newer from https://nodejs.org/.
2. Extract `crypto-signal-analyzer.zip`.
3. Open the extracted folder. In File Explorer, click the address bar, type `cmd`, and press Enter.
4. Run:
   ```bash
   npm start
   ```
5. Open Chrome at http://localhost:3000

Keep the terminal open while using the site. Press Ctrl+C to stop.

## Data sources and behavior

- Binance Spot REST: `/api/v3/ticker/24hr` and `/api/v3/klines`.
- OKX public REST fallback: `/api/v5/market/ticker` and `/api/v5/market/candles`.
- USD/PHP reference rate: open.er-api.com. If unavailable, PHP sizing is withheld.
- Market ticker and candles refresh every 15 seconds; this is near-real-time polling, not a tick-by-tick websocket feed.
- Server health: `http://localhost:3000/api/health`.
- No exchange API keys, order placement, private account access, or automated execution.

## Signal rules

The signal uses only the last fully closed candle. BUY/SELL require a minimum confluence of EMA alignment, RSI, MACD, candle direction, and volume; otherwise it displays WAIT. It is a simple educational rule set, not a validated trading system. The "confidence" number is rule alignment, not a probability of profit.

Trade setup uses the last closed candle close as indicative entry, ATR(14) x 1.5 for stop distance, and ATR x 2 / 3 for targets. These are illustrative only.

## Position sizing

PHP account balance and risk are converted using the live USD/PHP reference rate. Quantity = risk in USDT / absolute entry-stop distance. Position value is quantity x entry. This assumes spot-like sizing and does not include exchange minimums, fees, spread, or slippage. A full spot position may require the displayed position value, not only the risk amount.

## Backtest

- Uses the selected symbol/timeframe and real candles downloaded from the selected provider.
- Up to 1,000 recent candles. It does not claim to represent all market regimes.
- Signal on closed candle; entry at next candle open.
- One position at a time; stop 1.5 ATR, target 2 ATR; exits at stop/target; same-candle stop/target collision assumes stop first.
- Assumed fee: 0.10% per side. Assumed adverse slippage: 0.05% per side.
- Open trades at the end are excluded. P/L is in USDT per 1 unit of base asset, not the user's actual account return.
- This simplified simulation omits spread, liquidity/market impact, funding, taxes, latency, partial fills, exchange minimums, and parameter optimization. Historical results do not guarantee future results.

## Publish online (HTTPS)

This project includes a same-origin Node server and can be deployed to a Node hosting service such as Render, Railway, or a VPS.

Example using Render:
1. Create a GitHub repository and upload the extracted project files.
2. In Render, choose **New → Web Service** and connect that repository.
3. Set **Build Command** to `npm install` (no dependencies are required; it may also be left blank if the host permits).
4. Set **Start Command** to `npm start`.
5. Choose a Node runtime / Node 18+ environment and deploy.
6. Open the HTTPS URL supplied by the host. Confirm `/api/health` returns `ok: true` and the dashboard shows Connected.
7. If you use a different host, make sure it supports Node 18+ and sets the `PORT` environment variable.

Do not deploy on a static-only host unless you separately host the Node API proxy. Keep API keys out of frontend code; this project does not need any.

## Test checklist

- Open `/api/health`; expect `ok: true`.
- Open `/api/ticker?symbol=BTCUSDT` and `/api/ticker?symbol=ETHUSDT`; expect numeric prices and a provider name.
- Open `/api/klines?symbol=BTCUSDT&interval=15m&limit=100`; expect an array of OHLCV candles.
- Repeat for ETH and each supported interval: `1m`, `5m`, `15m`, `1h`, `4h`, `1d`.
- In the dashboard, switch BTC/ETH and timeframes; confirm chart and indicator values update.
- If both providers fail or data is insufficient, confirm the signal changes to WAIT / unavailable rather than showing an invented signal.
- Change account balance/risk/entry/stop and confirm position quantity changes.
- Run backtest and check that sample size and provider are shown. If the endpoint fails, it must show an error rather than a fabricated win rate.

## Verification note

The source has been reviewed for the described client/server flows, but live exchange API calls and browser rendering could not be executed in this file-generation environment. Verify using the checklist above on your own laptop before relying on any result. Do not treat the project as independently production-certified.


## Smart analyzer update (EUR/USD + 15-second alerts)

This version adds EUR/USD through Twelve Data. Configure the secret on the hosting provider; never place it in source code or GitHub.

Render environment variable:
- `TWELVE_DATA_API_KEY` = your private Twelve Data token

The browser checks the selected market every 15 seconds. The free market-data plan has request/credit limits; if the provider throttles requests, reduce polling or upgrade the data plan. Browser notifications require clicking **Enable alerts** and allowing notifications.

Signals are rule-based and use the last fully closed candle. The displayed alignment score is not a probability or guaranteed accuracy. No automatic orders are placed. Verify provider licensing and plan terms before exposing market data publicly.

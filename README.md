# Catallizo Predictions

Daily BUY / SELL / HOLD signals for stocks, ETFs, indices and crypto, from a model that predicts whether the price will be higher in 5 trading days. Every number shown is out-of-sample, and the strategy is backtested against buy-and-hold.

![CI](https://github.com/chapi1420/Catallizo_predictions/actions/workflows/ci.yml/badge.svg)
![Python](https://img.shields.io/badge/python-3.10%2B-blue)
![License](https://img.shields.io/badge/license-MIT-green)

![Catallizo terminal](docs/terminal.png)

> Not financial advice.

## Data

| Asset | Source | Freshness |
|---|---|---|
| Crypto (`BTC-USDT`, `ETH-USDC`, …) | [OKX public market API](https://www.okx.com/docs-v5/en/#public-data-rest-api) | Real time. Price updates every 3 s. |
| Stocks, ETFs, indices (`AAPL`, `QQQ`, `^GSPC`, …) | Yahoo Finance via `yfinance` | Delayed. Price updates every 30 s. |

- **Daily candles** are cached for 15 minutes. The ↻ button forces a fresh download.
- **The live candle:** while today's candle is still forming (market open, or the current UTC day for crypto), it's drawn hollow and tagged **LIVE**. It's never used by the model: signals, metrics and backtests use completed days only. "As of" in the signal panel is the last completed close.
- **Ticker names:** crypto quoted in `-USD` maps to its USDT pair on OKX (`BTC-USD` → `BTC-USDT`).

## Interface

| Area | Contents |
|---|---|
| Ticker bar | Last price, 1D change, signal, P(up), 52-week range, 20D average volume, RSI 14, MACD histogram, distance from SMA200, annualised volatility |
| Chart | Candles or line, zoom and pan, crosshair with price and date tags, in-chart OHLC and indicator legend, BUY ▲ / SELL ▼ switches, daily signal strip |
| Indicators | Overlays: MA 20, MA 50, MA 200, EMA 21, Bollinger Bands (20, 2). Panes: Volume, RSI 14, MACD (12, 26, 9). Chosen from the Indicators menu and remembered in the browser |
| Signal | Today's signal and P(up) against the 45% / 55% thresholds |
| Drivers | Top five features by contribution to today's log-odds |
| Out-of-sample | Hit rate, always-up rate, edge, ROC-AUC, BUY and SELL precision |
| Parameters | Model, features, training days, validation scheme, target, thresholds, cost |
| Backtest | Equity curves and total return, CAGR, Sharpe, max drawdown, trades, exposure |
| Signal log | Every BUY / SELL switch with its price, duration and the stock's move until the next switch |

### Chart controls

| Action | Mouse / touch | Keyboard |
|---|---|---|
| Zoom | Scroll wheel or trackpad pinch, centred on the cursor. − / + buttons | `+` `-` |
| Pan | Drag, or scroll sideways on a trackpad | `←` `→` |
| Reset view | Double-click, or the ⤢ button | `0` |
| Search ticker | | `/` |

Indicators are computed in the browser (`web/indicators.js`), and a test checks they match the Python implementation the model uses.

Search any ticker: `GOOGL`, `QQQ`, `^GSPC`, `SOL-USDT`.

<p align="center"><img src="docs/terminal-mobile.png" width="300" alt="Terminal on a phone" /></p>

## The honest result

Each prediction below was made **out-of-sample**: by a model trained only on days before the one it predicted (walk-forward testing, about 8 years per stock).

| Stock | Model hit rate | Always guess "up" | ROC-AUC | Strategy return | Buy & hold return |
|---|---|---|---|---|---|
| AAPL | 53.4% | 57.8% | 0.46 | +211% | +555% |
| MSFT | 57.2% | 57.5% | 0.50 | **+406%** | +345% |
| NVDA | 54.1% | 57.3% | 0.46 | +1,138% | +2,091% |
| AMZN | 52.6% | 53.5% | 0.50 | +115% | +162% |
| TSLA | 48.0% | 52.9% | 0.48 | +197% | +1,949% |
| SPY | 57.4% | 60.4% | 0.45 | +127% | +186% |

*Backtests from 1 October 2018 to 1 December 2026, with a 0.1% cost per trade.*

**The model doesn't beat simply guessing "up"**, and its ROC-AUC is about 0.5, the score of a coin flip. Following its signals beat buy-and-hold on one stock out of six. On SPY and AMZN it reduced the worst drop (−28% vs −34%, −51% vs −56%), but it missed too much of the long-term rise.

That's the expected result, not a bug. Price history is public, and millions of traders already use it. If simple indicators reliably predicted next week's price, that edge would be traded away. Most "AI trading bots" that claim 90% accuracy are measuring themselves wrongly, usually by testing on data the model has already seen. This project is built to avoid exactly that, and to show the real number either way.

## How it works

```
Yahoo Finance ──► daily prices ──► 11 features ──► logistic regression ──► P(price higher in 5 days)
                                                         │
                                       walk-forward test ┴─► hit rate, ROC-AUC, backtest
```

1. **Data:** up to 10 years of daily open, high, low, close and volume: split- and dividend-adjusted from Yahoo Finance, or from OKX for crypto. Only completed days are used.
2. **Features**, each using only information available at that day's close: returns over 1 day, 1 week, 1 month and 3 months, RSI, MACD histogram, position in the Bollinger Bands, distance from the 50- and 200-day averages, volatility and unusual volume.
3. **Target:** is the close 5 trading days later higher than today's close?
4. **Model:** a strongly regularised logistic regression. It's simple, fast enough to retrain on every request, and fully explainable: each feature's push on today's prediction is exactly its coefficient times its standardised value.
5. **Signal:** **BUY** at a probability of 55% or more, **SELL** at 45% or less, **HOLD** in between.
6. **Walk-forward evaluation:** the history is split into 9 blocks. Each block is predicted by a model trained only on the blocks before it. A 5-day gap is dropped before each block, because those days' targets overlap with the block being predicted.
7. **Backtest:** BUY means hold the stock, SELL means hold cash, HOLD keeps the current position. A signal at today's close only earns from tomorrow onwards, and every switch costs 0.1%.

The tests check the parts that are easiest to get subtly wrong: features don't change when future prices change, every model is trained only on earlier dates, a BUY can't earn the same day's jump, and the explanation adds up exactly to the prediction.

## Run it

```bash
git clone https://github.com/chapi1420/Catallizo_predictions.git
cd Catallizo_predictions
pip install -e ".[dev]"

make run        # terminal at http://127.0.0.1:8000
make report     # the same analysis in the terminal
make test       # 54 tests, no internet needed
```

### API

| Endpoint | Returns |
|---|---|
| `GET /api/watchlist` | The default tickers |
| `GET /api/analysis/{ticker}` | Signal, reasons, indicators, price history with daily signals, backtest and evaluation. Add `?refresh=true` to skip the cache. |
| `GET /api/quote/{ticker}` | Latest price, its time, and the source (real time or delayed) |
| `GET /docs` | Interactive API documentation |

## Project structure

```
├── src/catallizo/
│   ├── config.py        # horizon, thresholds, trading cost, watchlist
│   ├── data.py          # OKX (crypto) and Yahoo Finance (stocks): candles, live quotes, cache
│   ├── indicators.py    # RSI, MACD, Bollinger Bands, moving averages, volatility
│   ├── features.py      # features and target
│   ├── model.py         # model, walk-forward evaluation, explanations
│   ├── signals.py       # probability -> BUY / SELL / HOLD
│   ├── backtest.py      # strategy vs. buy-and-hold
│   ├── analysis.py      # everything the terminal needs, for one ticker
│   ├── api.py           # FastAPI: JSON API and the terminal
│   └── __main__.py      # python -m catallizo AAPL MSFT
├── web/                 # trading terminal, no framework
│   ├── chart.js         # chart engine: panes, overlays, zoom and pan, crosshair (SVG)
│   ├── indicators.js    # MA, EMA, Bollinger Bands, RSI, MACD in the browser
│   └── app.js           # data loading, live quotes, panels
├── tests/               # 54 tests on generated prices and mocked API responses
└── docs/                # screenshots
```

## Ideas to take it further

- Add information that isn't in the price: earnings dates, news sentiment, macro data
- Predict the size of the move, or risk, instead of only its direction
- Test other horizons (1 day, 1 month) and see whether any edge appears
- Train one model across many stocks instead of one per stock

## Tech

Python · pandas · scikit-learn · OKX API · yfinance · FastAPI · vanilla JavaScript with SVG candlestick charts · pytest · Ruff · GitHub Actions

## Author

Nahom Temesgen Nadew · [GitHub](https://github.com/chapi1420) · [LinkedIn](https://www.linkedin.com/in/nahom-temesgen-nadew-8b504534b)

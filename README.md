# Catallizo · Signals, tested honestly

A stock signal app: it downloads daily prices, predicts **BUY**, **SELL** or **HOLD** for the next 5 trading days, explains why, and then does what most trading-bot projects skip: it **tests itself honestly** and shows you the result.

![CI](https://github.com/chapi1420/Catallizo_predictions/actions/workflows/ci.yml/badge.svg)
![Python](https://img.shields.io/badge/python-3.10%2B-blue)
![License](https://img.shields.io/badge/license-MIT-green)

![Catallizo dashboard](docs/dashboard-light.png)

> **Not financial advice.** This is an educational project about building and evaluating a prediction system correctly.

## What you see

| Section | What it shows |
|---|---|
| **Signal** | BUY, SELL or HOLD, the probability that the price is higher in 5 trading days, and where that falls on the SELL / HOLD / BUY meter |
| **Why the model thinks so** | The five indicators that pushed today's prediction up or down the most, and by how much |
| **Price and past signals** | The price, the model's signal for every day (the coloured strip), and the points where it switched to BUY or SELL |
| **If you had followed the signals** | A backtest of the strategy against simply buying and holding, including trading costs |
| **Indicators today** | RSI, MACD, the trend vs. the 200-day average and volatility, in plain words |
| **Is the model any good?** | The model's hit rate next to "always guess up" and a coin flip, and a plain-English verdict |

Works for any ticker Yahoo Finance knows: stocks (`GOOGL`), ETFs (`QQQ`), indices (`^GSPC`) and crypto (`BTC-USD`). Light and dark themes follow your system.

<p align="center"><img src="docs/dashboard-mobile.png" width="320" alt="Dashboard on a phone" /></p>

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

1. **Data:** 10 years of daily open, high, low, close and volume (split- and dividend-adjusted), cached on disk for 6 hours.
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

make run        # dashboard at http://127.0.0.1:8000
make report     # the same analysis in the terminal
make test       # 39 tests, no internet needed
```

### API

| Endpoint | Returns |
|---|---|
| `GET /api/watchlist` | The default tickers |
| `GET /api/analysis/{ticker}` | Signal, reasons, indicators, price history with daily signals, backtest and evaluation |
| `GET /docs` | Interactive API documentation |

## Project structure

```
├── src/catallizo/
│   ├── config.py        # horizon, thresholds, trading cost, watchlist
│   ├── data.py          # download from Yahoo Finance, clean, cache
│   ├── indicators.py    # RSI, MACD, Bollinger Bands, moving averages, volatility
│   ├── features.py      # features and target
│   ├── model.py         # model, walk-forward evaluation, explanations
│   ├── signals.py       # probability -> BUY / SELL / HOLD
│   ├── backtest.py      # strategy vs. buy-and-hold
│   ├── analysis.py      # everything the dashboard needs, for one ticker
│   ├── api.py           # FastAPI: JSON API and the dashboard
│   └── __main__.py      # python -m catallizo AAPL MSFT
├── web/                 # dashboard: HTML, CSS and JavaScript, charts drawn in SVG (no framework)
├── tests/               # 39 tests on generated prices
└── docs/                # screenshots
```

## Ideas to take it further

- Add information that isn't in the price: earnings dates, news sentiment, macro data
- Predict the size of the move, or risk, instead of only its direction
- Test other horizons (1 day, 1 month) and see whether any edge appears
- Train one model across many stocks instead of one per stock

## Tech

Python · pandas · scikit-learn · yfinance · FastAPI · vanilla JavaScript with SVG charts · pytest · Ruff · GitHub Actions

## Author

Nahom Temesgen Nadew · [GitHub](https://github.com/chapi1420) · [LinkedIn](https://www.linkedin.com/in/nahom-temesgen-nadew-8b504534b)

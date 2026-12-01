# Catallizo Predictions: Crypto Price Data and EDA

The start of a project to forecast cryptocurrency prices, beginning with **Cardano (ADA)**.

> **Status:** early stage. Data collection and exploratory analysis are built. Models come next.

## What's here

| File | What it does |
|---|---|
| [ADA/scripts/data_pull.py](ADA/scripts/data_pull.py) | `BinanceDataFetcher` downloads historical candlestick data (open, high, low, close, volume) for ADA/USDT from the Binance API into a DataFrame |
| [ADA/scripts/eda.py](ADA/scripts/eda.py) | `CryptoEDA` gives summary statistics and plots the closing price, moving averages, RSI and MACD |

## Run it

```bash
pip install python-binance pandas matplotlib seaborn
python ADA/scripts/data_pull.py
```

## Tech

Python · Binance API · pandas · Matplotlib · seaborn

## Author

Nahom Temesgen Nadew · [GitHub](https://github.com/chapi1420) · [LinkedIn](https://www.linkedin.com/in/nahom-temesgen-nadew-8b504534b)

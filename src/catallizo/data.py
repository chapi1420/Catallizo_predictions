"""Daily price history from Yahoo Finance, cached on disk for a few hours."""

import re
import time
from pathlib import Path

import pandas as pd

from catallizo.config import CACHE_DIR, YEARS_OF_HISTORY

# Stocks (AAPL, BRK-B), indices (^GSPC), crypto (BTC-USD), currencies (EURUSD=X)
TICKER_PATTERN = re.compile(r"^\^?[A-Z0-9][A-Z0-9.\-=]{0,14}$")
PRICE_COLUMNS = ["open", "high", "low", "close", "volume"]


class TickerNotFoundError(ValueError):
    pass


def normalize_ticker(ticker: str) -> str:
    ticker = ticker.strip().upper()
    if not TICKER_PATTERN.match(ticker):
        raise TickerNotFoundError(f"'{ticker}' is not a valid ticker symbol")
    return ticker


def download_history(ticker: str, years: int) -> pd.DataFrame:
    """Download split- and dividend-adjusted daily prices with yfinance."""
    import yfinance as yf

    history = yf.Ticker(ticker).history(period=f"{years}y", interval="1d", auto_adjust=True)
    return history


def clean(history: pd.DataFrame) -> pd.DataFrame:
    df = history.rename(columns=str.lower)[PRICE_COLUMNS].copy()
    index = pd.to_datetime(df.index)
    if index.tz is not None:
        index = index.tz_localize(None)
    df.index = index.normalize()
    df.index.name = "date"
    df = df[~df.index.duplicated(keep="last")].sort_index()
    return df.dropna(subset=["close"])


def fetch_prices(
    ticker: str,
    years: int = YEARS_OF_HISTORY,
    cache_dir: Path = CACHE_DIR,
    max_age_hours: float = 6,
) -> pd.DataFrame:
    """Daily open, high, low, close and volume, oldest first."""
    ticker = normalize_ticker(ticker)
    cache_file = cache_dir / f"{ticker}.csv"

    if cache_file.exists() and time.time() - cache_file.stat().st_mtime < max_age_hours * 3600:
        return pd.read_csv(cache_file, index_col="date", parse_dates=["date"])

    history = download_history(ticker, years)
    if history is None or history.empty:
        raise TickerNotFoundError(f"No price data found for '{ticker}'")

    prices = clean(history)
    cache_dir.mkdir(parents=True, exist_ok=True)
    prices.to_csv(cache_file)
    return prices

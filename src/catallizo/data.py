"""Daily prices and live quotes.

Crypto pairs (BTC-USDT, ETH-USDC, ...) come from OKX's public market API: real time, no key.
Everything else comes from Yahoo Finance through yfinance: free, but delayed.

Every daily bar carries a `complete` flag. Today's bar is incomplete while the market is still
open (or, for crypto, until the UTC day ends). The model only ever uses complete bars.
"""

import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

import pandas as pd

from catallizo.config import CACHE_DIR, CACHE_MINUTES, YEARS_OF_HISTORY

# Stocks (AAPL, BRK-B), indices (^GSPC), crypto (BTC-USDT), currencies (EURUSD=X)
TICKER_PATTERN = re.compile(r"^\^?[A-Z0-9][A-Z0-9.\-=]{0,14}$")
CRYPTO_PATTERN = re.compile(r"^([A-Z0-9]{2,10})-(USDT|USDC|USD)$")
PRICE_COLUMNS = ["open", "high", "low", "close", "volume"]

OKX_API = "https://www.okx.com/api/v5/market"
OKX = "OKX"
YAHOO = "Yahoo Finance"


class TickerNotFoundError(ValueError):
    pass


def normalize_ticker(ticker: str) -> str:
    """Upper-case and validate. Crypto quoted in USD maps to its USDT pair on OKX (BTC-USD -> BTC-USDT)."""
    ticker = ticker.strip().upper()
    if not TICKER_PATTERN.match(ticker):
        raise TickerNotFoundError(f"'{ticker}' is not a valid ticker symbol")
    crypto = CRYPTO_PATTERN.match(ticker)
    if crypto and crypto.group(2) == "USD":
        ticker = f"{crypto.group(1)}-USDT"
    return ticker


def source_of(ticker: str) -> str:
    return OKX if CRYPTO_PATTERN.match(ticker) else YAHOO


# ---------- OKX ----------
def okx_get(endpoint: str, **params) -> list:
    url = f"{OKX_API}/{endpoint}?{urllib.parse.urlencode(params)}"
    request = urllib.request.Request(url, headers={"User-Agent": "catallizo"})
    with urllib.request.urlopen(request, timeout=15) as response:
        body = json.load(response)
    if body.get("code") != "0":
        raise TickerNotFoundError(f"OKX: {body.get('msg') or 'unknown instrument'}")
    return body["data"]


def download_okx(inst_id: str, years: int) -> pd.DataFrame:
    """Daily UTC candles, newest first from OKX, paged backwards 100 at a time."""
    rows: list = []
    oldest_wanted = (time.time() - years * 365.25 * 86400) * 1000
    after = ""
    while True:
        params = {"instId": inst_id, "bar": "1Dutc", "limit": 100}
        if after:
            params["after"] = after
        page = okx_get("history-candles", **params)
        if not page:
            break
        rows.extend(page)
        after = page[-1][0]
        if int(after) <= oldest_wanted or len(page) < 100:
            break
        time.sleep(0.12)  # stay well under OKX's rate limit
    if not rows:
        return pd.DataFrame()
    df = pd.DataFrame(
        [r[:6] + [r[8]] for r in rows], columns=["ts", "open", "high", "low", "close", "volume", "confirm"]
    )
    df.index = pd.to_datetime(df["ts"].astype("int64"), unit="ms").dt.normalize()
    df.index.name = "date"
    out = df[PRICE_COLUMNS].astype(float)
    out["complete"] = df["confirm"].eq("1").to_numpy()
    return out.sort_index()


def okx_quote(inst_id: str) -> dict:
    t = okx_get("ticker", instId=inst_id)[0]
    return {
        "price": float(t["last"]),
        "time": pd.Timestamp(int(t["ts"]), unit="ms", tz="UTC").isoformat(),
        "high_24h": float(t["high24h"]),
        "low_24h": float(t["low24h"]),
    }


# ---------- Yahoo Finance ----------
def mark_complete(index: pd.DatetimeIndex, session_start: pd.Timestamp | None, session_end: pd.Timestamp | None,
                  now: pd.Timestamp) -> list[bool]:
    """A bar is incomplete if it belongs to the current trading session and that session hasn't closed."""
    complete = [True] * len(index)
    if len(index) and session_start is not None and session_end is not None:
        if index[-1].date() == session_start.date() and now < session_end:
            complete[-1] = False
    return complete


def download_yahoo(ticker: str, years: int) -> pd.DataFrame:
    import yfinance as yf

    yt = yf.Ticker(ticker)
    history = yt.history(period=f"{years}y", interval="1d", auto_adjust=True)
    if history is None or history.empty:
        return pd.DataFrame()
    df = history.rename(columns=str.lower)[PRICE_COLUMNS].copy()
    index = pd.to_datetime(df.index)
    session = (yt.history_metadata or {}).get("currentTradingPeriod", {}).get("regular", {})
    now = pd.Timestamp.now(tz=index.tz) if index.tz is not None else pd.Timestamp.now()
    complete = mark_complete(index, session.get("start"), session.get("end"), now)
    if index.tz is not None:
        index = index.tz_localize(None)
    df.index = index.normalize()
    df.index.name = "date"
    df["complete"] = complete
    return df


def yahoo_quote(ticker: str) -> dict:
    import yfinance as yf

    yt = yf.Ticker(ticker)
    info = yt.fast_info
    market_time = (yt.history_metadata or {}).get("regularMarketTime")
    return {
        "price": float(info.last_price),
        "time": pd.Timestamp(market_time).isoformat() if market_time is not None else None,
        "high_24h": float(info.day_high) if info.day_high else None,
        "low_24h": float(info.day_low) if info.day_low else None,
    }


# ---------- public functions ----------
def download_history(ticker: str, years: int) -> pd.DataFrame:
    if source_of(ticker) == OKX:
        return download_okx(ticker, years)
    return download_yahoo(ticker, years)


def clean(prices: pd.DataFrame) -> pd.DataFrame:
    df = prices[~prices.index.duplicated(keep="last")].sort_index()
    df = df.dropna(subset=["close"])
    df["complete"] = df["complete"].astype(bool)
    return df[PRICE_COLUMNS + ["complete"]]


def fetch_prices(
    ticker: str,
    years: int = YEARS_OF_HISTORY,
    cache_dir: Path = CACHE_DIR,
    max_age_minutes: float = CACHE_MINUTES,
    refresh: bool = False,
) -> pd.DataFrame:
    """Daily open, high, low, close, volume and `complete`, oldest first. Cached on disk for a few minutes."""
    ticker = normalize_ticker(ticker)
    cache_file = cache_dir / f"{ticker}.csv"

    fresh = cache_file.exists() and time.time() - cache_file.stat().st_mtime < max_age_minutes * 60
    if fresh and not refresh:
        return pd.read_csv(cache_file, index_col="date", parse_dates=["date"])

    history = download_history(ticker, years)
    if history is None or history.empty:
        raise TickerNotFoundError(f"No price data found for '{ticker}'")

    prices = clean(history)
    cache_dir.mkdir(parents=True, exist_ok=True)
    prices.to_csv(cache_file)
    return prices


_quote_cache: dict[str, tuple[float, dict]] = {}
QUOTE_TTL_SECONDS = {OKX: 2, YAHOO: 20}


def get_quote(ticker: str) -> dict:
    """Latest price. OKX is real time; Yahoo Finance is delayed."""
    ticker = normalize_ticker(ticker)
    source = source_of(ticker)
    cached = _quote_cache.get(ticker)
    if cached and time.time() - cached[0] < QUOTE_TTL_SECONDS[source]:
        return cached[1]
    raw = okx_quote(ticker) if source == OKX else yahoo_quote(ticker)
    quote = {"ticker": ticker, "source": source, "delayed": source != OKX, **raw}
    _quote_cache[ticker] = (time.time(), quote)
    return quote

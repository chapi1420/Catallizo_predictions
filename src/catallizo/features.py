"""Model inputs (features) and the thing to predict (target)."""

import pandas as pd

from catallizo import indicators
from catallizo.config import HORIZON

FEATURES = {
    "return_1d": "Return 1D",
    "return_5d": "Return 5D",
    "return_20d": "Return 20D",
    "return_60d": "Return 60D",
    "rsi": "RSI 14",
    "macd_histogram": "MACD hist",
    "bollinger_b": "Bollinger %B",
    "vs_sma50": "vs SMA50",
    "vs_sma200": "vs SMA200",
    "volatility_20d": "Volatility 20D",
    "volume_z": "Volume z",
}


def build_features(prices: pd.DataFrame) -> pd.DataFrame:
    """One row per day. Every value uses only information available at that day's close."""
    close = prices["close"]
    out = pd.DataFrame(index=prices.index)
    for days in (1, 5, 20, 60):
        out[f"return_{days}d"] = close.pct_change(days)
    out["rsi"] = indicators.rsi(close)
    # Divide by price so the feature means the same for a $10 and a $1,000 stock
    out["macd_histogram"] = indicators.macd(close)["histogram"] / close
    out["bollinger_b"] = indicators.bollinger_percent_b(close)
    out["vs_sma50"] = indicators.distance_from_average(close, 50)
    out["vs_sma200"] = indicators.distance_from_average(close, 200)
    out["volatility_20d"] = indicators.volatility(close)
    out["volume_z"] = indicators.volume_zscore(prices["volume"])
    return out[list(FEATURES)]


def build_target(prices: pd.DataFrame, horizon: int = HORIZON) -> pd.Series:
    """1 if the close `horizon` trading days later is higher than today's close, else 0.

    The last `horizon` days have no answer yet, so they are NaN.
    """
    future_close = prices["close"].shift(-horizon)
    target = (future_close > prices["close"]).astype(float)
    return target.where(future_close.notna())

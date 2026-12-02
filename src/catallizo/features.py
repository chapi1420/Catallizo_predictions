"""Model inputs (features) and the thing to predict (target)."""

import pandas as pd

from catallizo import indicators
from catallizo.config import HORIZON

FEATURES = {
    "return_1d": "1-day return",
    "return_5d": "1-week return",
    "return_20d": "1-month return",
    "return_60d": "3-month return",
    "rsi": "RSI (14)",
    "macd_histogram": "MACD histogram",
    "bollinger_b": "Position in Bollinger Bands",
    "vs_sma50": "Distance from 50-day average",
    "vs_sma200": "Distance from 200-day average",
    "volatility_20d": "1-month volatility",
    "volume_z": "Unusual volume",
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

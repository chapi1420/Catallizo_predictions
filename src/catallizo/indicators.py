"""Technical indicators. Each one only uses prices up to and including the current day."""

import pandas as pd


def rsi(close: pd.Series, period: int = 14) -> pd.Series:
    """Relative Strength Index (0-100). Above 70 is usually read as overbought, below 30 as oversold."""
    delta = close.diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / period, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / period, adjust=False).mean()
    relative_strength = gain / loss
    return 100 - 100 / (1 + relative_strength)


def macd(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> pd.DataFrame:
    """MACD line, signal line and histogram (MACD minus signal)."""
    line = close.ewm(span=fast, adjust=False).mean() - close.ewm(span=slow, adjust=False).mean()
    signal_line = line.ewm(span=signal, adjust=False).mean()
    return pd.DataFrame({"macd": line, "signal": signal_line, "histogram": line - signal_line})


def bollinger_percent_b(close: pd.Series, window: int = 20, width: float = 2.0) -> pd.Series:
    """Where the price sits inside the Bollinger Bands: 0 = lower band, 1 = upper band."""
    mean = close.rolling(window).mean()
    std = close.rolling(window).std()
    lower, upper = mean - width * std, mean + width * std
    return (close - lower) / (upper - lower)


def distance_from_average(close: pd.Series, window: int) -> pd.Series:
    """How far the price is above (+) or below (-) its moving average, as a fraction."""
    return close / close.rolling(window).mean() - 1


def volatility(close: pd.Series, window: int = 20) -> pd.Series:
    """Standard deviation of daily returns over the window."""
    return close.pct_change().rolling(window).std()


def volume_zscore(volume: pd.Series, window: int = 20) -> pd.Series:
    """How unusual today's volume is compared with the last `window` days."""
    mean = volume.rolling(window).mean()
    std = volume.rolling(window).std()
    return (volume - mean) / std

"""Settings shared by the whole project."""

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
CACHE_DIR = PROJECT_ROOT / "data" / "cache"

YEARS_OF_HISTORY = 10

# Downloaded daily bars are reused for this long before downloading again
CACHE_MINUTES = 15

# The model predicts whether the price will be higher HORIZON trading days from now
HORIZON = 5

# Probability that the price goes up -> signal
BUY_THRESHOLD = 0.55
SELL_THRESHOLD = 0.45

# Walk-forward evaluation: train on the past, predict the next block, move forward
N_SPLITS = 8

# Cost of every buy or sell in the backtest (0.1% = commission plus slippage)
TRADING_COST = 0.001

TRADING_DAYS_PER_YEAR = 252

WATCHLIST = {
    "AAPL": "Apple",
    "MSFT": "Microsoft",
    "NVDA": "NVIDIA",
    "AMZN": "Amazon",
    "TSLA": "Tesla",
    "SPY": "S&P 500 ETF",
    "BTC-USDT": "Bitcoin",
    "ETH-USDT": "Ethereum",
}

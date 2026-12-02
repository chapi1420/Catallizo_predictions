"""Backtest: what if you had followed the signals?

Rules: BUY means hold the stock, SELL means hold cash, HOLD keeps whatever you had.
A signal at today's close is acted on for the next day's return, and every switch costs
TRADING_COST. The result is compared with simply buying and holding.
"""

import numpy as np
import pandas as pd

from catallizo.config import TRADING_COST, TRADING_DAYS_PER_YEAR
from catallizo.signals import BUY, SELL


def positions_from_signals(signals: pd.Series) -> pd.Series:
    """1 = invested, 0 = in cash. HOLD carries the previous position forward. Starts in cash."""
    position = signals.map({BUY: 1.0, SELL: 0.0})
    return position.ffill().fillna(0.0)


def metrics(daily_returns: pd.Series) -> dict:
    equity = (1 + daily_returns).cumprod()
    years = len(daily_returns) / TRADING_DAYS_PER_YEAR
    total = equity.iloc[-1] - 1
    std = daily_returns.std()
    return {
        "total_return": float(total),
        "annual_return": float((1 + total) ** (1 / years) - 1) if years > 0 else 0.0,
        "sharpe": float(daily_returns.mean() / std * np.sqrt(TRADING_DAYS_PER_YEAR)) if std > 0 else 0.0,
        "max_drawdown": float((equity / equity.cummax() - 1).min()),
    }


def run_backtest(close: pd.Series, signals: pd.Series, cost: float = TRADING_COST) -> dict:
    """Equity curves and metrics for the signal strategy and for buy-and-hold over the same days."""
    close = close.loc[signals.index[0] :]
    position = positions_from_signals(signals).reindex(close.index).ffill().fillna(0.0)

    market = close.pct_change().fillna(0.0)
    held = position.shift(1).fillna(0.0)  # decided at yesterday's close
    trades = position.diff().abs().fillna(position.iloc[0])
    strategy = held * market - trades.shift(1).fillna(0.0) * cost

    return {
        "dates": close.index,
        "strategy_equity": (1 + strategy).cumprod(),
        "buy_hold_equity": (1 + market).cumprod(),
        "strategy": {**metrics(strategy), "trades": int(trades.sum()), "time_invested": float(held.mean())},
        "buy_hold": metrics(market),
    }

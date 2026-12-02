"""Turning probabilities into BUY, SELL or HOLD."""

import pandas as pd

from catallizo.config import BUY_THRESHOLD, SELL_THRESHOLD

BUY, SELL, HOLD = "BUY", "SELL", "HOLD"


def to_signal(probability: float, buy: float = BUY_THRESHOLD, sell: float = SELL_THRESHOLD) -> str:
    if probability >= buy:
        return BUY
    if probability <= sell:
        return SELL
    return HOLD


def to_signals(probabilities: pd.Series) -> pd.Series:
    return probabilities.dropna().map(to_signal)


def signal_changes(signals: pd.Series) -> pd.Series:
    """Only the days where the signal switches to BUY or SELL (what the chart marks)."""
    actionable = signals[signals != HOLD]
    return actionable[actionable != actionable.shift()]

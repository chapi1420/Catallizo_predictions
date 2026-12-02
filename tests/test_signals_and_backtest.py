import pandas as pd
import pytest

from catallizo.backtest import positions_from_signals, run_backtest
from catallizo.signals import BUY, HOLD, SELL, signal_changes, to_signal


@pytest.mark.parametrize("p, expected", [(0.9, BUY), (0.55, BUY), (0.5, HOLD), (0.45, SELL), (0.1, SELL)])
def test_to_signal(p, expected):
    assert to_signal(p) == expected


def test_signal_changes_only_marks_switches():
    signals = pd.Series([BUY, BUY, HOLD, BUY, SELL, SELL, HOLD, BUY])
    assert signal_changes(signals).tolist() == [BUY, SELL, BUY]


def test_hold_keeps_the_previous_position():
    assert positions_from_signals(pd.Series([HOLD, BUY, HOLD, SELL, HOLD])).tolist() == [0, 1, 1, 0, 0]


def test_always_buy_matches_buy_and_hold_minus_one_trade(prices):
    signals = pd.Series(BUY, index=prices.index)
    result = run_backtest(prices["close"], signals, cost=0.001)
    # Bought at the first close: earns every following day, and pays the cost on the first day
    first_day = prices["close"].iloc[1] / prices["close"].iloc[0] - 1
    expected = result["buy_hold_equity"].iloc[-1] * (1 + first_day - 0.001) / (1 + first_day)
    assert result["strategy_equity"].iloc[-1] == pytest.approx(expected)
    assert result["strategy"]["trades"] == 1


def test_always_sell_stays_in_cash(prices):
    result = run_backtest(prices["close"], pd.Series(SELL, index=prices.index))
    assert result["strategy_equity"].iloc[-1] == pytest.approx(1.0)
    assert result["strategy"]["time_invested"] == 0


def test_signal_only_earns_from_the_next_day():
    """A BUY at today's close can't earn today's jump."""
    index = pd.bdate_range("2024-01-01", periods=4)
    close = pd.Series([100.0, 100.0, 150.0, 150.0], index=index)
    signals = pd.Series([SELL, SELL, BUY, BUY], index=index)
    result = run_backtest(close, signals, cost=0.0)
    assert result["strategy_equity"].iloc[-1] == pytest.approx(1.0)


def test_drawdown_is_negative_or_zero(prices):
    result = run_backtest(prices["close"], pd.Series(BUY, index=prices.index))
    assert result["buy_hold"]["max_drawdown"] <= 0

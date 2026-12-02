import numpy as np
import pandas as pd

from catallizo import indicators


def test_rsi_stays_between_0_and_100(prices):
    rsi = indicators.rsi(prices["close"]).dropna()
    assert rsi.between(0, 100).all()


def test_rsi_is_high_when_price_only_rises():
    rising = pd.Series(np.arange(1, 101, dtype=float))
    assert indicators.rsi(rising).iloc[-1] > 99


def test_macd_is_zero_for_a_flat_price():
    flat = pd.Series(np.full(100, 50.0))
    assert np.allclose(indicators.macd(flat).to_numpy(), 0)


def test_bollinger_b_is_half_at_the_moving_average():
    series = pd.Series([10.0, 12.0] * 15 + [11.0])
    b = indicators.bollinger_percent_b(series, window=20).iloc[-1]
    assert abs(b - 0.5) < 0.05


def test_distance_from_average():
    series = pd.Series([10.0] * 49 + [20.0])
    assert abs(indicators.distance_from_average(series, 50).iloc[-1] - (20 / 10.2 - 1)) < 1e-9

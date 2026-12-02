import pandas as pd
import pytest

from catallizo import data


@pytest.mark.parametrize(
    "raw, clean", [("aapl", "AAPL"), (" brk-b ", "BRK-B"), ("^GSPC", "^GSPC"), ("BTC-USD", "BTC-USD")]
)
def test_normalize_ticker(raw, clean):
    assert data.normalize_ticker(raw) == clean


@pytest.mark.parametrize("bad", ["", "bad ticker", "AAPL;DROP", "../etc", "X" * 20])
def test_invalid_ticker_is_rejected(bad):
    with pytest.raises(data.TickerNotFoundError):
        data.normalize_ticker(bad)


def yahoo_like(prices):
    df = prices.rename(columns=str.title)
    df.index = df.index.tz_localize("America/New_York")
    return df.assign(Dividends=0.0)


def test_fetch_downloads_cleans_and_caches(prices, tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(data, "download_history", lambda t, y: calls.append(t) or yahoo_like(prices))
    first = data.fetch_prices("aapl", cache_dir=tmp_path)
    second = data.fetch_prices("AAPL", cache_dir=tmp_path)
    assert calls == ["AAPL"]  # second call came from the cache
    assert list(first.columns) == data.PRICE_COLUMNS
    assert first.index.tz is None
    pd.testing.assert_frame_equal(first, second, check_freq=False)


def test_unknown_ticker(tmp_path, monkeypatch):
    monkeypatch.setattr(data, "download_history", lambda t, y: pd.DataFrame())
    with pytest.raises(data.TickerNotFoundError):
        data.fetch_prices("NOPE", cache_dir=tmp_path)

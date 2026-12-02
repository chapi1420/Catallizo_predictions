import pandas as pd
import pytest

from catallizo import data


@pytest.mark.parametrize(
    "raw, clean",
    [("aapl", "AAPL"), (" brk-b ", "BRK-B"), ("^GSPC", "^GSPC"), ("btc-usd", "BTC-USDT"), ("ETH-USDC", "ETH-USDC")],
)
def test_normalize_ticker(raw, clean):
    assert data.normalize_ticker(raw) == clean


@pytest.mark.parametrize("bad", ["", "bad ticker", "AAPL;DROP", "../etc", "X" * 20])
def test_invalid_ticker_is_rejected(bad):
    with pytest.raises(data.TickerNotFoundError):
        data.normalize_ticker(bad)


@pytest.mark.parametrize("ticker, source", [("BTC-USDT", data.OKX), ("SOL-USDC", data.OKX), ("AAPL", data.YAHOO),
                                            ("BRK-B", data.YAHOO), ("^GSPC", data.YAHOO)])
def test_source_routing(ticker, source):
    assert data.source_of(ticker) == source


def with_complete(prices, last_complete=True):
    df = prices.copy()
    df["complete"] = True
    df.iloc[-1, df.columns.get_loc("complete")] = last_complete
    return df


def test_fetch_downloads_and_caches(prices, tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(data, "download_history", lambda t, y: calls.append(t) or with_complete(prices, False))
    first = data.fetch_prices("aapl", cache_dir=tmp_path)
    second = data.fetch_prices("AAPL", cache_dir=tmp_path)
    assert calls == ["AAPL"]  # second call came from the cache
    assert list(first.columns) == data.PRICE_COLUMNS + ["complete"]
    assert not second["complete"].iloc[-1] and second["complete"].iloc[:-1].all()
    pd.testing.assert_frame_equal(first, second, check_freq=False)


def test_refresh_skips_the_cache(prices, tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(data, "download_history", lambda t, y: calls.append(t) or with_complete(prices))
    data.fetch_prices("AAPL", cache_dir=tmp_path)
    data.fetch_prices("AAPL", cache_dir=tmp_path, refresh=True)
    assert len(calls) == 2


def test_unknown_ticker(tmp_path, monkeypatch):
    monkeypatch.setattr(data, "download_history", lambda t, y: pd.DataFrame())
    with pytest.raises(data.TickerNotFoundError):
        data.fetch_prices("NOPE", cache_dir=tmp_path)


def test_bar_is_incomplete_only_during_its_own_session():
    tz = "America/New_York"
    index = pd.DatetimeIndex(["2026-12-01", "2026-12-02"]).tz_localize(tz)
    start, end = pd.Timestamp("2026-12-02 09:30", tz=tz), pd.Timestamp("2026-12-02 16:00", tz=tz)
    assert data.mark_complete(index, start, end, pd.Timestamp("2026-12-02 11:00", tz=tz)) == [True, False]
    assert data.mark_complete(index, start, end, pd.Timestamp("2026-12-02 16:05", tz=tz)) == [True, True]
    # before the open there is no bar for today yet, so yesterday's bar is complete
    assert data.mark_complete(index[:1], start, end, pd.Timestamp("2026-12-02 08:00", tz=tz)) == [True]


def okx_candle(day: str, close: float, confirm: str) -> list[str]:
    ts = str(int(pd.Timestamp(day).timestamp() * 1000))
    c = str(close)
    return [ts, c, c, c, c, "10", "0", "0", confirm]


def test_okx_candles_are_parsed_and_paged(monkeypatch):
    days = pd.date_range("2026-01-01", periods=150, freq="D")[::-1]  # OKX returns newest first
    pages = [
        [okx_candle(str(d.date()), 100 + i, "0" if i == 0 else "1") for i, d in enumerate(days[:100])],
        [okx_candle(str(d.date()), 200 + i, "1") for i, d in enumerate(days[100:])],
    ]
    requested = []

    def fake_get(endpoint, **params):
        requested.append(params.get("after", ""))
        return pages[len(requested) - 1]

    monkeypatch.setattr(data, "okx_get", fake_get)
    monkeypatch.setattr(data.time, "sleep", lambda s: None)
    df = data.download_okx("BTC-USDT", years=10)
    assert len(df) == 150 and df.index.is_monotonic_increasing
    assert requested[1] == pages[0][-1][0]  # second page asks for candles before the oldest one seen
    assert not df["complete"].iloc[-1] and df["complete"].iloc[:-1].all()
    assert df["close"].iloc[-1] == 100.0


def test_quote_is_cached_briefly(monkeypatch):
    calls = []
    monkeypatch.setattr(data, "okx_quote", lambda t: calls.append(t) or {"price": 1.0, "time": None})
    data._quote_cache.clear()
    a = data.get_quote("btc-usd")
    b = data.get_quote("BTC-USDT")
    assert calls == ["BTC-USDT"] and a == b
    assert a["source"] == data.OKX and a["delayed"] is False
